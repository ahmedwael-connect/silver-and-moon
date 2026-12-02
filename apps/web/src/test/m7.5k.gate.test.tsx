import {
  AggregateQueryInputSchema,
  CreateModelIndexInputSchema,
  DashboardWidgetSchema,
  type FieldDto,
} from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { I18nextProvider } from "react-i18next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ModelIndexesCard } from "@/features/builder/ModelIndexesCard";
import {
  computeBarChartItems,
  computeDonutSlices,
  formatAggregateMetric,
  validateDashboardWidgetForm,
} from "@/features/dashboards/chart-helpers";
import { DashboardWidgetCard } from "@/features/dashboards/DashboardWidgetCard";
import * as analyticsApi from "@/lib/api/analytics";
import { i18n } from "@/lib/i18n";
import ar from "@/lib/i18n/ar.json";
import en from "@/lib/i18n/en.json";

function wrap(ui: ReactElement): ReactElement {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return (
    <QueryClientProvider client={qc}>
      <I18nextProvider i18n={i18n}>{ui}</I18nextProvider>
    </QueryClientProvider>
  );
}

function collectKeys(obj: Record<string, unknown>, prefix = ""): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const next = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === "object" && !Array.isArray(v)) {
      keys.push(...collectKeys(v as Record<string, unknown>, next));
    } else {
      keys.push(next);
    }
  }
  return keys;
}

describe("M7.5k Web Unit Gate (V101-V104)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    void i18n.changeLanguage("en");
  });

  it("V101: @erp/shared analytics schemas validate aggregate queries, dashboard widgets, and model index inputs", () => {
    const validAgg = AggregateQueryInputSchema.safeParse({
      groupBy: [{ field: "status" }, { field: "issued_at", dateBucket: "month" }],
      metrics: [
        { fn: "count", alias: "cnt" },
        { fn: "sum", field: "amount", alias: "total_amount" },
      ],
      sort: [{ by: "total_amount", dir: "desc" }],
      limit: 50,
    });
    expect(validAgg.success).toBe(true);

    const dupAlias = AggregateQueryInputSchema.safeParse({
      metrics: [
        { fn: "count", alias: "dup" },
        { fn: "sum", field: "amount", alias: "dup" },
      ],
    });
    expect(dupAlias.success).toBe(false);

    const validWidget = DashboardWidgetSchema.safeParse({
      id: "w1",
      type: "bar",
      title: "Sales by Status",
      appApiName: "sales",
      modelApiName: "invoice",
      groupBy: "status",
      metric: { fn: "sum", field: "amount", alias: "total" },
    });
    expect(validWidget.success).toBe(true);

    const validIndex = CreateModelIndexInputSchema.safeParse({
      name: "idx_status_code",
      fieldIds: ["f1", "f2"],
      isUnique: true,
    });
    expect(validIndex.success).toBe(true);
  });

  it("V102: chart-helpers compute bar items, donut slices, decimal formatting, and widget validation", () => {
    expect(formatAggregateMetric("12345.67")).toBe("12,345.67");
    expect(formatAggregateMetric(42)).toBe("42");
    expect(formatAggregateMetric(null)).toBe("—");

    const rows = [
      { status: "paid", total: "300.00" },
      { status: "draft", total: "100.00" },
    ];
    const bars = computeBarChartItems(rows, "status", "total");
    expect(bars).toHaveLength(2);
    expect(bars[0]?.pct).toBe(100);
    expect(bars[1]?.pct).toBeCloseTo(33.3, 1);

    const slices = computeDonutSlices(rows, "status", "total");
    expect(slices).toHaveLength(2);
    expect(slices[0]?.percentage).toBe(75);
    expect(slices[1]?.percentage).toBe(25);
    expect(slices[0]?.pathD).toContain("M ");

    expect(
      validateDashboardWidgetForm({
        type: "bar",
        title: "Chart",
        appApiName: "sales",
        modelApiName: "invoice",
        metric: { fn: "count", alias: "cnt" },
      }).ok,
    ).toBe(false);

    expect(
      validateDashboardWidgetForm({
        type: "bar",
        title: "Chart",
        appApiName: "sales",
        modelApiName: "invoice",
        groupBy: "status",
        metric: { fn: "count", alias: "cnt" },
      }).ok,
    ).toBe(true);
  });

  it("V103: DashboardWidgetCard renders KPI, SVG Bar, SVG Donut, Table, and toggles View data table", async () => {
    const user = userEvent.setup();

    render(
      wrap(
        <div className="space-y-4">
          <DashboardWidgetCard
            widget={{
              id: "w_kpi",
              type: "kpi",
              title: "Total Revenue",
              appApiName: "sales",
              modelApiName: "invoice",
              metric: { fn: "sum", field: "amount", alias: "total" },
            }}
            companyId="co-1"
            initialData={{ rows: [{ total: "1500.50" }], totalGroups: 1 }}
          />
          <DashboardWidgetCard
            widget={{
              id: "w_bar",
              type: "bar",
              title: "Revenue by Status",
              appApiName: "sales",
              modelApiName: "invoice",
              groupBy: "status",
              metric: { fn: "sum", field: "amount", alias: "total" },
            }}
            companyId="co-1"
            initialData={{
              rows: [
                { status: "paid", total: "1200.00" },
                { status: "draft", total: "300.50" },
              ],
              totalGroups: 2,
            }}
          />
          <DashboardWidgetCard
            widget={{
              id: "w_donut",
              type: "donut",
              title: "Count by Status",
              appApiName: "sales",
              modelApiName: "invoice",
              groupBy: "status",
              metric: { fn: "count", alias: "cnt" },
            }}
            companyId="co-1"
            initialData={{
              rows: [
                { status: "paid", cnt: 3 },
                { status: "draft", cnt: 1 },
              ],
              totalGroups: 2,
            }}
          />
        </div>,
      ),
    );

    expect(screen.getByText("1,500.50")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Revenue by Status" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Count by Status" })).toBeInTheDocument();

    const toggleButtons = screen.getAllByRole("button", { name: "View data table" });
    expect(toggleButtons).toHaveLength(2);
    const firstToggle = toggleButtons[0];
    expect(firstToggle).toBeDefined();
    if (firstToggle) {
      await user.click(firstToggle);
    }

    expect(screen.queryByRole("img", { name: "Revenue by Status" })).not.toBeInTheDocument();
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getByText("1,200.00")).toBeInTheDocument();
  });

  it("V104: ModelIndexesCard displays logical field names only (zero ixu_ leakage) and en.json/ar.json have 100% parity", async () => {
    vi.spyOn(analyticsApi, "listModelIndexes").mockResolvedValue({
      indexes: [
        {
          id: "abcdef0123456789",
          appId: "app1",
          modelId: "mod1",
          name: "idx_status_code",
          fieldIds: ["f1", "f2"],
          fieldApiNames: ["status", "code"],
          isUnique: true,
          createdBy: "admin",
          createdAt: "2026-12-02T10:00:00.000Z",
        },
      ],
    });

    const fields: FieldDto[] = [
      {
        id: "f1",
        modelId: "mod1",
        apiName: "status",
        label: "Status",
        type: "text",
        required: true,
        unique: false,
        config: {},
        position: 0,
        status: "active",
        physicalColumn: "f_f1",
        createdAt: "2026-12-02T10:00:00.000Z",
      },
      {
        id: "f2",
        modelId: "mod1",
        apiName: "code",
        label: "Code",
        type: "text",
        required: true,
        unique: false,
        config: {},
        position: 1,
        status: "active",
        physicalColumn: "f_f2",
        createdAt: "2026-12-02T10:00:00.000Z",
      },
    ];

    const { container } = render(wrap(<ModelIndexesCard modelId="mod1" fields={fields} />));
    await waitFor(() => {
      expect(screen.getByText("idx_status_code")).toBeInTheDocument();
    });
    expect(screen.getByText(/status, code/)).toBeInTheDocument();
    expect(container.textContent).not.toContain("ixu_");

    const enKeys = new Set(collectKeys(en as Record<string, unknown>));
    const arKeys = new Set(collectKeys(ar as Record<string, unknown>));
    expect([...enKeys].filter((k) => !arKeys.has(k))).toEqual([]);
    expect([...arKeys].filter((k) => !enKeys.has(k))).toEqual([]);
  });
});
