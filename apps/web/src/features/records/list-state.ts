import {
  ARCHIVED_FILTER_VALUES,
  type ArchivedFilter,
  type CatalogField,
  type CatalogModel,
  type FieldType,
  type FilterLeaf,
  type FilterNode,
  FilterNodeSchema,
  UI_FILTER_OPERATORS_BY_FIELD_TYPE,
  UI_SYSTEM_COLUMN_FILTER_OPERATORS,
  UI_SYSTEM_COLUMN_NAMES,
  type UiFilterOperator,
  UiFilterOperatorSchema,
  uiOperatorToApiOperator,
  type UiSystemColumnName,
} from "@erp/shared";
import { z } from "zod";
import {
  getEligibleCalendarFields,
  getEligibleKanbanFields,
  parseCalendarMonth,
  type RecordViewMode,
} from "./views-helpers";

export const ALLOWED_PAGE_SIZES = [25, 50, 100] as const;
export type PageSize = (typeof ALLOWED_PAGE_SIZES)[number];
export const DEFAULT_PAGE_SIZE: PageSize = 50;
export const MAX_URL_FILTER_LENGTH = 4000;
export const MAX_UI_CONDITIONS = 20;
export const MAX_SORT_KEYS = 3;
export const MAX_QUICK_SEARCH_TEXT_FIELDS = 5;
export const MAX_QUICK_SEARCH_LENGTH = 200;

export interface UiFilterCondition {
  field: string;
  op: UiFilterOperator;
  value?: unknown;
}

export interface UiFilterState {
  match: "all" | "any";
  conditions: UiFilterCondition[];
}

export interface SortEntry {
  field: string;
  direction: "asc" | "desc";
}

export interface ListPrefill {
  field: string;
  value: string;
}

export interface ListUrlState {
  q: string;
  filter: UiFilterState;
  domain?: FilterNode | null;
  prefill?: ListPrefill | null;
  sort: SortEntry[];
  page: number;
  size: PageSize;
  archived?: ArchivedFilter;
  view?: RecordViewMode;
  groupBy?: string | null;
  dateField?: string | null;
  month?: string | null;
}

export type ListViewState = ListUrlState;

export interface DecodedListUrlState extends ListUrlState {
  hadInvalidUrlState: boolean;
}

export const DEFAULT_UI_FILTER_STATE: UiFilterState = {
  match: "all",
  conditions: [],
};

export const DEFAULT_LIST_URL_STATE: ListUrlState = {
  q: "",
  filter: DEFAULT_UI_FILTER_STATE,
  sort: [],
  page: 1,
  size: DEFAULT_PAGE_SIZE,
  archived: "active",
};

const RawUiFilterConditionSchema = z
  .object({
    field: z.string().min(1).max(100),
    op: UiFilterOperatorSchema,
    value: z.unknown().optional(),
  })
  .strict();

const RawUiFilterStateSchema = z
  .object({
    match: z.enum(["all", "any"]),
    conditions: z.array(RawUiFilterConditionSchema).max(MAX_UI_CONDITIONS),
  })
  .strict();

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATETIME_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})$/;
const DECIMAL_PATTERN = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isRealCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

export function isUiSystemColumn(name: string): name is UiSystemColumnName {
  return (UI_SYSTEM_COLUMN_NAMES as readonly string[]).includes(name);
}

export function getAllowedUiOperatorsForTarget(
  model: Pick<CatalogModel, "fields">,
  fieldName: string,
): { fieldType: FieldType; allowedOps: readonly UiFilterOperator[]; field?: CatalogField } | null {
  if (isUiSystemColumn(fieldName)) {
    const sysType: FieldType =
      fieldName === "createdAt" || fieldName === "updatedAt" ? "datetime" : "text";
    return {
      fieldType: sysType,
      allowedOps: UI_SYSTEM_COLUMN_FILTER_OPERATORS[fieldName],
    };
  }

  const found = model.fields.find((f) => f.apiName === fieldName);
  if (!found) {
    return null;
  }

  return {
    fieldType: found.type,
    allowedOps: UI_FILTER_OPERATORS_BY_FIELD_TYPE[found.type],
    field: found,
  };
}

export function validateAndNormalizeConditionValue(
  fieldType: FieldType,
  op: UiFilterOperator,
  rawValue: unknown,
): { valid: true; value?: unknown } | { valid: false } {
  if (op === "is_empty" || op === "is_not_empty") {
    return { valid: true };
  }

  switch (fieldType) {
    case "text": {
      if (typeof rawValue !== "string" || rawValue.length > 500) {
        return { valid: false };
      }
      if (
        (op === "contains" || op === "startswith" || op === "endswith") &&
        rawValue.length === 0
      ) {
        return { valid: false };
      }
      return { valid: true, value: rawValue };
    }
    case "number": {
      if (
        typeof rawValue !== "number" ||
        !Number.isInteger(rawValue) ||
        !Number.isSafeInteger(rawValue)
      ) {
        return { valid: false };
      }
      return { valid: true, value: rawValue };
    }
    case "decimal": {
      if (typeof rawValue !== "string") {
        return { valid: false };
      }
      const trimmed = rawValue.trim();
      if (!DECIMAL_PATTERN.test(trimmed) || trimmed.length > 60) {
        return { valid: false };
      }
      return { valid: true, value: trimmed };
    }
    case "boolean": {
      if (typeof rawValue !== "boolean") {
        return { valid: false };
      }
      return { valid: true, value: rawValue };
    }
    case "date": {
      if (typeof rawValue !== "string") {
        return { valid: false };
      }
      const match = DATE_PATTERN.exec(rawValue);
      if (!match) {
        return { valid: false };
      }
      if (!isRealCalendarDate(Number(match[1]), Number(match[2]), Number(match[3]))) {
        return { valid: false };
      }
      return { valid: true, value: rawValue };
    }
    case "datetime": {
      if (typeof rawValue !== "string") {
        return { valid: false };
      }
      const match = DATETIME_PATTERN.exec(rawValue);
      if (!match) {
        return { valid: false };
      }
      if (
        !isRealCalendarDate(Number(match[1]), Number(match[2]), Number(match[3])) ||
        Number(match[4]) > 23 ||
        Number(match[5]) > 59 ||
        Number(match[6]) > 59 ||
        Number.isNaN(Date.parse(rawValue))
      ) {
        return { valid: false };
      }
      return { valid: true, value: rawValue };
    }
    case "select": {
      if (typeof rawValue !== "string" || rawValue.length === 0 || rawValue.length > 200) {
        return { valid: false };
      }
      return { valid: true, value: rawValue };
    }
    case "many_to_one": {
      if (typeof rawValue !== "string" || !UUID_PATTERN.test(rawValue)) {
        return { valid: false };
      }
      return { valid: true, value: rawValue };
    }
    case "image":
    case "file":
    case "one_to_many":
    case "many_to_many":
      return { valid: false };
  }
}

export function isSortableColumn(model: Pick<CatalogModel, "fields">, fieldName: string): boolean {
  if (isUiSystemColumn(fieldName)) {
    return true;
  }
  const field = model.fields.find((f) => f.apiName === fieldName);
  if (!field) {
    return false;
  }
  // Relation columns are not sortable (sorting by raw UUID is meaningless, Section 2.7)
  return field.type !== "many_to_one";
}

export function parseSortParam(
  rawSort: string | null,
  model: Pick<CatalogModel, "fields">,
): { sort: SortEntry[]; valid: boolean } {
  if (rawSort === null || rawSort === "") {
    return { sort: [], valid: true };
  }

  const tokens = rawSort.split(",");
  if (tokens.length > MAX_SORT_KEYS) {
    return { sort: [], valid: false };
  }

  const entries: SortEntry[] = [];
  const seen = new Set<string>();

  for (const token of tokens) {
    if (!token) {
      return { sort: [], valid: false };
    }
    const direction = token.startsWith("-") ? "desc" : "asc";
    const fieldName = token.startsWith("-") ? token.slice(1) : token;
    if (!fieldName || seen.has(fieldName) || !isSortableColumn(model, fieldName)) {
      return { sort: [], valid: false };
    }
    seen.add(fieldName);
    entries.push({ field: fieldName, direction });
  }

  return { sort: entries, valid: true };
}

export function serializeSortEntries(sort: readonly SortEntry[]): string {
  return sort.map((s) => (s.direction === "desc" ? `-${s.field}` : s.field)).join(",");
}

/**
 * Cycles sort state for a single column click or Shift+click (secondary sort up to 3 keys).
 * Cycle order: asc -> desc -> none.
 */
export function toggleSortColumn(
  currentSort: readonly SortEntry[],
  fieldName: string,
  shiftKey: boolean,
): { nextSort: SortEntry[]; exceededMaxKeys: boolean } {
  const existingIdx = currentSort.findIndex((s) => s.field === fieldName);

  if (!shiftKey) {
    if (existingIdx === -1) {
      return { nextSort: [{ field: fieldName, direction: "asc" }], exceededMaxKeys: false };
    }
    const current = currentSort[existingIdx];
    // If multiple keys were active and user normal-clicks one, or cycles the primary key:
    if (current?.direction === "asc") {
      return { nextSort: [{ field: fieldName, direction: "desc" }], exceededMaxKeys: false };
    }
    return { nextSort: [], exceededMaxKeys: false };
  }

  // Shift-click: modify or append in multi-sort list
  if (existingIdx !== -1) {
    const existing = currentSort[existingIdx];
    const copy = currentSort.slice();
    if (existing?.direction === "asc") {
      copy[existingIdx] = { field: fieldName, direction: "desc" };
      return { nextSort: copy, exceededMaxKeys: false };
    }
    copy.splice(existingIdx, 1);
    return { nextSort: copy, exceededMaxKeys: false };
  }

  if (currentSort.length >= MAX_SORT_KEYS) {
    return { nextSort: currentSort.slice(), exceededMaxKeys: true };
  }

  return {
    nextSort: [...currentSort, { field: fieldName, direction: "asc" }],
    exceededMaxKeys: false,
  };
}

export function getQuickSearchTextFields(model: Pick<CatalogModel, "fields">): CatalogField[] {
  return model.fields
    .filter((f) => f.type === "text")
    .slice()
    .sort((a, b) => {
      if (a.position !== b.position) {
        return a.position - b.position;
      }
      return a.apiName.localeCompare(b.apiName);
    })
    .slice(0, MAX_QUICK_SEARCH_TEXT_FIELDS);
}

/**
 * Decodes and validates URL query parameters against Zod schemas and the live catalog model.
 * Any malformed, oversized, unknown, or disallowed input falls back to safe defaults
 * with `hadInvalidUrlState: true` so no garbage ever reaches the API.
 */
export function decodeListUrlState(
  searchParams: URLSearchParams,
  model: Pick<CatalogModel, "fields"> & { workflow?: CatalogModel["workflow"] },
): DecodedListUrlState {
  let hadInvalidUrlState = false;

  // 1. Page
  let page = 1;
  const rawPage = searchParams.get("page");
  if (rawPage !== null && rawPage !== "") {
    const parsedPage = Number(rawPage);
    if (!Number.isInteger(parsedPage) || parsedPage < 1 || parsedPage > 100_000) {
      hadInvalidUrlState = true;
    } else {
      page = parsedPage;
    }
  }

  // 2. Size
  let size: PageSize = DEFAULT_PAGE_SIZE;
  const rawSize = searchParams.get("size");
  if (rawSize !== null && rawSize !== "") {
    const parsedSize = Number(rawSize);
    if ((ALLOWED_PAGE_SIZES as readonly number[]).includes(parsedSize)) {
      size = parsedSize as PageSize;
    } else {
      hadInvalidUrlState = true;
    }
  }

  // 3. Quick search (q)
  let q = "";
  const rawQ = searchParams.get("q");
  if (rawQ !== null && rawQ !== "") {
    const trimmed = rawQ.trim();
    const hasTextFields = getQuickSearchTextFields(model).length > 0;
    if (trimmed.length > MAX_QUICK_SEARCH_LENGTH || !hasTextFields) {
      hadInvalidUrlState = true;
    } else {
      q = trimmed;
    }
  }

  // 4. Sort
  const rawSort = searchParams.get("sort");
  const parsedSort = parseSortParam(rawSort, model);
  if (!parsedSort.valid) {
    hadInvalidUrlState = true;
  }
  const sort = parsedSort.sort;

  // 5. Filter (f)
  let filter: UiFilterState = DEFAULT_UI_FILTER_STATE;
  const rawF = searchParams.get("f");
  if (rawF !== null && rawF !== "") {
    if (rawF.length > MAX_URL_FILTER_LENGTH) {
      hadInvalidUrlState = true;
    } else {
      try {
        const parsedJson: unknown = JSON.parse(rawF);
        const parsedSchema = RawUiFilterStateSchema.safeParse(parsedJson);
        if (!parsedSchema.success) {
          hadInvalidUrlState = true;
        } else {
          const validConditions: UiFilterCondition[] = [];
          let allConditionsValid = true;

          for (const cond of parsedSchema.data.conditions) {
            const target = getAllowedUiOperatorsForTarget(model, cond.field);
            if (!target || !target.allowedOps.includes(cond.op)) {
              allConditionsValid = false;
              break;
            }
            const valCheck = validateAndNormalizeConditionValue(
              target.fieldType,
              cond.op,
              cond.value,
            );
            if (!valCheck.valid) {
              allConditionsValid = false;
              break;
            }
            validConditions.push(
              valCheck.value !== undefined
                ? { field: cond.field, op: cond.op, value: valCheck.value }
                : { field: cond.field, op: cond.op },
            );
          }

          if (!allConditionsValid) {
            hadInvalidUrlState = true;
          } else {
            filter = {
              match: parsedSchema.data.match,
              conditions: validConditions,
            };
          }
        }
      } catch {
        hadInvalidUrlState = true;
      }
    }
  }

  // 5b. Extra domain FilterNode AST (from Smart Button drill-downs)
  let domain: FilterNode | null = null;
  const rawDomain = searchParams.get("domain");
  if (rawDomain !== null && rawDomain !== "") {
    if (rawDomain.length > MAX_URL_FILTER_LENGTH) {
      hadInvalidUrlState = true;
    } else {
      try {
        const parsedJson: unknown = JSON.parse(rawDomain);
        const parsedDomain = FilterNodeSchema.safeParse(parsedJson);
        if (!parsedDomain.success) {
          hadInvalidUrlState = true;
        } else {
          domain = parsedDomain.data;
        }
      } catch {
        hadInvalidUrlState = true;
      }
    }
  }

  // 5c. Prefill target for "+ New" links (format: <field>:<recordId>)
  let prefill: ListPrefill | null = null;
  const rawPrefill = searchParams.get("prefill");
  if (rawPrefill !== null && rawPrefill !== "") {
    const colonIdx = rawPrefill.indexOf(":");
    if (colonIdx > 0) {
      const prefillField = rawPrefill.slice(0, colonIdx);
      const prefillValue = rawPrefill.slice(colonIdx + 1);
      const targetField = model.fields.find((f) => f.apiName === prefillField);
      if (targetField && targetField.type === "many_to_one" && UUID_PATTERN.test(prefillValue)) {
        prefill = { field: prefillField, value: prefillValue };
      } else {
        hadInvalidUrlState = true;
      }
    } else {
      hadInvalidUrlState = true;
    }
  }

  let archived: ArchivedFilter = "active";
  const rawArchived = searchParams.get("archived");
  if (rawArchived !== null && rawArchived !== "") {
    if ((ARCHIVED_FILTER_VALUES as readonly string[]).includes(rawArchived)) {
      archived = rawArchived as ArchivedFilter;
    } else {
      hadInvalidUrlState = true;
    }
  }

  // 7. View mode (view, groupBy, dateField, month)
  const kanbanFields = getEligibleKanbanFields(model);
  const calendarFields = getEligibleCalendarFields(model);

  let view: RecordViewMode = "table";
  const rawView = searchParams.get("view");
  if (rawView !== null && rawView !== "") {
    if (rawView === "table") {
      view = "table";
    } else if (rawView === "kanban") {
      if (kanbanFields.length > 0) {
        view = "kanban";
      } else {
        hadInvalidUrlState = true;
      }
    } else if (rawView === "pivot") {
      view = "pivot";
    } else if (rawView === "calendar") {
      if (calendarFields.length > 0) {
        view = "calendar";
      } else {
        hadInvalidUrlState = true;
      }
    } else {
      hadInvalidUrlState = true;
    }
  }

  let groupBy: string | null = null;
  const rawGroupBy = searchParams.get("groupBy");
  if (rawGroupBy !== null && rawGroupBy !== "") {
    if (view === "kanban" && kanbanFields.some((f) => f.apiName === rawGroupBy)) {
      groupBy = rawGroupBy;
    } else {
      hadInvalidUrlState = true;
    }
  }

  let dateField: string | null = null;
  const rawDateField = searchParams.get("dateField");
  if (rawDateField !== null && rawDateField !== "") {
    if (view === "calendar" && calendarFields.some((f) => f.apiName === rawDateField)) {
      dateField = rawDateField;
    } else {
      hadInvalidUrlState = true;
    }
  }

  let month: string | null = null;
  const rawMonth = searchParams.get("month");
  if (rawMonth !== null && rawMonth !== "") {
    if (view === "calendar" && parseCalendarMonth(rawMonth) !== null) {
      month = rawMonth;
    } else {
      hadInvalidUrlState = true;
    }
  }

  return {
    q,
    filter,
    ...(domain ? { domain } : {}),
    ...(prefill ? { prefill } : {}),
    sort,
    page,
    size,
    ...(archived !== "active" ? { archived } : {}),
    ...(view !== "table" ? { view } : {}),
    ...(groupBy ? { groupBy } : {}),
    ...(dateField ? { dateField } : {}),
    ...(month ? { month } : {}),
    hadInvalidUrlState,
  };
}

/**
 * Encodes list state into minimal URLSearchParams (omitting defaults).
 */
export function encodeListUrlState(state: ListUrlState): URLSearchParams {
  const params = new URLSearchParams();
  if (state.q.trim().length > 0) {
    params.set("q", state.q.trim());
  }
  if (state.filter.conditions.length > 0) {
    params.set("f", JSON.stringify(state.filter));
  }
  if (state.domain) {
    params.set("domain", JSON.stringify(state.domain));
  }
  if (state.prefill) {
    params.set("prefill", `${state.prefill.field}:${state.prefill.value}`);
  }
  if (state.sort.length > 0) {
    params.set("sort", serializeSortEntries(state.sort));
  }
  if (state.page > 1) {
    params.set("page", String(state.page));
  }
  if (state.size !== DEFAULT_PAGE_SIZE) {
    params.set("size", String(state.size));
  }
  if (state.archived && state.archived !== "active") {
    params.set("archived", state.archived);
  }
  if (state.view && state.view !== "table") {
    params.set("view", state.view);
    if (state.view === "kanban" && state.groupBy) {
      params.set("groupBy", state.groupBy);
    }
    if (state.view === "calendar") {
      if (state.dateField) {
        params.set("dateField", state.dateField);
      }
      if (state.month) {
        params.set("month", state.month);
      }
    }
  }
  return params;
}

/**
 * Converts a single UI filter condition into a server FilterLeaf.
 */
export function uiConditionToApiLeaf(cond: UiFilterCondition): FilterLeaf {
  if (cond.op === "is_empty") {
    return { field: cond.field, op: "isnull", value: true };
  }
  if (cond.op === "is_not_empty") {
    return { field: cond.field, op: "isnull", value: false };
  }
  return {
    field: cond.field,
    op: uiOperatorToApiOperator(cond.op),
    value: cond.value,
  };
}

/**
 * Converts the UI filter state into the server FilterNode AST (`and` / `or` of leaf conditions).
 */
export function buildUiFilterAst(filter: UiFilterState): FilterNode | null {
  if (filter.conditions.length === 0) {
    return null;
  }
  const leaves = filter.conditions.map(uiConditionToApiLeaf);
  if (filter.match === "any") {
    return { or: leaves };
  }
  return { and: leaves };
}

/**
 * Builds an `or` of `contains` over at most the first 5 text fields by position.
 */
export function buildQuickSearchAst(
  q: string,
  model: Pick<CatalogModel, "fields">,
): FilterNode | null {
  const trimmed = q.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const textFields = getQuickSearchTextFields(model);
  if (textFields.length === 0) {
    return null;
  }
  return {
    or: textFields.map((f) => ({
      field: f.apiName,
      op: "contains" as const,
      value: trimmed,
    })),
  };
}

/**
 * Combines the UI filter AST, quick-search AST, and optional drill-down domain AST
 * with `and` when multiple are present.
 */
export function buildCombinedFilterAst(
  filter: UiFilterState,
  q: string,
  model: Pick<CatalogModel, "fields">,
  extraDomain?: FilterNode | null,
): FilterNode | null {
  const parts: FilterNode[] = [];
  const uiAst = buildUiFilterAst(filter);
  const quickAst = buildQuickSearchAst(q, model);
  if (uiAst) parts.push(uiAst);
  if (quickAst) parts.push(quickAst);
  if (extraDomain) parts.push(extraDomain);
  if (parts.length === 0) return null;
  if (parts.length === 1) return parts[0] ?? null;
  return { and: parts };
}
