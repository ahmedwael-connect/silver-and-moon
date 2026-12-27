import {
  type CatalogField,
  type CatalogModel,
  type CatalogWorkflowTransition,
  type DataRecord,
  extractSelectOptions,
  type FilterNode,
} from "@erp/shared";
import { getAvailableTransitions, isRecordStateLocked } from "./workflow-helpers";

export const RECORD_VIEW_MODES = ["table", "kanban", "calendar", "pivot"] as const;
export type RecordViewMode = (typeof RECORD_VIEW_MODES)[number];

export const KANBAN_UNASSIGNED_KEY = "__unassigned__";
export const CALENDAR_CELL_COUNT = 42;
export const MAX_CALENDAR_PILLS_PER_DAY = 4;

export interface KanbanColumn {
  value: string;
  label: string;
  isUnassigned: boolean;
  records: DataRecord[];
}

export type KanbanMoveBlockedReason =
  "archived" | "no_permission" | "no_transition" | "state_locked";

export type KanbanMoveResolution =
  | { kind: "noop" }
  | { kind: "blocked"; reason: KanbanMoveBlockedReason }
  | { kind: "transition"; transition: CatalogWorkflowTransition }
  | { kind: "patch" };

export interface CalendarYearMonth {
  year: number;
  month: number; // 1-12
}

export interface CalendarDayCell {
  isoDate: string;
  dayOfMonth: number;
  inCurrentMonth: boolean;
}

export const CALENDAR_GRANULARITIES = ["month", "week", "day"] as const;
export type CalendarGranularity = (typeof CALENDAR_GRANULARITIES)[number];

type ModelForViews = Pick<CatalogModel, "fields"> & {
  workflow?: CatalogModel["workflow"];
};

type ModelForKanbanMove = Pick<CatalogModel, "permissions" | "workflow">;

function sortByPositionThenApiName<T extends Pick<CatalogField, "position" | "apiName">>(
  fields: readonly T[],
): T[] {
  return fields.slice().sort((a, b) => {
    if (a.position !== b.position) {
      return a.position - b.position;
    }
    return a.apiName.localeCompare(b.apiName);
  });
}

/**
 * Returns active `select` fields eligible for Kanban grouping,
 * prioritizing the workflow state field first if present.
 */
export function getEligibleKanbanFields(model: ModelForViews): CatalogField[] {
  const selectFields = sortByPositionThenApiName(model.fields.filter((f) => f.type === "select"));
  const wfField = model.workflow?.fieldApiName;
  if (!wfField) {
    return selectFields;
  }
  const idx = selectFields.findIndex((f) => f.apiName === wfField);
  if (idx <= 0) {
    return selectFields;
  }
  const prioritized = selectFields[idx];
  if (!prioritized) {
    return selectFields;
  }
  return [prioritized, ...selectFields.slice(0, idx), ...selectFields.slice(idx + 1)];
}

/**
 * Returns active `date` and `datetime` fields eligible for Calendar view,
 * prioritizing `date` fields before `datetime` fields.
 */
export function getEligibleCalendarFields(model: ModelForViews): CatalogField[] {
  const dateFields = sortByPositionThenApiName(model.fields.filter((f) => f.type === "date"));
  const datetimeFields = sortByPositionThenApiName(
    model.fields.filter((f) => f.type === "datetime"),
  );
  return [...dateFields, ...datetimeFields];
}

const PREFERRED_KANBAN_SUBTOTAL_NAMES: readonly string[] = [
  "amount_total",
  "total",
  "expected_revenue",
  "balance_due",
  "grand_total",
  "net_total",
];

const DEPRIORITIZED_KANBAN_SUBTOTAL_NAMES = new Set<string>([
  "subtotal",
  "unit_price",
  "price",
  "tax",
  "discount",
  "rate",
  "quantity",
  "qty",
]);

function getKanbanSubtotalRank(field: Pick<CatalogField, "apiName" | "type">): [number, number] {
  const preferredIdx = PREFERRED_KANBAN_SUBTOTAL_NAMES.indexOf(field.apiName);
  if (preferredIdx !== -1) {
    return [0, preferredIdx];
  }
  const isDeprioritized = DEPRIORITIZED_KANBAN_SUBTOTAL_NAMES.has(field.apiName);
  if (field.type === "decimal") {
    return [isDeprioritized ? 2 : 1, 0];
  }
  return [isDeprioritized ? 4 : 3, 0];
}

/**
 * Returns active `decimal` and `number` fields eligible for Kanban column subtotals,
 * prioritizing semantic total fields (`amount_total`, `total`, `expected_revenue`,
 * `balance_due`) over secondary amounts (`unit_price`, `subtotal`) and quantities.
 */
export function getEligibleKanbanSubtotalFields(model: ModelForViews): CatalogField[] {
  return model.fields
    .filter((f) => f.type === "decimal" || f.type === "number")
    .slice()
    .sort((a, b) => {
      const [rankA, subA] = getKanbanSubtotalRank(a);
      const [rankB, subB] = getKanbanSubtotalRank(b);
      if (rankA !== rankB) {
        return rankA - rankB;
      }
      if (subA !== subB) {
        return subA - subB;
      }
      if (a.position !== b.position) {
        return a.position - b.position;
      }
      return a.apiName.localeCompare(b.apiName);
    });
}

/**
 * Computes the numeric sum of a `number` or `decimal` field across a list of records.
 * Returns `null` when no eligible numeric field is provided.
 */
export function computeKanbanColumnSubtotal(
  records: readonly DataRecord[],
  field: Pick<CatalogField, "apiName" | "type"> | null | undefined,
): number | null {
  if (!field || (field.type !== "number" && field.type !== "decimal")) {
    return null;
  }
  let sum = 0;
  for (const record of records) {
    const raw = record[field.apiName];
    if (raw === null || raw === undefined || raw === "") {
      continue;
    }
    const parsed = typeof raw === "number" ? raw : Number(raw);
    if (Number.isFinite(parsed)) {
      sum += parsed;
    }
  }
  return Number(sum.toFixed(6));
}

/**
 * Groups records into ordered Kanban columns matching the select field's options,
 * appending an unassigned column only when at least one record has no matching value.
 */
export function groupRecordsForKanban(
  records: readonly DataRecord[],
  selectField: Pick<CatalogField, "apiName" | "config">,
): KanbanColumn[] {
  const options = extractSelectOptions(selectField.config);
  const columns: KanbanColumn[] = options.map((opt) => ({
    value: opt.value,
    label: opt.label,
    isUnassigned: false,
    records: [],
  }));
  const columnByValue = new Map<string, KanbanColumn>(columns.map((c) => [c.value, c]));
  const unassignedRecords: DataRecord[] = [];

  for (const record of records) {
    const raw = record[selectField.apiName];
    if (typeof raw === "string" && raw.length > 0) {
      const targetCol = columnByValue.get(raw);
      if (targetCol) {
        targetCol.records.push(record);
        continue;
      }
    }
    unassignedRecords.push(record);
  }

  if (unassignedRecords.length > 0) {
    columns.push({
      value: KANBAN_UNASSIGNED_KEY,
      label: KANBAN_UNASSIGNED_KEY,
      isUnassigned: true,
      records: unassignedRecords,
    });
  }

  return columns;
}

/**
 * Resolves whether moving a Kanban card to `targetValue` is a no-op, blocked,
 * a workflow transition, or a direct field patch.
 */
export function resolveKanbanCardMove(
  model: ModelForKanbanMove,
  record: DataRecord,
  groupByField: string,
  targetValue: string,
): KanbanMoveResolution {
  const currentRaw = record[groupByField];
  const currentValue = typeof currentRaw === "string" ? currentRaw : "";

  if (currentValue === targetValue) {
    return { kind: "noop" };
  }
  if (record.archivedAt) {
    return { kind: "blocked", reason: "archived" };
  }
  if (!model.permissions.update) {
    return { kind: "blocked", reason: "no_permission" };
  }

  if (model.workflow && model.workflow.fieldApiName === groupByField) {
    const available = getAvailableTransitions(model.workflow, record);
    const match = available.find((tr) => tr.toState === targetValue);
    if (!match) {
      return { kind: "blocked", reason: "no_transition" };
    }
    return { kind: "transition", transition: match };
  }

  if (isRecordStateLocked(model.workflow, record)) {
    return { kind: "blocked", reason: "state_locked" };
  }

  return { kind: "patch" };
}

const MONTH_PARAM_PATTERN = /^(\d{4})-(\d{2})$/;

/**
 * Parses a `YYYY-MM` query param into `{ year, month }` (1-12), or `null` if invalid.
 */
export function parseCalendarMonth(raw: string | null | undefined): CalendarYearMonth | null {
  if (!raw) {
    return null;
  }
  const match = MONTH_PARAM_PATTERN.exec(raw);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (!Number.isInteger(year) || !Number.isInteger(month) || year < 1 || month < 1 || month > 12) {
    return null;
  }
  return { year, month };
}

export function getCurrentUtcYearMonth(now: Date = new Date()): CalendarYearMonth {
  return {
    year: now.getUTCFullYear(),
    month: now.getUTCMonth() + 1,
  };
}

export function formatCalendarMonthParam(year: number, month: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
}

export function shiftCalendarMonth(year: number, month: number, delta: number): CalendarYearMonth {
  const shifted = new Date(Date.UTC(year, month - 1 + delta, 1));
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
  };
}

export function formatCalendarDayIso(date: Date): string {
  const y = String(date.getUTCFullYear()).padStart(4, "0");
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatUtcIsoDate(date: Date): string {
  return formatCalendarDayIso(date);
}

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Shifts a `YYYY-MM-DD` UTC calendar date string by `deltaDays` days.
 */
export function shiftCalendarDate(isoDate: string, deltaDays: number): string {
  const match = ISO_DATE_PATTERN.exec(isoDate);
  if (!match) {
    return isoDate;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const shifted = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return formatCalendarDayIso(shifted);
}

/**
 * Builds a 7-cell (Sunday–Saturday) UTC week grid containing `anchorIsoDate`.
 */
export function buildCalendarWeekGrid(anchorIsoDate: string): CalendarDayCell[] {
  const match = ISO_DATE_PATTERN.exec(anchorIsoDate);
  if (!match) {
    return [];
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const anchor = new Date(Date.UTC(year, month - 1, day));
  const weekday = anchor.getUTCDay();
  const cells: CalendarDayCell[] = [];

  for (let i = 0; i < 7; i += 1) {
    const cellDate = new Date(Date.UTC(year, month - 1, day - weekday + i));
    cells.push({
      isoDate: formatCalendarDayIso(cellDate),
      dayOfMonth: cellDate.getUTCDate(),
      inCurrentMonth: cellDate.getUTCFullYear() === year && cellDate.getUTCMonth() + 1 === month,
    });
  }

  return cells;
}

/**
 * Builds a 42-cell (6x7) UTC calendar grid for the given year & month (1-12),
 * starting on Sunday. Pure UTC math ensures identical results across all timezones.
 */
export function buildCalendarMonthGrid(year: number, month: number): CalendarDayCell[] {
  const firstOfMonth = new Date(Date.UTC(year, month - 1, 1));
  const startWeekday = firstOfMonth.getUTCDay();
  const cells: CalendarDayCell[] = [];

  for (let i = 0; i < CALENDAR_CELL_COUNT; i += 1) {
    const cellDate = new Date(Date.UTC(year, month - 1, 1 - startWeekday + i));
    const cellYear = cellDate.getUTCFullYear();
    const cellMonth = cellDate.getUTCMonth() + 1;
    cells.push({
      isoDate: formatUtcIsoDate(cellDate),
      dayOfMonth: cellDate.getUTCDate(),
      inCurrentMonth: cellYear === year && cellMonth === month,
    });
  }

  return cells;
}

/**
 * Builds a server FilterNode covering the visible 42-day calendar grid.
 */
export function buildCalendarRangeFilter(
  dateField: Pick<CatalogField, "apiName" | "type">,
  year: number,
  month: number,
): FilterNode {
  const grid = buildCalendarMonthGrid(year, month);
  const firstDay = grid[0]?.isoDate ?? formatCalendarMonthParam(year, month) + "-01";
  const lastDay = grid[grid.length - 1]?.isoDate ?? formatCalendarMonthParam(year, month) + "-28";

  if (dateField.type === "date") {
    return {
      and: [
        { field: dateField.apiName, op: "gte", value: firstDay },
        { field: dateField.apiName, op: "lte", value: lastDay },
      ],
    };
  }

  return {
    and: [
      { field: dateField.apiName, op: "gte", value: `${firstDay}T00:00:00.000Z` },
      { field: dateField.apiName, op: "lte", value: `${lastDay}T23:59:59.999Z` },
    ],
  };
}

/**
 * Buckets records by `YYYY-MM-DD` calendar key.
 * For `date` fields, uses the date string prefix directly (`slice(0, 10)`).
 * For `datetime` fields, converts to UTC calendar date.
 */
export function bucketRecordsByCalendarDay(
  records: readonly DataRecord[],
  dateField: Pick<CatalogField, "apiName" | "type">,
): Map<string, DataRecord[]> {
  const map = new Map<string, DataRecord[]>();

  for (const record of records) {
    const raw = record[dateField.apiName];
    if (typeof raw !== "string" || raw.length === 0) {
      continue;
    }

    let key: string | null = null;
    if (dateField.type === "date") {
      const candidate = raw.slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(candidate)) {
        key = candidate;
      }
    } else {
      const parsed = new Date(raw);
      if (!Number.isNaN(parsed.getTime())) {
        key = formatUtcIsoDate(parsed);
      }
    }

    if (!key) {
      continue;
    }

    const existing = map.get(key);
    if (existing) {
      existing.push(record);
    } else {
      map.set(key, [record]);
    }
  }

  return map;
}
