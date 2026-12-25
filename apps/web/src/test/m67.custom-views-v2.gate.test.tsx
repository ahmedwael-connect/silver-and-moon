import type { CatalogModel, CatalogResponse, RuntimeCustomViewDto } from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { CompanyProvider } from "@/features/companies/CompanyContext";
import { DeveloperModeProvider } from "@/features/auth/DeveloperModeContext";
import { CustomViewHost, resolveAppModel } from "@/features/custom-views/CustomViewHost";
import { buildCustomViewSrcDoc } from "@/features/custom-views/sandbox-doc";
import { UnsavedChangesProvider } from "@/features/records/UnsavedChangesContext";
import * as analyticsApi from "@/lib/api/analytics";
import * as appSettingsApi from "@/lib/api/app-settings";
import * as catalogApi from "@/lib/api/catalog";
import * as customViewsApi from "@/lib/api/custom-views";
import * as dataApi from "@/lib/api/data";
import * as printTemplatesApi from "@/lib/api/print-templates";
import * as workflowsApi from "@/lib/api/workflows";
import { RecordFormPage } from "@/routes/record-form";
import { RecordListPage } from "@/routes/record-list";

vi.mock("@/features/auth/AuthContext", () => {
  const authValue = {
    user: {
      id: "u_admin",
      roles: ["admin"],
      email: "admin@example.com",
      displayName: "Admin User",
      companies: [
        {
          id: "00000000-0000-4000-8000-000000000001",
          code: "MAIN",
          name: "Main Company",
          isDefault: true,
        },
      ],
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

const TEST_COMPANY = {
  id: "00000000-0000-4000-8000-000000000001",
  code: "MAIN",
  name: "Main Company",
  isDefault: true,
};

const BASE_MODEL: CatalogModel = {
  apiName: "order",
  label: "Orders",
  scope: "company",
  revision: 1,
  permissions: {
    read: true,
    create: true,
    update: true,
    delete: true,
  },
  fields: [
    {
      apiName: "title",
      label: "Title",
      type: "text",
      required: false,
      unique: false,
      readonly: false,
      position: 0,
      config: {},
    },
  ],
};

const RUNTIME_VIEW: RuntimeCustomViewDto = {
  id: "cv_v2_1",
  appApiName: "pos",
  apiName: "pos_custom_v2",
  label: "Custom V2",
  description: "M67 view",
  icon: "code",
  sourceHtml: '<div id="app"></div>',
  sourceCss: "",
  compiledJs: "console.log('ready');",
  fullScreen: false,
  mountMode: "model_view",
  targetModelApiName: "order",
  targetViewType: null,
  revision: 1,
};

const SAMPLE_RECORD_ID = "11111111-1111-4111-8111-111111111111";

function renderRoute(element: ReactElement, pathPattern: string, initialPath: string): void {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const router = createMemoryRouter(
    [
      {
        path: pathPattern,
        element: (
          <UnsavedChangesProvider>
            <DeveloperModeProvider>
              <CompanyProvider company={TEST_COMPANY} memberships={[TEST_COMPANY]}>
                {element}
              </CompanyProvider>
            </DeveloperModeProvider>
          </UnsavedChangesProvider>
        ),
      },
    ],
    { initialEntries: [initialPath] },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

describe("M67 Custom Views v2 Web Gate (V315–V318)", () => {
  it("V315: buildCustomViewSrcDoc injects sm.ui JSX/Hooks micro-runtime and passes recordId/record context", () => {
    const doc = buildCustomViewSrcDoc({
      view: {
        label: "Widget",
        sourceHtml: '<div id="app"></div>',
        sourceCss: "",
        compiledJs: "sm.ui.mount(function () { return sm.ui.h('div', null, 'Hello'); });",
      },
      channelId: "ch-v315",
      context: {
        companyCode: "MAIN",
        companyId: TEST_COMPANY.id,
        appApiName: "pos",
        viewName: "pos_custom_v2",
        locale: "en",
        dir: "ltr",
        theme: "light",
        recordId: SAMPLE_RECORD_ID,
        record: { id: SAMPLE_RECORD_ID, title: "Order #101" },
      },
      dir: "ltr",
      theme: "light",
    });

    expect(doc).toContain("useState");
    expect(doc).toContain("useEffect");
    expect(doc).toContain("useMemo");
    expect(doc).toContain("useRef");
    expect(doc).toContain("useRecords");
    expect(doc).toContain("useRecord");
    expect(doc).toContain("useAction");
    expect(doc).toContain("Fragment");
    expect(doc).toContain("document.createTextNode");
    expect(doc).toContain("isUnsafeUrl");
    expect(doc).toContain("lowerKey");
    expect(doc).toContain("dangerouslysetinnerhtml");
    expect(doc).toContain("xlink:href");
    expect(doc).toContain("formaction");
    expect(doc).toContain("srcdoc");
    expect(doc).toContain("workflow.transition");
    expect(doc).toContain("print.render");
    expect(doc).toContain("aggregate.query");
    expect(doc).toContain("settings.get");
    expect(doc).toContain("auth.me");
    expect(doc).toContain(SAMPLE_RECORD_ID);
    expect(doc).toContain("Order #101");
  });

  it("V316: CustomViewHost dispatches all 5 new RPC methods (workflow.transition, print.render, aggregate.query, settings.get, auth.me)", async () => {
    const workflowSpy = vi.spyOn(workflowsApi, "executeWorkflowTransition").mockResolvedValue({
      record: { id: SAMPLE_RECORD_ID, status: "paid" },
      transition: { name: "mark_paid", label: "Mark Paid", from: "draft", to: "paid" },
      workflowId: "wf_1",
      fieldApiName: "status",
      effects: [],
    } as unknown as Awaited<ReturnType<typeof workflowsApi.executeWorkflowTransition>>);

    const printSpy = vi
      .spyOn(printTemplatesApi, "fetchRecordPrintHtml")
      .mockResolvedValue("<html><body><h1>Receipt</h1></body></html>");

    const aggregateSpy = vi.spyOn(analyticsApi, "runAggregate").mockResolvedValue({
      rows: [{ status: "paid", count: 3 }],
      totals: { count: 3 },
    } as unknown as Awaited<ReturnType<typeof analyticsApi.runAggregate>>);

    const settingsSpy = vi.spyOn(appSettingsApi, "fetchAppSettings").mockResolvedValue({
      appId: "app_pos",
      appSlug: "pos",
      appLabel: "POS",
      canEdit: true,
      appSettings: [
        {
          id: "s1",
          appId: "app_pos",
          modelId: null,
          key: "tax_rate",
          label: "Tax Rate",
          labelAr: null,
          description: null,
          fieldType: "number",
          options: [],
          defaultValue: 0.1,
          groupName: null,
          sequence: 1,
          value: 0.15,
          isOverridden: true,
          resolvedScope: "company",
          packageManaged: false,
        },
        {
          id: "s2",
          appId: "app_pos",
          modelId: null,
          key: "api_secret",
          label: "API Secret",
          labelAr: null,
          description: null,
          fieldType: "text",
          options: [],
          defaultValue: null,
          groupName: null,
          sequence: 2,
          value: "should-not-leak",
          isOverridden: false,
          resolvedScope: "default",
          packageManaged: false,
        },
      ],
      modelSettings: [],
    });

    const events: Array<{ method: string; status: string }> = [];
    renderRoute(
      <CustomViewHost
        view={RUNTIME_VIEW}
        recordId={SAMPLE_RECORD_ID}
        record={{ id: SAMPLE_RECORD_ID, title: "Order #1" }}
        onRpcEvent={(entry) => events.push({ method: entry.method, status: entry.status })}
      />,
      "/c/:companyCode/apps/:app/views/:viewName",
      "/c/MAIN/apps/pos/views/pos_custom_v2",
    );

    const iframe = screen.getByTestId("custom-view-iframe") as HTMLIFrameElement;
    const srcDoc = iframe.getAttribute("srcdoc") ?? "";
    const channelMatch = /var CHANNEL_ID = "([^"]+)"/.exec(srcDoc);
    expect(channelMatch).not.toBeNull();
    const channelId = channelMatch?.[1] ?? "";
    const iframeWindow = iframe.contentWindow;
    expect(iframeWindow).not.toBeNull();

    const sendRpc = (requestId: string, method: string, params: Record<string, unknown>): void => {
      window.dispatchEvent(
        new MessageEvent("message", {
          source: iframeWindow,
          data: { type: "sm:rpc:request", channelId, requestId, method, params },
        }),
      );
    };

    sendRpc("r1", "workflow.transition", {
      model: "order",
      id: SAMPLE_RECORD_ID,
      transition: "mark_paid",
    });
    sendRpc("r2", "print.render", {
      model: "order",
      recordId: SAMPLE_RECORD_ID,
      template: "receipt",
    });
    sendRpc("r3", "aggregate.query", {
      model: "order",
      spec: { groupBy: ["status"], measures: [{ field: "id", op: "count", alias: "count" }] },
    });
    sendRpc("r4", "settings.get", { key: "tax_rate" });
    sendRpc("r5", "auth.me", {});

    await waitFor(() => {
      expect(events.length).toBe(5);
    });

    expect(workflowSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        app: "pos",
        model: "order",
        id: SAMPLE_RECORD_ID,
        transitionName: "mark_paid",
      }),
    );
    expect(printSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        app: "pos",
        model: "order",
        recordId: SAMPLE_RECORD_ID,
        templateName: "receipt",
      }),
    );
    expect(aggregateSpy).toHaveBeenCalledTimes(1);
    expect(settingsSpy).toHaveBeenCalledWith("pos", TEST_COMPANY.id);
    expect(events.every((e) => e.status === "ok")).toBe(true);
    expect(resolveAppModel("sales.product", "pos")).toEqual({ app: "sales", model: "product" });
    expect(resolveAppModel("order", "pos")).toEqual({ app: "pos", model: "order" });
  });

  it("V317: model_view tab switcher & form_widget inline embedding render custom views on matching models", async () => {
    const catalogData: CatalogResponse = {
      apps: [
        {
          apiName: "pos",
          label: "POS",
          menus: [],
          hasSettings: false,
          models: [BASE_MODEL],
          customViews: [
            {
              apiName: "order_board",
              label: "Order Board",
              description: null,
              icon: null,
              fullScreen: false,
              mountMode: "model_view",
              targetModelApiName: "order",
              targetViewType: null,
            },
            {
              apiName: "order_summary_widget",
              label: "Order Summary",
              description: null,
              icon: null,
              fullScreen: false,
              mountMode: "form_widget",
              targetModelApiName: "order",
              targetViewType: null,
            },
          ],
        },
      ],
    };

    vi.spyOn(catalogApi, "fetchCatalog").mockResolvedValue(catalogData);
    vi.spyOn(dataApi, "fetchRecordList").mockResolvedValue({
      data: [],
      page: { limit: 25, offset: 0, total: 0, hasMore: false },
    });
    vi.spyOn(dataApi, "fetchRecord").mockResolvedValue({
      data: {
        id: SAMPLE_RECORD_ID,
        title: "Order #42",
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-01T00:00:00Z",
      },
    });
    vi.spyOn(customViewsApi, "fetchRuntimeCustomView").mockImplementation(
      async (app, viewName) => ({
        ...RUNTIME_VIEW,
        appApiName: app,
        apiName: viewName,
        label: viewName,
      }),
    );

    // 1. Check model_view tab on RecordListPage
    renderRoute(<RecordListPage />, "/c/:companyCode/apps/:app/:model", "/c/MAIN/apps/pos/order");

    const customTab = await screen.findByTestId("view-tab-custom-order_board");
    expect(customTab).toBeInTheDocument();
    fireEvent.click(customTab);
    expect(await screen.findByTestId("custom-model-view-order_board")).toBeInTheDocument();

    // 2. Check form_widget inline embedding on RecordFormPage
    renderRoute(
      <RecordFormPage />,
      "/c/:companyCode/apps/:app/:model/:id",
      `/c/MAIN/apps/pos/order/${SAMPLE_RECORD_ID}`,
    );

    expect(await screen.findByTestId("form-custom-widgets-section")).toBeInTheDocument();
    expect(await screen.findByTestId("form-widget-order_summary_widget")).toBeInTheDocument();
  });

  it("V318: view_override replaces standard view and supports ?standard=1 bypass", async () => {
    const catalogData: CatalogResponse = {
      apps: [
        {
          apiName: "pos",
          label: "POS",
          menus: [],
          hasSettings: false,
          models: [BASE_MODEL],
          customViews: [
            {
              apiName: "custom_order_list",
              label: "Custom Order List",
              description: null,
              icon: null,
              fullScreen: false,
              mountMode: "view_override",
              targetModelApiName: "order",
              targetViewType: "list",
            },
          ],
        },
      ],
    };

    vi.spyOn(catalogApi, "fetchCatalog").mockResolvedValue(catalogData);
    vi.spyOn(dataApi, "fetchRecordList").mockResolvedValue({
      data: [],
      page: { limit: 25, offset: 0, total: 0, hasMore: false },
    });
    vi.spyOn(customViewsApi, "fetchRuntimeCustomView").mockResolvedValue({
      ...RUNTIME_VIEW,
      apiName: "custom_order_list",
      label: "Custom Order List",
      mountMode: "view_override",
      targetViewType: "list",
    });

    // Without ?standard=1 -> override renders
    renderRoute(<RecordListPage />, "/c/:companyCode/apps/:app/:model", "/c/MAIN/apps/pos/order");
    expect(await screen.findByTestId("list-view-override")).toBeInTheDocument();

    // With ?standard=1 -> standard list renders
    renderRoute(
      <RecordListPage />,
      "/c/:companyCode/apps/:app/:model",
      "/c/MAIN/apps/pos/order?standard=1",
    );
    expect(await screen.findByTestId("view-switcher")).toBeInTheDocument();
  });
});
