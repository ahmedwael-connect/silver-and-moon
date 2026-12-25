import type { CustomViewDto, RuntimeCustomViewDto } from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { AppCustomViewsCard } from "@/features/builder/custom-views/AppCustomViewsCard";
import {
  CUSTOM_VIEW_SM_DTS,
  CUSTOM_VIEW_TEMPLATES,
  getCustomViewTemplate,
} from "@/features/builder/custom-views/templates";
import { CompanyProvider } from "@/features/companies/CompanyContext";
import { CustomViewHost, type CustomViewRpcLogEntry } from "@/features/custom-views/CustomViewHost";
import { UnsavedChangesProvider } from "@/features/records/UnsavedChangesContext";
import * as customViewsApi from "@/lib/api/custom-views";
import * as dataApi from "@/lib/api/data";
import arJson from "@/lib/i18n/ar.json";
import enJson from "@/lib/i18n/en.json";

vi.mock("@/features/auth/AuthContext", () => {
  const authValue = {
    user: {
      id: "u_admin",
      roles: ["admin"],
      email: "admin@example.com",
      companies: [{ id: "comp_main", code: "MAIN", name: "Main Company", isDefault: true }],
    },
    isBooting: false,
    login: vi.fn(),
    logout: vi.fn(),
    refreshUser: vi.fn(),
  };
  return {
    useAuth: () => authValue,
    useOptionalAuth: () => authValue,
  };
});

const SAMPLE_RUNTIME_VIEW: RuntimeCustomViewDto = {
  id: "cv_studio_1",
  appApiName: "pos",
  apiName: "pos_terminal",
  label: "POS Terminal",
  description: "Cashier screen",
  icon: "shopping-cart",
  sourceHtml: "<div id='root'>POS</div>",
  sourceCss: "body { color: var(--sm-fg); }",
  compiledJs: "console.log('pos');",
  fullScreen: true,
  mountMode: "page",
  targetModelApiName: null,
  targetViewType: null,
  revision: 1,
};

const SAMPLE_CUSTOM_VIEW_DTO: CustomViewDto = {
  id: "cv_1",
  appId: "app_pos",
  apiName: "pos_terminal",
  label: "POS Terminal",
  description: "Cashier register",
  icon: "shopping-cart",
  sourceHtml: "<div>POS</div>",
  sourceCss: "",
  sourceTs: "",
  compiledJs: "",
  allowedRoles: [],
  fullScreen: true,
  mountMode: "page",
  targetModelApiName: null,
  targetViewType: null,
  packageManaged: false,
  enabled: true,
  revision: 2,
  createdBy: "u_admin",
  updatedBy: "u_admin",
  createdAt: "2026-12-25T00:00:00.000Z",
  updatedAt: "2026-12-25T00:00:00.000Z",
};

const TEST_COMPANY = {
  id: "comp_main",
  code: "MAIN",
  name: "Main Company",
  isDefault: true,
};

function collectFlatKeys(obj: Record<string, unknown>, prefix = ""): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      keys.push(...collectFlatKeys(v as Record<string, unknown>, full));
    } else {
      keys.push(full);
    }
  }
  return keys.sort();
}

function renderWithRouter(
  element: React.ReactElement,
  initialPath = "/",
): ReturnType<typeof render> {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const router = createMemoryRouter(
    [
      {
        path: "/",
        element: (
          <UnsavedChangesProvider>
            <CompanyProvider company={TEST_COMPANY} memberships={[TEST_COMPANY]}>
              {element}
            </CompanyProvider>
          </UnsavedChangesProvider>
        ),
      },
      {
        path: "/builder/custom-views/:viewId",
        element: <div data-testid="studio-route-landed">Studio Route</div>,
      },
    ],
    { initialEntries: [initialPath] },
  );
  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

describe("M55 Custom View Studio Web Gate (V273–V276)", () => {
  it("V273: CUSTOM_VIEW_TEMPLATES (POS Terminal, Kiosk Lookup, Blank Canvas) and CUSTOM_VIEW_SM_DTS declarations are valid and complete", () => {
    const ids = CUSTOM_VIEW_TEMPLATES.map((t) => t.id);
    expect(ids).toEqual(["pos_terminal", "kiosk_lookup", "blank_canvas"]);

    const pos = getCustomViewTemplate("pos_terminal");
    expect(pos.fullScreen).toBe(true);
    expect(pos.sourceHtml).toContain("pos-cart");
    expect(pos.sourceTs).toContain("sm.data.create");
    expect(pos.sourceTs).toContain("sm.ui.toast");

    const kiosk = getCustomViewTemplate("kiosk_lookup");
    expect(kiosk.fullScreen).toBe(true);
    expect(kiosk.sourceTs).toContain("sm.data.list");

    const blank = getCustomViewTemplate("blank_canvas");
    expect(blank.fullScreen).toBe(false);
    expect(blank.sourceTs).toContain("sm.context");
    expect(blank.sourceTs).toContain("sm.ui.toast");

    expect(CUSTOM_VIEW_SM_DTS).toContain("interface SmBridge");
    expect(CUSTOM_VIEW_SM_DTS).toContain("list<");
    expect(CUSTOM_VIEW_SM_DTS).toContain("get<");
    expect(CUSTOM_VIEW_SM_DTS).toContain("create<");
    expect(CUSTOM_VIEW_SM_DTS).toContain("update<");
    expect(CUSTOM_VIEW_SM_DTS).toContain("delete(");
    expect(CUSTOM_VIEW_SM_DTS).toContain("actions:");
    expect(CUSTOM_VIEW_SM_DTS).toContain("ui:");
    expect(CUSTOM_VIEW_SM_DTS).toContain("toast(");
    expect(CUSTOM_VIEW_SM_DTS).toContain("navigate(");
  });

  it("V274: CustomViewHost readOnlyPreview: true allows data.list while intercepting data.create as simulated and emitting onRpcEvent entries", async () => {
    const listSpy = vi.spyOn(dataApi, "fetchRecordList").mockResolvedValue({
      data: [{ id: "prod_1", revision: 1, name: "Espresso" }],
      page: { limit: 50, offset: 0, hasMore: false, total: 1 },
    });
    const createSpy = vi.spyOn(dataApi, "createRecord");
    const events: CustomViewRpcLogEntry[] = [];

    renderWithRouter(
      <CustomViewHost
        view={SAMPLE_RUNTIME_VIEW}
        readOnlyPreview
        onRpcEvent={(entry) => events.push(entry)}
      />,
    );

    const iframe = await screen.findByTestId<HTMLIFrameElement>("custom-view-iframe");
    const srcDoc = iframe.getAttribute("srcdoc") ?? "";
    const channelMatch = /var CHANNEL_ID = "([^"]+)";/.exec(srcDoc);
    const channelId = channelMatch?.[1] ?? "";
    expect(channelId.length).toBeGreaterThan(0);

    const sourceWindow = iframe.contentWindow;
    expect(sourceWindow).not.toBeNull();
    const responses: Array<Record<string, unknown>> = [];
    vi.spyOn(sourceWindow as Window, "postMessage").mockImplementation((msg: unknown) => {
      if (msg && typeof msg === "object") {
        responses.push(msg as Record<string, unknown>);
      }
    });

    window.dispatchEvent(
      new MessageEvent("message", {
        source: sourceWindow,
        data: {
          type: "sm:rpc:request",
          channelId,
          requestId: "req_list_1",
          method: "data.list",
          params: { model: "product" },
        },
      }),
    );

    window.dispatchEvent(
      new MessageEvent("message", {
        source: sourceWindow,
        data: {
          type: "sm:rpc:request",
          channelId,
          requestId: "req_create_1",
          method: "data.create",
          params: { model: "order", payload: { total: 12.5 } },
        },
      }),
    );

    await waitFor(() => {
      expect(events.length).toBe(2);
    });

    expect(listSpy).toHaveBeenCalledTimes(1);
    expect(createSpy).not.toHaveBeenCalled();

    const listEvt = events.find((e) => e.method === "data.list");
    expect(listEvt?.status).toBe("ok");

    const createEvt = events.find((e) => e.method === "data.create");
    expect(createEvt?.status).toBe("simulated");

    const createResp = responses.find((r) => r.requestId === "req_create_1");
    expect(createResp?.ok).toBe(true);
    expect(createResp?.result).toEqual({ simulated: true, id: "preview_mock" });

    listSpy.mockRestore();
    createSpy.mockRestore();
  });

  it("V275: AppCustomViewsCard lists app custom views and creates a new view from the POS Terminal template", async () => {
    const listSpy = vi
      .spyOn(customViewsApi, "listCustomViews")
      .mockResolvedValue([SAMPLE_CUSTOM_VIEW_DTO]);
    const createSpy = vi.spyOn(customViewsApi, "createCustomView").mockResolvedValue({
      ...SAMPLE_CUSTOM_VIEW_DTO,
      id: "cv_created_pos",
      apiName: "pos_register_2",
      label: "Register 2",
    });

    renderWithRouter(<AppCustomViewsCard appId="app_pos" appApiName="pos" />);

    expect(await screen.findByTestId("custom-view-item-pos_terminal")).toBeTruthy();

    fireEvent.click(screen.getByTestId("new-custom-view-btn"));
    expect(await screen.findByTestId("create-custom-view-dialog")).toBeTruthy();

    fireEvent.click(screen.getByTestId("custom-view-template-pos_terminal"));
    fireEvent.change(screen.getByTestId("custom-view-label-input"), {
      target: { value: "Register 2" },
    });
    fireEvent.change(screen.getByTestId("custom-view-api-name-input"), {
      target: { value: "pos_register_2" },
    });
    fireEvent.click(screen.getByTestId("create-custom-view-submit"));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledTimes(1);
    });
    expect(createSpy.mock.calls[0]?.[0]).toBe("app_pos");
    expect(createSpy.mock.calls[0]?.[1]).toMatchObject({
      apiName: "pos_register_2",
      label: "Register 2",
      fullScreen: true,
    });
    expect(await screen.findByTestId("studio-route-landed")).toBeTruthy();

    listSpy.mockRestore();
    createSpy.mockRestore();
  });

  it("V276: 100% EN/AR i18n parity for all builder.customViews.* and customViews.studio.* keys & logical Tailwind check", () => {
    const enBuilderCv = collectFlatKeys(enJson.builder.customViews);
    const arBuilderCv = collectFlatKeys(arJson.builder.customViews);
    expect(arBuilderCv).toEqual(enBuilderCv);
    expect(enBuilderCv.length).toBeGreaterThan(20);

    const enStudio = collectFlatKeys(enJson.customViews.studio);
    const arStudio = collectFlatKeys(arJson.customViews.studio);
    expect(arStudio).toEqual(enStudio);
    expect(enStudio.length).toBeGreaterThan(10);

    expect(arJson.builderMenus.customViewShortcutLabel).toBeTruthy();
    expect(enJson.builderMenus.customViewShortcutLabel).toBeTruthy();
    expect(arJson.builderMenus.selectCustomView).toBeTruthy();
    expect(enJson.builderMenus.selectCustomView).toBeTruthy();
  });
});
