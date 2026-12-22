import { type CatalogModel, formatDisplayTemplate } from "@erp/shared";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getRecordDisplayLabel } from "@/features/records/display-field";
import { GroupedListView } from "@/features/records/GroupedListView";
import { buildPivotCsv, PivotMatrixView } from "@/features/records/PivotMatrixView";
import { RecordPreviewDrawer } from "@/features/records/RecordPreviewDrawer";
import arDict from "@/lib/i18n/ar.json";
import enDict from "@/lib/i18n/en.json";

const runAggregateMock = vi.fn();
const fetchRecordListMock = vi.fn();
const queryModelPivotMock = vi.fn();
const updateRecordMock = vi.fn();

vi.mock("@/lib/api/analytics", () => ({
  runAggregate: (...args: unknown[]) => runAggregateMock(...args),
}));

vi.mock("@/lib/api/data", () => ({
  fetchRecordList: (...args: unknown[]) => fetchRecordListMock(...args),
  queryModelPivot: (...args: unknown[]) => queryModelPivotMock(...args),
  updateRecord: (...args: unknown[]) => updateRecordMock(...args),
}));

const sampleModel: CatalogModel = {
  apiName: "order",
  label: "Order",
  scope: "company",
  revision: 1,
  displayField: "number",
  displayTemplate: "{number} — {customer_id}",
  defaultColumns: ["number", "status", "total"],
  softDelete: false,
  permissions: { read: true, create: true, update: true, delete: true },
  fields: [
    {
      apiName: "number",
      label: "Number",
      type: "text",
      required: true,
      unique: true,
      position: 0,
      config: {},
    },
    {
      apiName: "status",
      label: "Status",
      type: "select",
      required: false,
      unique: false,
      position: 1,
      config: {
        options: [
          { value: "draft", label: "Draft" },
          { value: "confirmed", label: "Confirmed" },
        ],
      },
    },
    {
      apiName: "total",
      label: "Total",
      type: "number",
      required: false,
      unique: false,
      position: 2,
      config: {},
    },
    {
      apiName: "customer_id",
      label: "Customer",
      type: "many_to_one",
      required: false,
      unique: false,
      position: 3,
      config: {},
      relation: { app: "sales", model: "customer", targetReadable: true },
    },
  ],
};

describe("M35 Relational Intelligence, Group-By Subtotals, 2D Pivot & Split Preview (V201–V204)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("V201: getRecordDisplayLabel & formatDisplayTemplate resolve composite labels and fall back cleanly", () => {
    const labelWithExpanded = getRecordDisplayLabel(
      {
        id: "12345678-1111-1111-1111-111111111111",
        number: "SO-001",
        customer_id: { id: "c1", name: "Acme Corp" },
      },
      sampleModel,
    );
    expect(labelWithExpanded).toBe("SO-001 — Acme Corp");

    const labelWithMap = formatDisplayTemplate(
      "{number} — {customer_id}",
      { number: "SO-002", customer_id: "cust-2" },
      sampleModel.fields,
      { "cust-2": "Beta LLC" },
    );
    expect(labelWithMap).toBe("SO-002 — Beta LLC");

    const fallback = getRecordDisplayLabel(
      { id: "12345678-1111-1111-1111-111111111111", number: "SO-003" },
      { ...sampleModel, displayTemplate: "{customer_id}" },
    );
    expect(fallback).toBe("SO-003");
  });

  it("V202: GroupedListView renders collapsible 2-level headers, counts, subtotals, and lazy row loading", async () => {
    runAggregateMock
      .mockResolvedValueOnce({
        rows: [{ status: "confirmed", row_count: 2, sum_total: 350 }],
        totalGroups: 1,
      })
      .mockResolvedValueOnce({
        rows: [{ customer_id: "cust-1", row_count: 2, sum_total: 350 }],
        totalGroups: 1,
      });

    fetchRecordListMock.mockResolvedValueOnce({
      data: [{ id: "rec-1", number: "SO-001", status: "confirmed", total: 100 }],
      page: { limit: 50, offset: 0, hasMore: false },
    });

    const onRowClick = vi.fn();
    render(
      <GroupedListView
        model={sampleModel}
        appApiName="sales"
        companyId="comp-1"
        groupByFields={["status", "customer_id"]}
        visibleColumns={sampleModel.fields.slice(0, 3)}
        onRowClick={onRowClick}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId("group-l1-toggle-confirmed")).toBeInTheDocument();
    });
    expect(screen.getByTestId("group-l1-confirmed")).toHaveTextContent("Confirmed");
    expect(screen.getByTestId("group-l1-confirmed")).toHaveTextContent("350");

    fireEvent.click(screen.getByTestId("group-l1-toggle-confirmed"));
    await waitFor(() => {
      expect(screen.getByTestId("group-l2-toggle-confirmed::cust-1")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("group-l2-toggle-confirmed::cust-1"));
    await waitFor(() => {
      expect(screen.getByTestId("grouped-row-rec-1")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("grouped-row-rec-1"));
    expect(onRowClick).toHaveBeenCalledWith(expect.objectContaining({ id: "rec-1" }));
  });

  it("V203: PivotMatrixView renders 2D matrix, totals, UTF-8 BOM CSV export, and 1-click drill-down", async () => {
    const mockPivotResult = {
      rows: [{ key: "confirmed", label: "Confirmed" }],
      cols: [{ key: "cust-1", label: "Acme" }],
      cells: [{ rowKey: "confirmed", colKey: "cust-1", value: 350, count: 2 }],
      rowTotals: { confirmed: 350 },
      colTotals: { "cust-1": 350 },
      grandTotal: 350,
      totalCount: 2,
    };
    queryModelPivotMock.mockResolvedValueOnce(mockPivotResult);

    const onDrillDown = vi.fn();
    render(
      <PivotMatrixView
        model={sampleModel}
        appApiName="sales"
        companyId="comp-1"
        onDrillDown={onDrillDown}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId("pivot-grand-total")).toHaveTextContent("350");
    });

    const csv = buildPivotCsv(mockPivotResult, "Status", "Total", "Unassigned");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("Confirmed,350,350");

    fireEvent.click(screen.getByTestId("pivot-cell-confirmed-cust-1"));
    expect(onDrillDown).toHaveBeenCalledTimes(1);
  });

  it("V204: RecordPreviewDrawer quick-view/edit + 100% EN/AR i18n parity for M35 keys", async () => {
    updateRecordMock.mockResolvedValueOnce({
      data: { id: "rec-1", number: "SO-001-REV", status: "confirmed", total: 100 },
    });
    const onOpenFull = vi.fn();
    const onSaved = vi.fn();

    render(
      <RecordPreviewDrawer
        open={true}
        record={{ id: "rec-1", number: "SO-001", status: "confirmed", total: 100 }}
        model={sampleModel}
        appApiName="sales"
        companyId="comp-1"
        onClose={vi.fn()}
        onOpenFullSheet={onOpenFull}
        onSaved={onSaved}
      />,
    );

    expect(screen.getByTestId("preview-title")).toHaveTextContent("SO-001");
    fireEvent.change(screen.getByTestId("preview-input-number"), {
      target: { value: "SO-001-REV" },
    });
    fireEvent.click(screen.getByTestId("preview-save-btn"));
    await waitFor(() => {
      expect(updateRecordMock).toHaveBeenCalledTimes(1);
      expect(onSaved).toHaveBeenCalledTimes(1);
    });

    fireEvent.click(screen.getByTestId("preview-open-full-btn"));
    expect(onOpenFull).toHaveBeenCalledTimes(1);

    // EN/AR parity check for M35 namespaces
    expect(Object.keys(enDict.groupedList).sort()).toEqual(Object.keys(arDict.groupedList).sort());
    expect(Object.keys(enDict.pivot).sort()).toEqual(Object.keys(arDict.pivot).sort());
    expect(Object.keys(enDict.pivot.bucket).sort()).toEqual(
      Object.keys(arDict.pivot.bucket).sort(),
    );
    expect(Object.keys(enDict.pivot.fn).sort()).toEqual(Object.keys(arDict.pivot.fn).sort());
    expect(Object.keys(enDict.preview).sort()).toEqual(Object.keys(arDict.preview).sort());
    expect(enDict.views.pivot).toBeTruthy();
    expect(arDict.views.pivot).toBeTruthy();
  });
});
