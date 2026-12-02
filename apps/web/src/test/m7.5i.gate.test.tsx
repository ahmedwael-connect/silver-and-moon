import type { CatalogModel, DataRecord } from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CalendarMonthView } from "@/features/records/CalendarMonthView";
import { KanbanBoardView } from "@/features/records/KanbanBoardView";
import {
  DEFAULT_LIST_URL_STATE,
  decodeListUrlState,
  encodeListUrlState,
} from "@/features/records/list-state";
import {
  bucketRecordsByCalendarDay,
  buildCalendarMonthGrid,
  buildCalendarRangeFilter,
  formatCalendarMonthParam,
  getEligibleCalendarFields,
  getEligibleKanbanFields,
  groupRecordsForKanban,
  KANBAN_UNASSIGNED_KEY,
  parseCalendarMonth,
  resolveKanbanCardMove,
  shiftCalendarMonth,
} from "@/features/records/views-helpers";
import * as dataApi from "@/lib/api/data";
import * as workflowsApi from "@/lib/api/workflows";
import { i18n } from "@/lib/i18n";
import ar from "@/lib/i18n/ar.json";
import en from "@/lib/i18n/en.json";

const SAMPLE_MODEL: CatalogModel = {
  apiName: "task",
  label: "Task",
  scope: "company",
  revision: 1,
  softDelete: false,
  displayField: "title",
  defaultColumns: ["title", "status", "priority", "due_date"],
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
      apiName: "priority",
      label: "Priority",
      type: "select",
      required: false,
      unique: false,
      position: 1,
      config: {
        options: [
          { value: "low", label: "Low" },
          { value: "high", label: "High" },
        ],
      },
    },
    {
      apiName: "status",
      label: "Status",
      type: "select",
      required: true,
      unique: false,
      position: 2,
      config: {
        options: [
          { value: "todo", label: "To Do" },
          { value: "in_progress", label: "In Progress" },
          { value: "done", label: "Done" },
        ],
      },
    },
    {
      apiName: "created_stamp",
      label: "Created Stamp",
      type: "datetime",
      required: false,
      unique: false,
      position: 3,
      config: {},
    },
    {
      apiName: "due_date",
      label: "Due Date",
      type: "date",
      required: false,
      unique: false,
      position: 4,
      config: {},
    },
  ],
  workflow: {
    fieldApiName: "status",
    initialState: "todo",
    lockedStates: ["done"],
    transitions: [
      {
        name: "start",
        label: "Start",
        variant: "default",
        fromStates: ["todo"],
        toState: "in_progress",
      },
      {
        name: "complete",
        label: "Complete",
        variant: "default",
        fromStates: ["in_progress"],
        toState: "done",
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

function mustField(model: CatalogModel, apiName: string) {
  const f = model.fields.find((item) => item.apiName === apiName);
  if (!f) {
    throw new Error(`Missing test field ${apiName}`);
  }
  return f;
}

describe("M7.5i Kanban & Calendar Views web unit gate", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("V93: views-helpers eligible field ordering, groupRecordsForKanban, and resolveKanbanCardMove", () => {
    // Workflow field ("status") is prioritized before earlier-positioned "priority"
    const kanbanFields = getEligibleKanbanFields(SAMPLE_MODEL);
    expect(kanbanFields.map((f) => f.apiName)).toEqual(["status", "priority"]);

    // Date fields are prioritized before datetime fields
    const calFields = getEligibleCalendarFields(SAMPLE_MODEL);
    expect(calFields.map((f) => f.apiName)).toEqual(["due_date", "created_stamp"]);

    const priorityField = mustField(SAMPLE_MODEL, "priority");

    const rec1: DataRecord = {
      id: "r1",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      title: "A",
      status: "todo",
      priority: "low",
    };
    const rec2: DataRecord = {
      id: "r2",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      title: "B",
      status: "done",
      priority: null,
    };
    const records: DataRecord[] = [rec1, rec2];

    const priorityCols = groupRecordsForKanban(records, priorityField);
    expect(priorityCols.map((c) => c.value)).toEqual(["low", "high", KANBAN_UNASSIGNED_KEY]);
    expect(priorityCols[0]?.records.map((r) => r.id)).toEqual(["r1"]);
    expect(priorityCols[2]?.records.map((r) => r.id)).toEqual(["r2"]);

    // Unassigned column is omitted when all records match an option
    const statusField = mustField(SAMPLE_MODEL, "status");
    const statusCols = groupRecordsForKanban(records, statusField);
    expect(statusCols.map((c) => c.value)).toEqual(["todo", "in_progress", "done"]);

    // resolveKanbanCardMove checks
    expect(resolveKanbanCardMove(SAMPLE_MODEL, rec1, "status", "todo")).toEqual({
      kind: "noop",
    });
    expect(resolveKanbanCardMove(SAMPLE_MODEL, rec1, "status", "in_progress")).toMatchObject({
      kind: "transition",
      transition: { name: "start", toState: "in_progress" },
    });
    expect(resolveKanbanCardMove(SAMPLE_MODEL, rec1, "status", "done")).toEqual({
      kind: "blocked",
      reason: "no_transition",
    });
    expect(resolveKanbanCardMove(SAMPLE_MODEL, rec1, "priority", "high")).toEqual({
      kind: "patch",
    });
    // Locked state blocks non-workflow select moves too
    expect(resolveKanbanCardMove(SAMPLE_MODEL, rec2, "priority", "high")).toEqual({
      kind: "blocked",
      reason: "state_locked",
    });
    // Archived record blocks moves
    expect(
      resolveKanbanCardMove(
        SAMPLE_MODEL,
        { ...rec1, archivedAt: "2026-01-02T00:00:00.000Z" },
        "status",
        "in_progress",
      ),
    ).toEqual({ kind: "blocked", reason: "archived" });
    // Read-only permission blocks moves
    expect(
      resolveKanbanCardMove(
        { ...SAMPLE_MODEL, permissions: { ...SAMPLE_MODEL.permissions, update: false } },
        rec1,
        "status",
        "in_progress",
      ),
    ).toEqual({ kind: "blocked", reason: "no_permission" });
  });

  it("V94: views-helpers pure UTC calendar grid, shiftCalendarMonth, buildCalendarRangeFilter, and bucketRecordsByCalendarDay under TZ=Pacific/Auckland", () => {
    expect(parseCalendarMonth("2026-02")).toEqual({ year: 2026, month: 2 });
    expect(parseCalendarMonth("2026-13")).toBeNull();
    expect(parseCalendarMonth("bogus")).toBeNull();
    expect(formatCalendarMonthParam(2026, 3)).toBe("2026-03");
    expect(shiftCalendarMonth(2026, 1, -1)).toEqual({ year: 2025, month: 12 });
    expect(shiftCalendarMonth(2026, 12, 1)).toEqual({ year: 2027, month: 1 });

    // Feb 2026 starts on Sunday (2026-02-01) and has 28 days
    const grid = buildCalendarMonthGrid(2026, 2);
    expect(grid).toHaveLength(42);
    expect(grid[0]).toEqual({ isoDate: "2026-02-01", dayOfMonth: 1, inCurrentMonth: true });
    expect(grid[27]).toEqual({ isoDate: "2026-02-28", dayOfMonth: 28, inCurrentMonth: true });
    expect(grid[28]).toEqual({ isoDate: "2026-03-01", dayOfMonth: 1, inCurrentMonth: false });
    expect(grid[41]).toEqual({ isoDate: "2026-03-14", dayOfMonth: 14, inCurrentMonth: false });

    const dateField = mustField(SAMPLE_MODEL, "due_date");
    const datetimeField = mustField(SAMPLE_MODEL, "created_stamp");

    expect(buildCalendarRangeFilter(dateField, 2026, 2)).toEqual({
      and: [
        { field: "due_date", op: "gte", value: "2026-02-01" },
        { field: "due_date", op: "lte", value: "2026-03-14" },
      ],
    });
    expect(buildCalendarRangeFilter(datetimeField, 2026, 2)).toEqual({
      and: [
        { field: "created_stamp", op: "gte", value: "2026-02-01T00:00:00.000Z" },
        { field: "created_stamp", op: "lte", value: "2026-03-14T23:59:59.999Z" },
      ],
    });

    const records: DataRecord[] = [
      {
        id: "d1",
        createdAt: "2026-02-10T00:00:00.000Z",
        updatedAt: "2026-02-10T00:00:00.000Z",
        due_date: "2026-02-14",
        created_stamp: "2026-02-14T23:30:00.000Z",
      },
      {
        id: "d2",
        createdAt: "2026-02-10T00:00:00.000Z",
        updatedAt: "2026-02-10T00:00:00.000Z",
        due_date: "2026-02-14",
        created_stamp: "2026-02-15T01:00:00.000Z",
      },
    ];

    const byDate = bucketRecordsByCalendarDay(records, dateField);
    expect(byDate.get("2026-02-14")?.map((r) => r.id)).toEqual(["d1", "d2"]);

    const byDatetime = bucketRecordsByCalendarDay(records, datetimeField);
    expect(byDatetime.get("2026-02-14")?.map((r) => r.id)).toEqual(["d1"]);
    expect(byDatetime.get("2026-02-15")?.map((r) => r.id)).toEqual(["d2"]);
  });

  it("V95: list-state URL round-trip and catalog validation for view, groupBy, dateField, month", () => {
    // Default table omits view params
    const defaultEncoded = encodeListUrlState({ ...DEFAULT_LIST_URL_STATE, view: "table" });
    expect(defaultEncoded.toString()).toBe("");

    // Kanban round-trip
    const kanbanEncoded = encodeListUrlState({
      ...DEFAULT_LIST_URL_STATE,
      view: "kanban",
      groupBy: "priority",
    });
    expect(kanbanEncoded.get("view")).toBe("kanban");
    expect(kanbanEncoded.get("groupBy")).toBe("priority");
    const kanbanDecoded = decodeListUrlState(kanbanEncoded, SAMPLE_MODEL);
    expect(kanbanDecoded.hadInvalidUrlState).toBe(false);
    expect(kanbanDecoded.view).toBe("kanban");
    expect(kanbanDecoded.groupBy).toBe("priority");

    // Calendar round-trip
    const calEncoded = encodeListUrlState({
      ...DEFAULT_LIST_URL_STATE,
      view: "calendar",
      dateField: "due_date",
      month: "2026-02",
    });
    const calDecoded = decodeListUrlState(calEncoded, SAMPLE_MODEL);
    expect(calDecoded.hadInvalidUrlState).toBe(false);
    expect(calDecoded.view).toBe("calendar");
    expect(calDecoded.dateField).toBe("due_date");
    expect(calDecoded.month).toBe("2026-02");

    // Unsupported view on model without select/date fields falls back to table
    const titleField = mustField(SAMPLE_MODEL, "title");
    const textOnlyModel: Pick<CatalogModel, "fields"> = {
      fields: [titleField],
    };
    const unsupportedKanban = decodeListUrlState(new URLSearchParams("view=kanban"), textOnlyModel);
    expect(unsupportedKanban.hadInvalidUrlState).toBe(true);
    expect(unsupportedKanban.view).toBeUndefined();

    // Invalid groupBy or month flags hadInvalidUrlState
    const badGroupBy = decodeListUrlState(
      new URLSearchParams("view=kanban&groupBy=nonexistent"),
      SAMPLE_MODEL,
    );
    expect(badGroupBy.hadInvalidUrlState).toBe(true);
    expect(badGroupBy.view).toBe("kanban");
    expect(badGroupBy.groupBy).toBeUndefined();

    const badMonth = decodeListUrlState(
      new URLSearchParams("view=calendar&month=2026-99"),
      SAMPLE_MODEL,
    );
    expect(badMonth.hadInvalidUrlState).toBe(true);
    expect(badMonth.month).toBeUndefined();
  });

  it("V96: KanbanBoardView Move to... action, CalendarMonthView +N more overflow, and EN/AR parity", async () => {
    const user = userEvent.setup();
    const transitionSpy = vi.spyOn(workflowsApi, "executeWorkflowTransition").mockResolvedValue({
      record: {
        id: "r1",
        createdAt: "2026-02-01T00:00:00.000Z",
        updatedAt: "2026-02-01T00:00:01.000Z",
        title: "Write specs",
        status: "in_progress",
      },
      uiEffects: [],
    });
    const patchSpy = vi.spyOn(dataApi, "updateRecord");

    const statusField = mustField(SAMPLE_MODEL, "status");
    const kanbanRecords: DataRecord[] = [
      {
        id: "r1",
        createdAt: "2026-02-01T00:00:00.000Z",
        updatedAt: "2026-02-01T00:00:00.000Z",
        title: "Write specs",
        status: "todo",
        priority: "high",
        due_date: "2026-02-14",
      },
    ];

    renderWithProviders(
      <KanbanBoardView
        model={SAMPLE_MODEL}
        records={kanbanRecords}
        groupByField={statusField}
        companyCode="acme"
        companyId="c1"
        appApiName="pm"
      />,
    );

    expect(screen.getByTestId("kanban-column-todo")).toBeInTheDocument();
    expect(screen.getByTestId("kanban-card-r1")).toBeInTheDocument();

    await user.click(screen.getByTestId("kanban-move-btn-r1"));
    await user.click(screen.getByTestId("kanban-move-option-r1-in_progress"));

    await waitFor(() => {
      expect(transitionSpy).toHaveBeenCalledTimes(1);
    });
    expect(patchSpy).not.toHaveBeenCalled();

    // CalendarMonthView +N more overflow when > 4 records on same day
    const dateField = mustField(SAMPLE_MODEL, "due_date");
    const calRecords: DataRecord[] = Array.from({ length: 6 }, (_, i) => ({
      id: `c-${i + 1}`,
      createdAt: "2026-02-01T00:00:00.000Z",
      updatedAt: "2026-02-01T00:00:00.000Z",
      title: `Item ${i + 1}`,
      due_date: "2026-02-14",
    }));

    const onMonthChange = vi.fn();
    renderWithProviders(
      <CalendarMonthView
        model={SAMPLE_MODEL}
        records={calRecords}
        dateFields={[dateField]}
        activeDateField={dateField}
        year={2026}
        month={2}
        companyCode="acme"
        appApiName="pm"
        onMonthChange={onMonthChange}
        onDateFieldChange={vi.fn()}
      />,
    );

    expect(screen.getByTestId("calendar-day-2026-02-14")).toBeInTheDocument();
    expect(screen.getByTestId("calendar-more-2026-02-14")).toHaveTextContent("+2 more");
    await user.click(screen.getByTestId("calendar-next-month"));
    expect(onMonthChange).toHaveBeenCalledWith(2026, 3);

    // EN/AR views key parity
    const enViewsKeys = Object.keys(en.views).sort();
    const arViewsKeys = Object.keys(ar.views).sort();
    expect(arViewsKeys).toEqual(enViewsKeys);
  });
});
