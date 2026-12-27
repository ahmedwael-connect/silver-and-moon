import type {
  AggregateResult,
  CatalogAction,
  CatalogModel,
  CatalogWorkflow,
  DashboardWidget,
  DataRecord,
} from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ActionBar } from "@/features/actions/ActionBar";
import {
  computeBarChartItems,
  computeDonutSlices,
  formatAggregateMetric,
} from "@/features/dashboards/chart-helpers";
import { DashboardWidgetCard } from "@/features/dashboards/DashboardWidgetCard";
import { getRecordDisplayLabel } from "@/features/records/display-field";
import { WorkflowStatusBar } from "@/features/records/WorkflowStatusBar";
import { resolveAppLandingPath } from "@/features/shell/circular-launcher-helpers";
import { fetchModelChanges } from "@/lib/api/meta";
import arJson from "@/lib/i18n/ar.json";
import enJson from "@/lib/i18n/en.json";
import { CustomViewPage } from "@/routes/custom-view";

vi.mock("@/features/companies/CompanyContext", () => ({
  useCompany: () => ({
    company: { id: "co_1", code: "MAIN", name: "Main Co" },
  }),
}));

vi.mock("@/lib/api/custom-views", () => ({
  fetchRuntimeCustomView: vi.fn().mockResolvedValue({
    id: "cv_1",
    appApiName: "pos",
    name: "pos_terminal",
    label: "POS Terminal",
    description: null,
    html: "<div>POS</div>",
    css: "",
    js: "",
    fullScreen: true,
    sandbox: "allow-scripts",
    placement: "standalone",
    targetModel: null,
    active: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  }),
}));

vi.mock("@/features/custom-views/CustomViewHost", () => ({
  CustomViewHost: () => <div data-testid="mock-custom-view-host">host</div>,
}));

function makeQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("M78 Frontend Live-Audit Stabilization Gate", () => {
  it("V324: fetchModelChanges parses raw array responses and resolveAppLandingPath routes primary models", async () => {
    const rawServerChanges = [
      {
        id: "chg_pkg_1",
        appId: "app_sales",
        modelId: "mod_so",
        revisionFrom: 0,
        revisionTo: 1,
        planHash: "package_install",
        highestClass: "safe_additive",
        steps: [
          {
            id: "s1",
            op: "create_model",
            class: "safe_additive",
            description: "Create table sales_order",
            sql: [],
          },
        ],
        summary: "Installed model",
        appliedBy: "u_1",
        appliedByName: "Admin",
        appliedAt: "2026-12-01T10:00:00.000Z",
      },
      {
        id: "chg_idx_1",
        appId: "app_sales",
        modelId: "mod_so",
        revisionFrom: 1,
        revisionTo: 1,
        planHash: "index:idx_1",
        highestClass: "safe",
        steps: [
          {
            op: "create_index",
            description: 'Create index "idx_so_num" on (name)',
          },
        ],
        summary: "Created index",
        appliedBy: null,
        appliedAt: "2026-12-02T10:00:00.000Z",
      },
    ];

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify(rawServerChanges), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const changes = await fetchModelChanges("mod_so");
    expect(changes).toHaveLength(2);
    expect(changes[0]?.highestClass).toBe("needs_confirmation");
    expect(changes[0]?.steps[0]?.class).toBe("needs_confirmation");
    expect(changes[1]?.steps[0]?.op).toBe("create_index");
    expect(changes[1]?.steps[0]?.sql).toEqual([]);

    expect(
      resolveAppLandingPath("MAIN", {
        apiName: "crm",
        defaultDashboardId: null,
        models: [{ apiName: "crm_tag" }, { apiName: "crm_lead" }],
      }),
    ).toBe("/c/MAIN/apps/crm/crm_lead");

    expect(
      resolveAppLandingPath("MAIN", {
        apiName: "accounting",
        defaultDashboardId: null,
        models: [{ apiName: "journal_line" }, { apiName: "invoice" }],
      }),
    ).toBe("/c/MAIN/apps/accounting/invoice");

    expect(
      resolveAppLandingPath("MAIN", {
        apiName: "inventory",
        defaultDashboardId: null,
        models: [{ apiName: "stock_valuation_layer" }, { apiName: "stock_picking" }],
      }),
    ).toBe("/c/MAIN/apps/inventory/stock_picking");
  });

  it("V325: CustomViewPage renders Exit Full Screen in a non-overlapping header bar linking to /c/:company/apps/:app", async () => {
    const qc = makeQueryClient();
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/c/MAIN/apps/pos/views/pos_terminal"]}>
          <Routes>
            <Route path="/c/:companyCode/apps/:app/views/:viewName" element={<CustomViewPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const header = await screen.findByTestId("custom-view-fullscreen-header");
    expect(header.tagName).toBe("HEADER");
    expect(header.className).not.toContain("fixed");
    expect(header.className).toContain("shrink-0");

    const exitLink = screen.getByTestId("custom-view-exit-fullscreen");
    expect(exitLink).toHaveAttribute("href", "/c/MAIN/apps/pos");
    expect(header).toContainElement(exitLink);
  });

  it("V326: Workflow transitions are de-duplicated from ActionBar and only valid transitions for current state render", () => {
    const workflow: CatalogWorkflow = {
      id: "wf_1",
      fieldApiName: "state",
      initialState: "draft",
      lockedStates: ["done"],
      transitions: [
        {
          name: "confirm_order",
          label: "Confirm Order",
          fromStates: ["draft"],
          toState: "confirmed",
          variant: "default",
          guardExpr: null,
        },
        {
          name: "pack_order",
          label: "Pack Order",
          fromStates: ["confirmed"],
          toState: "packed",
          variant: "secondary",
          guardExpr: null,
        },
        {
          name: "mark_done",
          label: "Mark as Done",
          fromStates: ["packed"],
          toState: "done",
          variant: "default",
          guardExpr: null,
        },
      ],
    };

    const actions: CatalogAction[] = [
      {
        name: "confirm_order",
        label: "Confirm Order",
        placement: "form",
        formLocation: "bar",
        variant: "default",
        confirmTitle: null,
        confirmMessage: null,
        visibilityExpr: null,
        position: 0,
      },
      {
        name: "pack_order",
        label: "Pack Order",
        placement: "form",
        formLocation: "bar",
        variant: "secondary",
        confirmTitle: null,
        confirmMessage: null,
        visibilityExpr: null,
        position: 1,
      },
      {
        name: "send_quote",
        label: "Send Quote",
        placement: "form",
        formLocation: "bar",
        variant: "secondary",
        confirmTitle: null,
        confirmMessage: null,
        visibilityExpr: null,
        position: 2,
      },
    ];

    const model: CatalogModel = {
      apiName: "sales_order",
      label: "Sales Order",
      scope: "company",
      revision: 1,
      fields: [
        {
          apiName: "state",
          label: "Status",
          type: "select",
          required: true,
          unique: false,
          position: 1,
          config: {
            options: [
              { value: "draft", label: "Draft" },
              { value: "confirmed", label: "Confirmed" },
              { value: "packed", label: "Packed" },
              { value: "done", label: "Done" },
            ],
          },
        },
        {
          apiName: "name",
          label: "Reference",
          type: "text",
          required: true,
          unique: false,
          position: 0,
          config: {},
        },
      ],
      displayTemplate: "{name} ({state})",
      permissions: { read: true, create: true, update: true, delete: true },
      workflow,
      workflows: [workflow],
      actions,
    };

    const record: DataRecord = {
      id: "rec_1",
      name: "SO-001",
      state: "draft",
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
    };

    const qc = makeQueryClient();
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <ActionBar
            actions={actions}
            placement="form"
            companyCode="MAIN"
            companyId="co_1"
            appApiName="sales"
            modelApiName="sales_order"
            recordId="rec_1"
            workflows={[workflow]}
            formValues={{ state: "draft" }}
          />
          <WorkflowStatusBar
            workflow={workflow}
            model={model}
            record={record}
            companyCode="MAIN"
            companyId="co_1"
            appApiName="sales"
            onTransitionSuccess={() => undefined}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(screen.getAllByRole("button", { name: "Confirm Order" })).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Pack Order" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mark as Done" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send Quote" })).toBeInTheDocument();

    // Fix 11: record page title humanizes enum select values
    expect(getRecordDisplayLabel(record, model)).toBe("SO-001 (Draft)");
  });

  it("V327: relationPlaceholder i18n parity, no double +, KPI 2-decimal formatting, and chart M2O label resolution", () => {
    expect(enJson.form.relationPlaceholder).toBe("Select a record...");
    expect(arJson.form.relationPlaceholder).toBe("اختر سجلاً...");
    expect(enJson.builder.o2mWizard.addButton).toBe("Add One-to-Many");
    expect(arJson.builder.o2mWizard.addButton).not.toMatch(/^\+/);

    expect(formatAggregateMetric("57000.000000000000")).toBe("57,000.00");
    expect(formatAggregateMetric(57000)).toBe("57,000");
    expect(formatAggregateMetric(1234.5678)).toBe("1,234.57");

    const rows = [
      { category_id: "11111111-1111-1111-1111-111111111111", total: "57000.000000000000" },
    ];
    const barItems = computeBarChartItems(rows, "category_id", "total", {
      "11111111-1111-1111-1111-111111111111": "Electronics",
    });
    expect(barItems[0]?.label).toBe("Electronics");
    expect(barItems[0]?.formattedValue).toBe("57,000.00");

    const donutSlices = computeDonutSlices(
      [{ category_id: "22222222-2222-2222-2222-222222222222", label: "Accessories", total: 25 }],
      "category_id",
      "total",
    );
    expect(donutSlices[0]?.label).toBe("Accessories");

    const kpiWidget: DashboardWidget = {
      id: "w_kpi",
      title: "Total Value",
      type: "kpi",
      appApiName: "inventory",
      modelApiName: "stock_picking",
      metric: { alias: "sum_val", fn: "sum", field: "amount" },
    };
    const kpiData: AggregateResult = {
      rows: [{ sum_val: "57000.000000000000" }],
      totalGroups: 1,
    };

    const qc = makeQueryClient();
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <DashboardWidgetCard
            widget={kpiWidget}
            companyId="co_1"
            companyCode="MAIN"
            initialData={kpiData}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(screen.getByText("57,000.00")).toBeInTheDocument();
  });
});
