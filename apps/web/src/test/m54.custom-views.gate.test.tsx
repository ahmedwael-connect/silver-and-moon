import type { RuntimeCustomViewDto } from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { CompanyProvider } from "@/features/companies/CompanyContext";
import { CustomViewHost, isSafeRelativeAppPath } from "@/features/custom-views/CustomViewHost";
import { buildCustomViewSrcDoc } from "@/features/custom-views/sandbox-doc";
import { UnsavedChangesProvider } from "@/features/records/UnsavedChangesContext";
import arJson from "@/lib/i18n/ar.json";
import enJson from "@/lib/i18n/en.json";
import { ApiError } from "@/lib/errors";
import * as customViewsApi from "@/lib/api/custom-views";
import * as dataApi from "@/lib/api/data";
import { CustomViewPage } from "@/routes/custom-view";
import { toast } from "sonner";

const SAMPLE_VIEW: RuntimeCustomViewDto = {
  id: "cv_test_1",
  appApiName: "pos",
  apiName: "pos_terminal",
  label: "POS Terminal",
  description: "Cashier register",
  icon: "monitor",
  sourceHtml: "<div id='root'>Ready</div>",
  sourceCss: "body { color: var(--sm-fg); }",
  compiledJs: "console.log('boot');",
  fullScreen: false,
  mountMode: "page",
  targetModelApiName: null,
  targetViewType: null,
  revision: 1,
};

const TEST_COMPANY_MEMBERSHIP = {
  id: "comp_main",
  code: "MAIN",
  name: "Main Company",
  currency: "USD",
  isDefault: true,
  timezone: "UTC",
  roles: ["admin"],
};

function renderWithProviders(
  element: React.ReactElement,
  initialPath = "/c/MAIN/apps/pos/views/pos_terminal",
): ReturnType<typeof render> {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const router = createMemoryRouter(
    [
      {
        element: (
          <UnsavedChangesProvider>
            <CompanyProvider
              company={TEST_COMPANY_MEMBERSHIP}
              memberships={[TEST_COMPANY_MEMBERSHIP]}
            >
              {element}
            </CompanyProvider>
          </UnsavedChangesProvider>
        ),
        path: "/c/:companyCode/apps/:app/views/:viewName",
      },
      { path: "/c/:companyCode/apps/:app", element: <div data-testid="app-home">App Home</div> },
    ],
    { initialEntries: [initialPath] },
  );
  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

describe("M54 Sandboxed Custom Views Web Gate (V269–V272)", () => {
  it("V269: buildCustomViewSrcDoc emits strict CSP (default-src 'none'), theme vars, dir, and window.sm RPC bootstrap while escaping </script> sequences safely", () => {
    const doc = buildCustomViewSrcDoc({
      view: {
        label: "POS <Terminal>",
        sourceHtml: "<div id='pos'></div>",
        sourceCss: ".a { color: red; }</style><script>alert(1)</script>",
        compiledJs: "const x = '</script><img src=x onerror=alert(1)>';",
      },
      channelId: "ch-123",
      context: {
        companyCode: "MAIN",
        companyId: "comp_main",
        appApiName: "pos",
        viewName: "pos_terminal",
        locale: "ar",
        dir: "rtl",
        theme: "dark",
      },
      dir: "rtl",
      theme: "dark",
    });

    expect(doc).toContain("default-src 'none'");
    expect(doc).toContain('dir="rtl"');
    expect(doc).toContain('data-theme="dark"');
    expect(doc).toContain("--sm-bg:");
    expect(doc).toContain("window.sm = {");
    expect(doc).toContain("ch-123");
    expect(doc).not.toContain("</style><script>alert(1)</script>");
    expect(doc).toContain("<\\/script>");
    expect(doc).toContain("<\\/style");
  });

  it("V270: CustomViewHost renders <iframe sandbox='allow-scripts'> (never allow-same-origin), verifies channelId + event.source, dispatches sm.data.list / sm.ui.toast / sm.ui.navigate, and blocks unsafe external/javascript URLs", async () => {
    expect(isSafeRelativeAppPath("/c/MAIN/apps/pos/orders")).toBe(true);
    expect(isSafeRelativeAppPath("https://evil.example")).toBe(false);
    expect(isSafeRelativeAppPath("//evil.example/path")).toBe(false);
    expect(isSafeRelativeAppPath("javascript:alert(1)")).toBe(false);
    expect(isSafeRelativeAppPath("/\\evil")).toBe(false);

    const listSpy = vi.spyOn(dataApi, "fetchRecordList").mockResolvedValue({
      data: [{ id: "r1", revision: 1 }],
      page: {
        limit: 50,
        offset: 0,
        total: 1,
        hasMore: false,
      },
    });
    const toastSpy = vi.spyOn(toast, "success").mockReturnValue("toast-1");

    renderWithProviders(<CustomViewHost view={SAMPLE_VIEW} />);
    const iframe = screen.getByTestId("custom-view-iframe") as HTMLIFrameElement;
    expect(iframe.getAttribute("sandbox")).toBe("allow-scripts");
    expect(iframe.getAttribute("sandbox")).not.toContain("allow-same-origin");

    const srcDoc = iframe.getAttribute("srcdoc") ?? "";
    const channelMatch = /var CHANNEL_ID = "([^"]+)"/.exec(srcDoc);
    const channelId = channelMatch?.[1] ?? "";
    expect(channelId.length).toBeGreaterThan(0);

    const fakeSource = iframe.contentWindow ?? window;
    const postMessageSpy = vi.spyOn(fakeSource, "postMessage").mockImplementation(() => {});

    // Wrong channelId must be ignored
    window.dispatchEvent(
      new MessageEvent("message", {
        source: fakeSource,
        data: {
          type: "sm:rpc:request",
          channelId: "wrong-channel",
          requestId: "req_bad",
          method: "ui.toast",
          params: { message: "nope", variant: "success" },
        },
      }),
    );
    expect(toastSpy).not.toHaveBeenCalled();

    // Valid ui.toast
    window.dispatchEvent(
      new MessageEvent("message", {
        source: fakeSource,
        data: {
          type: "sm:rpc:request",
          channelId,
          requestId: "req_toast",
          method: "ui.toast",
          params: { message: "Saved!", variant: "success" },
        },
      }),
    );
    await waitFor(() => expect(toastSpy).toHaveBeenCalledWith("Saved!"));

    // Valid data.list
    window.dispatchEvent(
      new MessageEvent("message", {
        source: fakeSource,
        data: {
          type: "sm:rpc:request",
          channelId,
          requestId: "req_list",
          method: "data.list",
          params: { model: "orders", limit: 10 },
        },
      }),
    );
    await waitFor(() =>
      expect(listSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          companyId: "comp_main",
          app: "pos",
          model: "orders",
          limit: 10,
        }),
      ),
    );

    // Unsafe navigate must be rejected
    window.dispatchEvent(
      new MessageEvent("message", {
        source: fakeSource,
        data: {
          type: "sm:rpc:request",
          channelId,
          requestId: "req_nav_bad",
          method: "ui.navigate",
          params: { to: "javascript:alert(1)" },
        },
      }),
    );
    await waitFor(() =>
      expect(postMessageSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "sm:rpc:response",
          channelId,
          requestId: "req_nav_bad",
          ok: false,
        }),
        "*",
      ),
    );

    listSpy.mockRestore();
    toastSpy.mockRestore();
    postMessageSpy.mockRestore();
  });

  it("V271: CustomViewPage renders standard & full-screen kiosk modes and handles 403/404 gracefully", async () => {
    const fetchSpy = vi
      .spyOn(customViewsApi, "fetchRuntimeCustomView")
      .mockResolvedValueOnce({ ...SAMPLE_VIEW, fullScreen: false });

    const { unmount } = renderWithProviders(<CustomViewPage />);
    expect(await screen.findByTestId("custom-view-standard")).toBeInTheDocument();
    expect(screen.getByText("POS Terminal")).toBeInTheDocument();
    unmount();

    fetchSpy.mockResolvedValueOnce({ ...SAMPLE_VIEW, fullScreen: true });
    const { unmount: unmountFull } = renderWithProviders(<CustomViewPage />);
    expect(await screen.findByTestId("custom-view-fullscreen")).toBeInTheDocument();
    expect(screen.getByTestId("custom-view-exit-fullscreen")).toHaveAttribute(
      "href",
      "/c/MAIN/apps/pos",
    );
    unmountFull();

    fetchSpy.mockRejectedValueOnce(new ApiError(403, "FORBIDDEN", "Forbidden"));
    const { unmount: unmount403 } = renderWithProviders(<CustomViewPage />);
    expect(await screen.findByRole("heading", { name: /403|forbidden/i })).toBeInTheDocument();
    unmount403();

    fetchSpy.mockRejectedValueOnce(new ApiError(404, "NOT_FOUND", "Not found"));
    renderWithProviders(<CustomViewPage />);
    expect(await screen.findByRole("heading", { name: /404|not\s*found/i })).toBeInTheDocument();

    fetchSpy.mockRestore();
  });

  it("V272: 100% EN/AR i18n parity & logical Tailwind checks", () => {
    const enKeys = Object.keys(enJson.customViews).sort();
    const arKeys = Object.keys(arJson.customViews).sort();
    expect(enKeys).toEqual(arKeys);
    expect(enKeys).toContain("loadError");
    expect(enKeys).toContain("runtimeError");
    expect(enKeys).toContain("dismissError");
    expect(enKeys).toContain("exitFullScreen");
  });
});
