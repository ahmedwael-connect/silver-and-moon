import type { CatalogModel, DataRecord } from "@erp/shared";
import { FormLayoutSchema } from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DatePickerPopoverField } from "@/features/records/date-picker-popover";
import { GroupedListView } from "@/features/records/GroupedListView";
import { InlineEditableTable } from "@/features/records/InlineEditableTable";
import { ListOmnibar } from "@/features/records/ListOmnibar";
import { PivotMatrixView } from "@/features/records/PivotMatrixView";
import { RecordPreviewDrawer } from "@/features/records/RecordPreviewDrawer";
import { SmartStatButtonsBar } from "@/features/records/SmartStatButtonsBar";
import { getFieldFileUrl } from "@/lib/api/attachments";
import { i18n } from "@/lib/i18n";
import { resolvePinnedApps } from "@/lib/workbench-prefs";

const mockRunAggregate = vi.fn();
const mockQueryModelPivot = vi.fn();
const mockFetchRecordList = vi.fn();
const mockUpdateRecord = vi.fn();
const mockFetchRecordStats = vi.fn();
const mockListMyOpenActivities = vi.fn();

vi.mock("@/lib/api/analytics", () => ({
  runAggregate: (...args: unknown[]) => mockRunAggregate(...args),
}));

vi.mock("@/lib/api/data", () => ({
  fetchRecordList: (...args: unknown[]) => mockFetchRecordList(...args),
  updateRecord: (...args: unknown[]) => mockUpdateRecord(...args),
  fetchRecordStats: (...args: unknown[]) => mockFetchRecordStats(...args),
  queryModelPivot: (...args: unknown[]) => mockQueryModelPivot(...args),
}));

vi.mock("@/lib/api/me", () => ({
  listMyOpenActivities: (...args: unknown[]) => mockListMyOpenActivities(...args),
}));

function makeTestModel(overrides?: Partial<CatalogModel>): CatalogModel {
  return {
    apiName: "order",
    label: "Order",
    scope: "company",
    revision: 1,
    permissions: { read: true, create: true, update: true, delete: true },
    fields: [
      {
        apiName: "name",
        label: "Name",
        type: "text",
        required: true,
        unique: false,
        readonly: false,
        position: 0,
        config: {},
      },
      {
        apiName: "status",
        label: "Status",
        type: "select",
        required: false,
        unique: false,
        readonly: false,
        position: 1,
        config: {
          options: [
            { value: "draft", label: "Draft" },
            { value: "approved", label: "Approved" },
          ],
        },
      },
      {
        apiName: "active",
        label: "Active",
        type: "boolean",
        required: false,
        unique: false,
        readonly: false,
        position: 2,
        config: {},
      },
      {
        apiName: "secret_note",
        label: "Secret Note",
        type: "text",
        required: false,
        unique: false,
        readonly: false,
        position: 3,
        writableRoles: ["manager"],
        config: {},
      },
      {
        apiName: "total",
        label: "Total",
        type: "number",
        required: false,
        unique: false,
        readonly: false,
        position: 4,
        config: {},
      },
    ],
    workflow: {
      fieldApiName: "status",
      initialState: "draft",
      lockedStates: ["approved"],
      transitions: [],
    },
    ...overrides,
  };
}

describe("M42 Frontend, Builder, Views, Widgets & Lunar OS Stabilization Gate Tests (V225-V228)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
  });

  it("V225: Stat button ?f= URL, getFieldFileUrl ?companyId=, and Lunar Desktop pinning baseline preservation", async () => {
    mockFetchRecordStats.mockResolvedValue({
      stats: [
        {
          key: "orders",
          app: "sales",
          model: "order",
          filterField: "customer_id",
          label: "Orders",
          count: 3,
        },
      ],
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={qc}>
          <MemoryRouter>
            <SmartStatButtonsBar
              companyCode="SUB"
              companyId="comp-2"
              app="crm"
              model="customer"
              recordId="rec-123"
            />
          </MemoryRouter>
        </QueryClientProvider>
      </I18nextProvider>,
    );

    const btn = await screen.findByTestId("stat-button-order-customer_id");
    const href = btn.getAttribute("href") ?? "";
    expect(href).toContain("?f=");
    expect(href).not.toContain("?filter=");
    const parsedUrl = new URL(href, "http://localhost");
    expect(JSON.parse(parsedUrl.searchParams.get("f") ?? "{}")).toEqual({
      match: "all",
      conditions: [{ field: "customer_id", op: "eq", value: "rec-123" }],
    });

    // getFieldFileUrl appends companyId for secondary companies
    expect(
      getFieldFileUrl({
        companyId: "comp-2",
        app: "crm",
        model: "customer",
        attachmentId: "att-1",
        inline: true,
      }),
    ).toBe("/data/crm/customer/field-file/att-1?inline=1&companyId=comp-2");
    expect(
      getFieldFileUrl({
        companyId: null,
        app: "crm",
        model: "customer",
        attachmentId: "att-1",
      }),
    ).toBe("/data/crm/customer/field-file/att-1");

    // First user override preserves the first-4 baseline when no admin defaults exist
    const apps = [
      { apiName: "crm", iconConfig: null },
      { apiName: "sales", iconConfig: null },
      { apiName: "inventory", iconConfig: null },
      { apiName: "accounting", iconConfig: null },
      { apiName: "hr", iconConfig: null },
    ];
    expect(resolvePinnedApps(apps, { hr: true }).map((a) => a.apiName)).toEqual([
      "crm",
      "sales",
      "inventory",
      "accounting",
      "hr",
    ]);
    expect(resolvePinnedApps(apps, { sales: false }).map((a) => a.apiName)).toEqual([
      "crm",
      "inventory",
      "accounting",
    ]);
  });

  it("V226: Pivot boolean drill-down coerces strings and RecordPreviewDrawer enforces select widget & ACL guards", async () => {
    const model = makeTestModel();
    const onDrillDown = vi.fn();
    mockQueryModelPivot.mockResolvedValue({
      rows: [
        { key: "true", label: "true" },
        { key: "false", label: "false" },
      ],
      cols: [{ key: "", label: "Total" }],
      cells: [
        { rowKey: "true", colKey: "", value: 120, count: 2 },
        { rowKey: "false", colKey: "", value: 40, count: 1 },
      ],
      rowTotals: { true: 120, false: 40 },
      colTotals: { "": 160 },
      grandTotal: 160,
      grandCount: 3,
      truncated: false,
    });

    render(
      <I18nextProvider i18n={i18n}>
        <PivotMatrixView
          model={model}
          appApiName="sales"
          companyId="comp-1"
          onDrillDown={onDrillDown}
        />
      </I18nextProvider>,
    );

    const rowSelect = screen.getByTestId("pivot-row-select");
    fireEvent.change(rowSelect, { target: { value: "active" } });
    const colSelect = screen.getByTestId("pivot-col-select");
    fireEvent.change(colSelect, { target: { value: "" } });

    const cell = await screen.findByTestId("pivot-cell-true-");
    fireEvent.click(cell);
    expect(onDrillDown).toHaveBeenCalledWith({
      field: "active",
      op: "eq",
      value: true,
    });

    // RecordPreviewDrawer: non-workflow select renders <select>, workflow field & restricted role field stay read-only
    const drawerModel = makeTestModel({
      fields: [
        ...model.fields,
        {
          apiName: "priority",
          label: "Priority",
          type: "select",
          required: false,
          unique: false,
          readonly: false,
          position: 5,
          config: {
            options: [
              { value: "low", label: "Low" },
              { value: "high", label: "High" },
            ],
          },
        },
      ],
    });
    const record: DataRecord = {
      id: "r1",
      name: "Order 1",
      status: "draft",
      priority: "low",
      active: true,
      secret_note: "classified",
      total: 10,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      createdBy: "u1",
      updatedBy: "u1",
      archivedAt: null,
      archivedBy: null,
    };

    render(
      <I18nextProvider i18n={i18n}>
        <RecordPreviewDrawer
          open={true}
          record={record}
          model={drawerModel}
          appApiName="sales"
          companyId="comp-1"
          userRoles={["user"]}
          onClose={vi.fn()}
          onOpenFullSheet={vi.fn()}
        />
      </I18nextProvider>,
    );

    const priorityInput = screen.getByTestId("preview-input-priority");
    expect(priorityInput.tagName).toBe("SELECT");
    expect(screen.queryByTestId("preview-input-status")).not.toBeInTheDocument();
    expect(screen.queryByTestId("preview-input-secret_note")).not.toBeInTheDocument();
  });

  it("V227: InlineEditableTable keeps cross-page edits, GroupedListView surfaces errors & refreshes, FormLayoutSchema accepts fieldSpans", async () => {
    // 1. FormLayoutSchema accepts fieldSpans
    const parsedLayout = FormLayoutSchema.safeParse({
      headerFieldIds: ["f1"],
      fieldSpans: { f1: 2, f2: 1 },
    });
    expect(parsedLayout.success).toBe(true);
    if (parsedLayout.success) {
      expect(parsedLayout.data.fieldSpans).toEqual({ f1: 2, f2: 1 });
    }

    // 2. InlineEditableTable preserves edits across pagination
    const model = makeTestModel();
    const rowPage1: DataRecord = {
      id: "rec-page-1",
      name: "Page 1 Order",
      status: "draft",
      active: true,
      total: 10,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T10:00:00.000Z",
      createdBy: "u1",
      updatedBy: "u1",
      archivedAt: null,
      archivedBy: null,
    };
    const rowPage2: DataRecord = {
      ...rowPage1,
      id: "rec-page-2",
      name: "Page 2 Order",
      updatedAt: "2026-01-02T10:00:00.000Z",
    };
    mockUpdateRecord.mockResolvedValue({ data: { ...rowPage1, name: "Edited Page 1" } });

    const nameCol = {
      id: "name",
      label: "Name",
      kind: "field" as const,
      field: model.fields[0],
      sortable: true,
    };

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { rerender } = render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={qc}>
          <MemoryRouter>
            <InlineEditableTable
              model={model}
              companyCode="MAIN"
              companyId="comp-1"
              appApiName="sales"
              userRoles={["admin"]}
              columns={[nameCol]}
              rows={[rowPage1]}
            />
          </MemoryRouter>
        </QueryClientProvider>
      </I18nextProvider>,
    );

    const cell = screen.getByTestId("grid-cell-rec-page-1-name");
    fireEvent.click(cell);
    const input = await screen.findByTestId("grid-input-rec-page-1-name");
    fireEvent.change(input, { target: { value: "Edited Page 1" } });
    fireEvent.blur(input);

    // Move to page 2 where rowPage1 is no longer in `rows`
    rerender(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={qc}>
          <MemoryRouter>
            <InlineEditableTable
              model={model}
              companyCode="MAIN"
              companyId="comp-1"
              appApiName="sales"
              userRoles={["admin"]}
              columns={[nameCol]}
              rows={[rowPage2]}
            />
          </MemoryRouter>
        </QueryClientProvider>
      </I18nextProvider>,
    );

    fireEvent.click(screen.getByTestId("grid-save-all-btn"));
    await waitFor(() => {
      expect(mockUpdateRecord).toHaveBeenCalledWith(
        expect.objectContaining({
          id: "rec-page-1",
          payload: { name: "Edited Page 1" },
          ifMatch: "2026-01-01T10:00:00.000Z",
        }),
      );
    });

    // 3. GroupedListView shows error banner when loading rows fails
    mockRunAggregate.mockResolvedValue({
      rows: [{ status: "draft", row_count: 2 }],
    });
    mockFetchRecordList.mockRejectedValue(new Error("Group rows failed"));

    render(
      <I18nextProvider i18n={i18n}>
        <GroupedListView
          model={model}
          appApiName="sales"
          companyId="comp-1"
          groupByFields={["status"]}
          visibleColumns={model.fields.slice(0, 1)}
          onRowClick={vi.fn()}
        />
      </I18nextProvider>,
    );

    const l1Toggle = await screen.findByTestId("group-l1-toggle-draft");
    expect(l1Toggle.querySelector("svg")?.getAttribute("class")).toContain("rtl:rotate-180");
    fireEvent.click(l1Toggle);
    expect(await screen.findByTestId("grouped-list-error")).toHaveTextContent("Group rows failed");
  });

  it("V228: DatePickerPopoverField and ListOmnibar close on Escape", async () => {
    render(
      <I18nextProvider i18n={i18n}>
        <DatePickerPopoverField
          id="date-1"
          fieldApiName="order_date"
          value="2026-05-10"
          onChange={vi.fn()}
          onBlur={vi.fn()}
          disabled={false}
          hasError={false}
          mode="date"
          t={i18n.t.bind(i18n)}
        />
      </I18nextProvider>,
    );

    fireEvent.click(screen.getByTestId("date-popover-trigger-order_date"));
    expect(screen.getByTestId("date-popover-order_date")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("date-popover-order_date")).not.toBeInTheDocument();

    const model = makeTestModel();
    render(
      <I18nextProvider i18n={i18n}>
        <ListOmnibar
          model={model}
          companyCode="MAIN"
          companyId="comp-1"
          userId="u1"
          isAdmin={true}
          q=""
          filter={{ match: "all", conditions: [] }}
          inlineFilterError={null}
          views={[]}
          activeViewId={null}
          pinnedViewIds={new Set()}
          visibleColumnIds={["name"]}
          density="comfortable"
          onQuickSearchChange={vi.fn()}
          onFilterChange={vi.fn()}
          onClearAllFilters={vi.fn()}
          onSelectView={vi.fn()}
          onOpenSaveDialog={vi.fn()}
          onSetDefaultView={vi.fn()}
          onDeleteView={vi.fn()}
          onTogglePinView={vi.fn()}
          onToggleColumn={vi.fn()}
          onResetColumns={vi.fn()}
          onDensityChange={vi.fn()}
        />
      </I18nextProvider>,
    );

    fireEvent.click(screen.getByTestId("omnibar-dropdown-trigger"));
    expect(screen.getByTestId("omnibar-dropdown-panel")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("omnibar-dropdown-panel")).not.toBeInTheDocument();
  });
});
