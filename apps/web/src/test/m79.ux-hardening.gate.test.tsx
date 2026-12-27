import type {
  AggregateResult,
  CatalogAction,
  CatalogField,
  CatalogModel,
  CatalogWorkflow,
  DashboardWidget,
  DataRecord,
  RecordStatItem,
} from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { ActionBar } from "@/features/actions/ActionBar";
import { DashboardWidgetCard } from "@/features/dashboards/DashboardWidgetCard";
import { CELL_RENDERERS } from "@/features/records/cell-renderers";
import { SmartStatButtonsBar } from "@/features/records/SmartStatButtonsBar";
import { getEligibleKanbanSubtotalFields } from "@/features/records/views-helpers";
import { normalizeStepClass } from "@/lib/api/meta";
import arDict from "@/lib/i18n/ar.json";
import enDict from "@/lib/i18n/en.json";

const mockStats: RecordStatItem[] = [
  {
    key: "auto.zero.1",
    app: "inventory",
    model: "zero_one",
    filterField: "partner_id",
    label: "Zero Auto 1",
    count: 0,
  },
  {
    key: "auto.zero.2",
    app: "inventory",
    model: "zero_two",
    filterField: "partner_id",
    label: "Zero Auto 2",
    count: 0,
  },
  {
    key: "auto.nonzero.1",
    app: "sales",
    model: "order",
    filterField: "partner_id",
    label: "Orders",
    count: 4,
  },
  {
    key: "auto.nonzero.2",
    app: "sales",
    model: "invoice",
    filterField: "partner_id",
    label: "Invoices",
    count: 2,
  },
  {
    key: "auto.nonzero.3",
    app: "sales",
    model: "delivery",
    filterField: "partner_id",
    label: "Deliveries",
    count: 1,
  },
  {
    key: "configured.sum",
    app: "sales",
    model: "revenue",
    filterField: "partner_id",
    label: "Revenue",
    count: 3,
    metric: "sum",
    metricFormat: "currency",
    metricValue: 1200,
    accent: "emerald",
  },
  {
    key: "configured.zero",
    app: "sales",
    model: "contract",
    filterField: "partner_id",
    label: "Contracts",
    count: 0,
    openSingleDirectly: true,
  },
  {
    key: "auto.nonzero.4",
    app: "support",
    model: "ticket",
    filterField: "partner_id",
    label: "Tickets",
    count: 5,
  },
  {
    key: "auto.zero.3",
    app: "crm",
    model: "lead",
    filterField: "partner_id",
    label: "Leads",
    count: 0,
  },
];

vi.mock("@/lib/api/data", () => ({
  fetchRecordStats: vi.fn().mockImplementation(async () => ({ stats: mockStats })),
}));

function flattenKeys(obj: Record<string, unknown>, prefix = ""): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      keys.push(...flattenKeys(v as Record<string, unknown>, full));
    } else {
      keys.push(full);
    }
  }
  return keys.sort();
}

function makeQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
}

describe("M79 Odoo-Grade UX Polish & QA Hardening Web Gate (V328–V331)", () => {
  it("V328: SmartStatButtonsBar renders up to 6 prioritized buttons (configured & non-zero first) and collapses remaining buttons into More (+N) popover", async () => {
    const user = userEvent.setup();
    const qc = makeQueryClient();

    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <SmartStatButtonsBar
            companyCode="MAIN"
            companyId="c1"
            app="contacts"
            model="partner"
            recordId="00000000-0000-0000-0000-000000000001"
            variant="header"
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const bar = await screen.findByTestId("smart-stat-buttons-bar");
    expect(within(bar).getByTestId("stat-button-revenue-partner_id")).toBeInTheDocument();
    expect(within(bar).getByTestId("stat-button-contract-partner_id")).toBeInTheDocument();
    expect(within(bar).getByTestId("stat-button-order-partner_id")).toBeInTheDocument();
    expect(within(bar).getByTestId("stat-button-invoice-partner_id")).toBeInTheDocument();
    expect(within(bar).getByTestId("stat-button-delivery-partner_id")).toBeInTheDocument();
    expect(within(bar).getByTestId("stat-button-ticket-partner_id")).toBeInTheDocument();

    // Zero auto buttons should be collapsed into overflow
    expect(within(bar).queryByTestId("stat-button-zero_one-partner_id")).not.toBeInTheDocument();
    expect(within(bar).queryByTestId("stat-button-zero_two-partner_id")).not.toBeInTheDocument();
    expect(within(bar).queryByTestId("stat-button-lead-partner_id")).not.toBeInTheDocument();

    const moreBtn = screen.getByTestId("smart-buttons-more-btn");
    expect(moreBtn).toHaveTextContent("More (+3)");

    await user.click(moreBtn);
    const menu = await screen.findByTestId("smart-buttons-more-menu");
    expect(within(menu).getByTestId("stat-button-zero_one-partner_id")).toBeInTheDocument();
    expect(within(menu).getByTestId("stat-button-zero_two-partner_id")).toBeInTheDocument();
    expect(within(menu).getByTestId("stat-button-lead-partner_id")).toBeInTheDocument();

    const enKeys = flattenKeys(enDict as Record<string, unknown>);
    const arKeys = flattenKeys(arDict as Record<string, unknown>);
    expect(enKeys).toEqual(arKeys);
    expect(enKeys).toContain("widgets.statButtons.more");
    expect(enKeys).toContain("widgets.statButtons.moreAriaLabel");
  });

  it("V329: DashboardWidgetCard data table shows human field label (Category) instead of raw category_id; Kanban default subtotal prefers total / amount_total over unit_price", async () => {
    const user = userEvent.setup();
    const qc = makeQueryClient();

    const widget: DashboardWidget = {
      id: "w_cat",
      title: "Sales by Category",
      type: "bar",
      appApiName: "sales",
      modelApiName: "order_line",
      groupBy: "category_id",
      metric: { alias: "revenue", fn: "sum", field: "amount_total" },
    };

    const data: AggregateResult = {
      rows: [{ category_id: "c_1", revenue: 1500 }],
      totalGroups: 1,
      groupLabels: { category_id: { c_1: "Hardware" } },
    } as AggregateResult;

    const model: Pick<CatalogModel, "fields"> = {
      fields: [
        {
          apiName: "category_id",
          label: "Category",
          type: "many_to_one",
          required: false,
          unique: false,
          position: 0,
          config: {},
        },
      ],
    };

    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <DashboardWidgetCard
            widget={widget}
            companyId="c1"
            companyCode="MAIN"
            initialData={data}
            model={model}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await user.click(screen.getByRole("button", { name: "View data table" }));
    const table = screen.getByRole("table");
    expect(within(table).getByRole("columnheader", { name: "Category" })).toBeInTheDocument();
    expect(
      within(table).queryByRole("columnheader", { name: "category_id" }),
    ).not.toBeInTheDocument();

    const kanbanModel: Pick<CatalogModel, "fields"> = {
      fields: [
        {
          apiName: "quantity",
          label: "Quantity",
          type: "number",
          required: false,
          unique: false,
          position: 0,
          config: {},
        },
        {
          apiName: "unit_price",
          label: "Unit Price",
          type: "decimal",
          required: false,
          unique: false,
          position: 1,
          config: {},
        },
        {
          apiName: "subtotal",
          label: "Subtotal",
          type: "decimal",
          required: false,
          unique: false,
          position: 2,
          config: {},
        },
        {
          apiName: "amount_total",
          label: "Total Amount",
          type: "decimal",
          required: false,
          unique: false,
          position: 3,
          config: {},
        },
      ],
    };

    const ranked = getEligibleKanbanSubtotalFields(kanbanModel);
    expect(ranked[0]?.apiName).toBe("amount_total");
    expect(ranked.at(-1)?.apiName).toBe("quantity");

    const unitPriceField = kanbanModel.fields[1];
    const totalOnlyModel: Pick<CatalogModel, "fields"> = {
      fields: [
        ...(unitPriceField ? [unitPriceField] : []),
        {
          apiName: "total",
          label: "Total",
          type: "decimal",
          required: false,
          unique: false,
          position: 4,
          config: {},
        },
      ],
    };
    expect(getEligibleKanbanSubtotalFields(totalOnlyModel)[0]?.apiName).toBe("total");
  });

  it("V330: ActionBar deduplicates workflow actions strictly by name (does NOT hide a non-workflow action that shares a label with a transition)", () => {
    const workflow: CatalogWorkflow = {
      id: "wf_1",
      fieldApiName: "state",
      initialState: "draft",
      lockedStates: ["done"],
      transitions: [
        {
          name: "confirm",
          label: "Confirm",
          fromStates: ["draft"],
          toState: "confirmed",
          variant: "default",
        },
      ],
    };

    const actions: CatalogAction[] = [
      {
        name: "confirm",
        label: "Confirm Order",
        placement: "form",
        variant: "default",
        formLocation: "bar",
        visibilityExpr: null,
        confirmTitle: null,
        confirmMessage: null,
        position: 0,
      },
      {
        name: "custom_confirm_notify",
        label: "Confirm",
        placement: "form",
        variant: "secondary",
        formLocation: "bar",
        visibilityExpr: null,
        confirmTitle: null,
        confirmMessage: null,
        position: 1,
      },
    ];

    const qc = makeQueryClient();
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <ActionBar
            actions={actions}
            placement="form"
            companyCode="MAIN"
            companyId="c1"
            appApiName="sales"
            modelApiName="sales_order"
            recordId="r1"
            workflows={[workflow]}
            formValues={{ state: "draft" }}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    // Matching name "confirm" is deduplicated
    expect(screen.queryByTestId("action-btn-confirm")).not.toBeInTheDocument();
    // Different name sharing label "Confirm" MUST remain visible
    expect(screen.getByTestId("action-btn-custom_confirm_notify")).toBeInTheDocument();
  });

  it("V331: normalizeStepClass falls back conservatively to needs_confirmation for unknown classes; list M2O cells render display labels instead of UUID prefixes", () => {
    expect(normalizeStepClass("safe")).toBe("safe");
    expect(normalizeStepClass("destructive")).toBe("destructive");
    expect(normalizeStepClass("unknown_future_class")).toBe("needs_confirmation");
    expect(normalizeStepClass(undefined)).toBe("needs_confirmation");

    const locationModel: CatalogModel = {
      apiName: "stock_location",
      label: "Locations",
      scope: "company",
      revision: 1,
      displayField: "complete_name",
      displayTemplate: "{complete_name}",
      permissions: { read: true, create: true, update: true, delete: true },
      fields: [
        {
          apiName: "name",
          label: "Name",
          type: "text",
          required: true,
          unique: false,
          position: 0,
          config: {},
        },
        {
          apiName: "complete_name",
          label: "Full Path",
          type: "text",
          required: false,
          unique: false,
          position: 1,
          config: {},
        },
      ],
    };

    const srcField: CatalogField = {
      apiName: "src_location_id",
      label: "Source Location",
      type: "many_to_one",
      required: true,
      unique: false,
      position: 0,
      config: {},
      relation: {
        app: "inventory",
        model: "stock_location",
        targetReadable: true,
      },
    };

    const uuid = "11111111-2222-3333-4444-555555555555";
    const t = (k: string): string => k;
    const M2ORenderer = CELL_RENDERERS.many_to_one;

    // 1. Expanded object with complete_name null falls back to record.name instead of UUID prefix
    const { rerender } = render(
      <M2ORenderer
        value={{ id: uuid, name: "WH/Stock", complete_name: null }}
        field={srcField}
        record={
          {
            id: "pick_1",
            src_location_id: { id: uuid, name: "WH/Stock", complete_name: null },
          } as DataRecord
        }
        resolveTargetModel={() => locationModel}
        t={t}
      />,
    );
    expect(screen.getByText("WH/Stock")).toBeInTheDocument();

    // 2. String UUID with _expanded lookup resolves display label
    rerender(
      <M2ORenderer
        value={uuid}
        field={srcField}
        record={
          {
            id: "pick_1",
            src_location_id: uuid,
            _expanded: {
              src_location_id: { id: uuid, name: "Stock", complete_name: "WH/Input" },
            },
          } as DataRecord
        }
        resolveTargetModel={() => locationModel}
        t={t}
      />,
    );
    expect(screen.getByText("WH/Input")).toBeInTheDocument();

    // 3. String UUID with _expand direct string label
    rerender(
      <M2ORenderer
        value={uuid}
        field={srcField}
        record={
          {
            id: "pick_1",
            src_location_id: uuid,
            _expand: {
              src_location_id: "Customers",
            },
          } as DataRecord
        }
        resolveTargetModel={() => locationModel}
        t={t}
      />,
    );
    expect(screen.getByText("Customers")).toBeInTheDocument();
  });
});
