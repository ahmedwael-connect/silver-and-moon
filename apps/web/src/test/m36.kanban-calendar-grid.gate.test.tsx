import type { CatalogField, CatalogModel, DataRecord } from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DataTableColumnSpec } from "@/components/table/DataTable";
import { CalendarMonthView } from "@/features/records/CalendarMonthView";
import { InlineEditableTable, isInlineCellEditable } from "@/features/records/InlineEditableTable";
import { KanbanBoardView } from "@/features/records/KanbanBoardView";
import { getSelectOptionDotClass } from "@/features/records/select-colors";
import {
  buildCalendarWeekGrid,
  computeKanbanColumnSubtotal,
  formatCalendarDayIso,
  getEligibleKanbanSubtotalFields,
  shiftCalendarDate,
} from "@/features/records/views-helpers";
import * as dataApi from "@/lib/api/data";
import { i18n } from "@/lib/i18n";
import ar from "@/lib/i18n/ar.json";
import en from "@/lib/i18n/en.json";

const DEAL_MODEL: CatalogModel = {
  apiName: "deal",
  label: "Deal",
  scope: "company",
  revision: 1,
  softDelete: true,
  displayField: "title",
  defaultColumns: ["title", "stage", "amount", "qty", "won", "close_date"],
  permissions: { read: true, create: true, update: true, delete: true },
  fields: [
    {
      apiName: "title",
      label: "Title",
      type: "text",
      required: true,
      unique: false,
      position: 0,
      config: {},
    },
    {
      apiName: "stage",
      label: "Stage",
      type: "select",
      required: true,
      unique: false,
      position: 1,
      config: {
        options: [
          { value: "lead", label: "Lead", color: "info" },
          { value: "qualified", label: "Qualified", color: "warning" },
          { value: "won", label: "Won", color: "success" },
        ],
      },
    },
    {
      apiName: "amount",
      label: "Amount",
      type: "decimal",
      required: false,
      unique: false,
      position: 2,
      config: { widget: "currency", currencyCode: "USD" },
    },
    {
      apiName: "qty",
      label: "Quantity",
      type: "number",
      required: false,
      unique: false,
      position: 3,
      config: {},
    },
    {
      apiName: "won",
      label: "Won",
      type: "boolean",
      required: false,
      unique: false,
      position: 4,
      config: {},
    },
    {
      apiName: "close_date",
      label: "Close Date",
      type: "date",
      required: false,
      unique: false,
      position: 5,
      config: {},
    },
    {
      apiName: "secret_note",
      label: "Secret Note",
      type: "text",
      required: false,
      unique: false,
      position: 6,
      config: {},
      writableRoles: ["finance"],
    },
    {
      apiName: "cover",
      label: "Cover",
      type: "image",
      required: false,
      unique: false,
      position: 7,
      config: {},
    },
  ],
  workflow: {
    fieldApiName: "stage",
    initialState: "lead",
    lockedStates: ["won"],
    transitions: [
      {
        name: "qualify",
        label: "Qualify",
        variant: "default",
        fromStates: ["lead"],
        toState: "qualified",
      },
      {
        name: "win",
        label: "Mark Won",
        variant: "default",
        fromStates: ["qualified"],
        toState: "won",
      },
    ],
  },
};

function renderWithProviders(ui: ReactElement): ReturnType<typeof render> {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <I18nextProvider i18n={i18n}>
        <MemoryRouter>{ui}</MemoryRouter>
      </I18nextProvider>
    </QueryClientProvider>,
  );
}

function mustField(model: CatalogModel, apiName: string): CatalogField {
  const f = model.fields.find((item) => item.apiName === apiName);
  if (!f) {
    throw new Error(`Missing test field ${apiName}`);
  }
  return f;
}

describe("M36 Kanban, Calendar & Spreadsheet Edit Grid web unit gate", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("V205: Kanban column header numeric subtotals & subtotal field switcher", async () => {
    const user = userEvent.setup();
    const stageField = mustField(DEAL_MODEL, "stage");
    const amountField = mustField(DEAL_MODEL, "amount");
    const qtyField = mustField(DEAL_MODEL, "qty");

    const eligible = getEligibleKanbanSubtotalFields(DEAL_MODEL);
    expect(eligible.map((f) => f.apiName)).toEqual(["amount", "qty"]);

    const records: DataRecord[] = [
      {
        id: "d1",
        createdAt: "2026-03-01T00:00:00.000Z",
        updatedAt: "2026-03-01T00:00:00.000Z",
        title: "Acme Deal",
        stage: "lead",
        amount: "1250.50",
        qty: 3,
      },
      {
        id: "d2",
        createdAt: "2026-03-01T00:00:00.000Z",
        updatedAt: "2026-03-01T00:00:00.000Z",
        title: "Beta Deal",
        stage: "lead",
        amount: "249.50",
        qty: 2,
      },
      {
        id: "d3",
        createdAt: "2026-03-01T00:00:00.000Z",
        updatedAt: "2026-03-01T00:00:00.000Z",
        title: "Gamma Deal",
        stage: "qualified",
        amount: null,
        qty: 5,
      },
    ];

    expect(computeKanbanColumnSubtotal(records, amountField)).toBe(1500);
    expect(computeKanbanColumnSubtotal(records, qtyField)).toBe(10);
    expect(computeKanbanColumnSubtotal(records, stageField)).toBeNull();
    expect(computeKanbanColumnSubtotal(records, null)).toBeNull();

    renderWithProviders(
      <KanbanBoardView
        model={DEAL_MODEL}
        records={records}
        groupByField={stageField}
        companyCode="acme"
        companyId="c1"
        appApiName="crm"
      />,
    );

    expect(screen.getByTestId("kanban-subtotal-lead")).toHaveTextContent("$ 1,500.00");
    await user.selectOptions(screen.getByTestId("kanban-subtotal-select"), "qty");
    expect(screen.getByTestId("kanban-subtotal-lead")).toHaveTextContent("5");
    expect(screen.getByTestId("kanban-subtotal-qualified")).toHaveTextContent("5");

    await user.selectOptions(screen.getByTestId("kanban-subtotal-select"), "__none__");
    expect(screen.queryByTestId("kanban-subtotal-lead")).not.toBeInTheDocument();
  });

  it("V206: Kanban rich Lunar cards, quick + Add pre-filling group column, and pointer/touch drag-and-drop move", async () => {
    const user = userEvent.setup();
    const createSpy = vi.spyOn(dataApi, "createRecord").mockResolvedValue({
      data: {
        id: "d-new",
        createdAt: "2026-03-02T00:00:00.000Z",
        updatedAt: "2026-03-02T00:00:00.000Z",
        title: "New Lead",
        stage: "lead",
      },
    });
    const updateSpy = vi.spyOn(dataApi, "updateRecord").mockResolvedValue({
      data: {
        id: "d1",
        createdAt: "2026-03-01T00:00:00.000Z",
        updatedAt: "2026-03-01T00:00:01.000Z",
        title: "Acme Deal",
        stage: "qualified",
      },
    });

    const stageField = mustField(DEAL_MODEL, "stage");
    const records: DataRecord[] = [
      {
        id: "d1",
        createdAt: "2026-03-01T00:00:00.000Z",
        updatedAt: "2026-03-01T00:00:00.000Z",
        title: "Acme Deal",
        stage: "lead",
        cover: "att-123",
      },
    ];

    // Quick + Add is shown only in workflow initial state column ("lead")
    const { unmount } = renderWithProviders(
      <KanbanBoardView
        model={DEAL_MODEL}
        records={records}
        groupByField={stageField}
        companyCode="acme"
        companyId="c1"
        appApiName="crm"
      />,
    );

    expect(screen.getByTestId("kanban-quick-add-btn-lead")).toBeInTheDocument();
    expect(screen.queryByTestId("kanban-quick-add-btn-won")).not.toBeInTheDocument();

    // Rich card renders thumbnail image for attachment ID
    const card = screen.getByTestId("kanban-card-d1");
    expect(card.querySelector("img")).not.toBeNull();

    await user.click(screen.getByTestId("kanban-quick-add-btn-lead"));
    await user.type(screen.getByTestId("kanban-quick-add-input-lead"), "New Lead");
    await user.click(screen.getByTestId("kanban-quick-add-submit-lead"));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith({
        companyId: "c1",
        app: "crm",
        model: "deal",
        payload: { stage: "lead", title: "New Lead" },
      });
    });

    unmount();

    // Pointer DnD on non-workflow model patches the groupBy field
    const nonWfModel: CatalogModel = { ...DEAL_MODEL, workflow: undefined };
    const origElementFromPoint = document.elementFromPoint;
    renderWithProviders(
      <KanbanBoardView
        model={nonWfModel}
        records={records}
        groupByField={stageField}
        companyCode="acme"
        companyId="c1"
        appApiName="crm"
      />,
    );

    const targetCol = screen.getByTestId("kanban-column-qualified");
    document.elementFromPoint = () => targetCol;
    try {
      const dragCard = screen.getByTestId("kanban-card-d1");
      fireEvent.pointerDown(dragCard, {
        pointerId: 1,
        button: 0,
        pointerType: "mouse",
        clientX: 10,
        clientY: 10,
      });
      fireEvent.pointerMove(screen.getByTestId("kanban-board"), {
        pointerId: 1,
        clientX: 100,
        clientY: 10,
      });
      fireEvent.pointerUp(screen.getByTestId("kanban-board"), {
        pointerId: 1,
        clientX: 100,
        clientY: 10,
      });
    } finally {
      document.elementFromPoint = origElementFromPoint;
    }

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith({
        companyId: "c1",
        app: "crm",
        model: "deal",
        id: "d1",
        payload: { stage: "qualified" },
        ifMatch: "2026-03-01T00:00:00.000Z",
      });
    });
  });

  it("V207: Calendar Month / Week / Day mode switching and Prev / Today / Next navigation", async () => {
    const user = userEvent.setup();
    expect(formatCalendarDayIso(new Date(Date.UTC(2026, 2, 15)))).toBe("2026-03-15");
    expect(shiftCalendarDate("2026-03-31", 1)).toBe("2026-04-01");
    expect(shiftCalendarDate("2026-03-01", -1)).toBe("2026-02-28");

    const week = buildCalendarWeekGrid("2026-03-11"); // Wednesday
    expect(week).toHaveLength(7);
    expect(week[0]?.isoDate).toBe("2026-03-08"); // Sunday
    expect(week[6]?.isoDate).toBe("2026-03-14"); // Saturday

    const closeDateField = mustField(DEAL_MODEL, "close_date");
    const onMonthChange = vi.fn();

    renderWithProviders(
      <CalendarMonthView
        model={DEAL_MODEL}
        records={[]}
        dateFields={[closeDateField]}
        activeDateField={closeDateField}
        year={2026}
        month={3}
        companyCode="acme"
        companyId="c1"
        appApiName="crm"
        onMonthChange={onMonthChange}
        onDateFieldChange={vi.fn()}
      />,
    );

    expect(screen.getByTestId("calendar-grid")).toBeInTheDocument();
    await user.click(screen.getByTestId("calendar-mode-week"));
    expect(screen.getByTestId("calendar-week-grid")).toBeInTheDocument();

    await user.click(screen.getByTestId("calendar-mode-day"));
    expect(screen.getByTestId("calendar-day-view")).toBeInTheDocument();

    await user.click(screen.getByTestId("calendar-mode-month"));
    await user.click(screen.getByTestId("calendar-next-month"));
    expect(onMonthChange).toHaveBeenCalledWith(2026, 4);

    await user.click(screen.getByTestId("calendar-prev-month"));
    expect(onMonthChange).toHaveBeenCalledWith(2026, 2);

    await user.click(screen.getByTestId("calendar-today"));
    expect(onMonthChange).toHaveBeenCalledTimes(3);
  });

  it("V208: Calendar clickable +N more day-agenda popover, color-coded status pills, and day quick-create", async () => {
    const user = userEvent.setup();
    const createSpy = vi.spyOn(dataApi, "createRecord").mockResolvedValue({
      data: {
        id: "c-new",
        createdAt: "2026-03-15T00:00:00.000Z",
        updatedAt: "2026-03-15T00:00:00.000Z",
        title: "Follow-up Call",
        close_date: "2026-03-15",
      },
    });

    const closeDateField = mustField(DEAL_MODEL, "close_date");
    const records: DataRecord[] = Array.from({ length: 6 }, (_, i) => ({
      id: `c-${i + 1}`,
      createdAt: "2026-03-01T00:00:00.000Z",
      updatedAt: "2026-03-01T00:00:00.000Z",
      title: `Deal ${i + 1}`,
      stage: i % 2 === 0 ? "won" : "lead",
      close_date: "2026-03-15",
    }));

    renderWithProviders(
      <CalendarMonthView
        model={DEAL_MODEL}
        records={records}
        dateFields={[closeDateField]}
        activeDateField={closeDateField}
        year={2026}
        month={3}
        companyCode="acme"
        companyId="c1"
        appApiName="crm"
        onMonthChange={vi.fn()}
        onDateFieldChange={vi.fn()}
      />,
    );

    // Status pill carries tinted color class (success emerald for "won")
    expect(screen.getByTestId("calendar-pill-c-1").className).toContain("emerald");

    // Clicking +2 more opens the agenda dialog showing all 6 records
    await user.click(screen.getByTestId("calendar-more-2026-03-15"));
    const dialog = screen.getByTestId("calendar-agenda-dialog");
    expect(dialog).toHaveTextContent("Deal 6");

    // Quick-create from agenda dialog pre-fills the day's date
    await user.click(screen.getByTestId("calendar-agenda-add-btn"));
    await user.type(screen.getByTestId("calendar-quick-create-input"), "Follow-up Call");
    await user.click(screen.getByTestId("calendar-quick-create-submit"));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith({
        companyId: "c1",
        app: "crm",
        model: "deal",
        payload: { close_date: "2026-03-15", title: "Follow-up Call" },
      });
    });
  });

  it("V209: InlineEditableTable single-click editing across scalar types, dirty-cell tracking, read-only enforcement (locked/archived/unwritable), batch Save & Discard", async () => {
    const user = userEvent.setup();
    const updateSpy = vi.spyOn(dataApi, "updateRecord").mockResolvedValue({
      data: {
        id: "r1",
        createdAt: "2026-03-01T00:00:00.000Z",
        updatedAt: "2026-03-01T00:00:01.000Z",
        title: "Updated Deal",
        stage: "lead",
        qty: 7,
      },
    });

    const r1: DataRecord = {
      id: "r1",
      createdAt: "2026-03-01T00:00:00.000Z",
      updatedAt: "2026-03-01T00:00:00.000Z",
      title: "Open Deal",
      stage: "lead",
      amount: "100.00",
      qty: 2,
      won: false,
      close_date: "2026-03-20",
      secret_note: "restricted",
      cover: "att-1",
    };
    const r2: DataRecord = {
      id: "r2",
      createdAt: "2026-03-01T00:00:00.000Z",
      updatedAt: "2026-03-01T00:00:00.000Z",
      title: "Won Deal",
      stage: "won",
      qty: 5,
    };
    const r3: DataRecord = {
      id: "r3",
      createdAt: "2026-03-01T00:00:00.000Z",
      updatedAt: "2026-03-01T00:00:00.000Z",
      archivedAt: "2026-03-02T00:00:00.000Z",
      title: "Archived Deal",
      stage: "lead",
      qty: 1,
    };
    const rows: DataRecord[] = [r1, r2, r3];

    // Read-only enforcement checks
    expect(isInlineCellEditable(DEAL_MODEL, mustField(DEAL_MODEL, "title"), r1, ["sales"])).toBe(
      true,
    );
    expect(isInlineCellEditable(DEAL_MODEL, mustField(DEAL_MODEL, "stage"), r1, ["sales"])).toBe(
      false,
    ); // workflow state field
    expect(
      isInlineCellEditable(DEAL_MODEL, mustField(DEAL_MODEL, "secret_note"), r1, ["sales"]),
    ).toBe(false); // writableRoles blocked
    expect(
      isInlineCellEditable(DEAL_MODEL, mustField(DEAL_MODEL, "secret_note"), r1, ["finance"]),
    ).toBe(true);
    expect(isInlineCellEditable(DEAL_MODEL, mustField(DEAL_MODEL, "cover"), r1, ["admin"])).toBe(
      false,
    ); // non-scalar image
    expect(isInlineCellEditable(DEAL_MODEL, mustField(DEAL_MODEL, "title"), r2, ["admin"])).toBe(
      false,
    ); // locked workflow state
    expect(isInlineCellEditable(DEAL_MODEL, mustField(DEAL_MODEL, "title"), r3, ["admin"])).toBe(
      false,
    ); // archived

    const columns: DataTableColumnSpec[] = [
      "title",
      "stage",
      "qty",
      "won",
      "secret_note",
      "cover",
    ].map((apiName) => {
      const f = mustField(DEAL_MODEL, apiName);
      return { id: f.apiName, label: f.label, field: f };
    });

    renderWithProviders(
      <InlineEditableTable
        model={DEAL_MODEL}
        companyCode="acme"
        companyId="c1"
        appApiName="crm"
        userRoles={["sales"]}
        columns={columns}
        rows={rows}
      />,
    );

    // Edit title on r1
    await user.click(screen.getByTestId("grid-cell-r1-title"));
    const titleInput = screen.getByTestId("grid-input-r1-title");
    await user.clear(titleInput);
    await user.type(titleInput, "Updated Deal");

    // Dirty tracking & batch footer appear
    expect(screen.getByTestId("grid-cell-r1-title")).toHaveAttribute("data-dirty", "true");
    expect(screen.getByTestId("grid-batch-footer")).toHaveTextContent("1 unsaved change");

    // Discard reverts edits
    await user.click(screen.getByTestId("grid-discard-btn"));
    expect(screen.queryByTestId("grid-batch-footer")).not.toBeInTheDocument();

    // Edit title + qty and Save all
    await user.click(screen.getByTestId("grid-cell-r1-title"));
    const titleInput2 = screen.getByTestId("grid-input-r1-title");
    await user.clear(titleInput2);
    await user.type(titleInput2, "Updated Deal");

    await user.click(screen.getByTestId("grid-cell-r1-qty"));
    const qtyInput = screen.getByTestId("grid-input-r1-qty");
    await user.clear(qtyInput);
    await user.type(qtyInput, "7");

    expect(screen.getByTestId("grid-batch-footer")).toHaveTextContent("2 unsaved changes");
    await user.click(screen.getByTestId("grid-save-all-btn"));

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith({
        companyId: "c1",
        app: "crm",
        model: "deal",
        id: "r1",
        payload: { title: "Updated Deal", qty: 7 },
        ifMatch: "2026-03-01T00:00:00.000Z",
      });
    });
  });

  it("V210: 100% EN/AR i18n parity for all new M36 keys & logical CSS helpers", () => {
    expect(Object.keys(ar.views).sort()).toEqual(Object.keys(en.views).sort());
    expect(Object.keys(ar.grid).sort()).toEqual(Object.keys(en.grid).sort());
    expect(getSelectOptionDotClass("success")).toContain("emerald");
    expect(getSelectOptionDotClass(undefined)).toBe("bg-primary");
  });
});
