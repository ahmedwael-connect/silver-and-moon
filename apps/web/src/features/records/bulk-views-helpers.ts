import type { CatalogField, CatalogModel, SavedViewConfig, SavedViewDto } from "@erp/shared";
import {
  DEFAULT_LIST_URL_STATE,
  DEFAULT_UI_FILTER_STATE,
  encodeListUrlState,
  type ListUrlState,
} from "./list-state";

const EXPLICIT_LIST_URL_KEYS = [
  "q",
  "f",
  "domain",
  "prefill",
  "sort",
  "page",
  "size",
  "archived",
  "view",
  "groupBy",
  "dateField",
  "month",
] as const;

/**
 * Returns model fields eligible for bulk editing: excludes unique fields,
 * virtual relations (`one_to_many`, `many_to_many`), and workflow-protected state fields.
 */
export function getBulkEditableFields(model: CatalogModel): CatalogField[] {
  const workflowField = model.workflow?.fieldApiName;
  return model.fields.filter((field) => {
    if (field.unique) {
      return false;
    }
    if (field.type === "one_to_many" || field.type === "many_to_many") {
      return false;
    }
    if (workflowField && field.apiName === workflowField) {
      return false;
    }
    return true;
  });
}

/**
 * Resolves the active default saved view with precedence:
 * personal > role (matching user's roles) > company.
 */
export function resolveDefaultSavedView(
  views: readonly SavedViewDto[],
  userRoles: readonly string[],
): SavedViewDto | null {
  const personalDefault = views.find((v) => v.scope === "personal" && v.isDefault);
  if (personalDefault) {
    return personalDefault;
  }

  const roleDefault = views.find(
    (v) =>
      v.scope === "role" &&
      v.isDefault &&
      v.targetRole !== null &&
      userRoles.includes(v.targetRole),
  );
  if (roleDefault) {
    return roleDefault;
  }

  const companyDefault = views.find((v) => v.scope === "company" && v.isDefault);
  return companyDefault ?? null;
}

/**
 * Returns true if the URL search params explicitly specify any list state parameter.
 */
export function hasExplicitListUrlParams(searchParams: URLSearchParams): boolean {
  return EXPLICIT_LIST_URL_KEYS.some((key) => searchParams.has(key));
}

/**
 * Converts a SavedViewConfig into URLSearchParams for the record list route.
 */
export function savedViewConfigToUrlParams(
  config: SavedViewConfig,
  _model?: CatalogModel,
): URLSearchParams {
  void _model;
  const state: ListUrlState = {
    q: config.q ?? DEFAULT_LIST_URL_STATE.q,
    filter: config.filter
      ? {
          match: config.filter.match,
          conditions: config.filter.conditions.map((c) => ({
            field: c.field,
            op: c.op,
            ...(c.value !== undefined ? { value: c.value } : {}),
          })),
        }
      : DEFAULT_UI_FILTER_STATE,
    sort: config.sort ? config.sort.map((s) => ({ field: s.field, direction: s.direction })) : [],
    page: 1,
    size: config.size ?? DEFAULT_LIST_URL_STATE.size,
    archived: config.archived ?? DEFAULT_LIST_URL_STATE.archived,
    ...(config.viewMode !== undefined ? { view: config.viewMode } : {}),
    ...(config.groupBy !== undefined ? { groupBy: config.groupBy } : {}),
    ...(config.dateField !== undefined ? { dateField: config.dateField } : {}),
  };
  return encodeListUrlState(state);
}

/**
 * Captures the current list URL state and visible columns into a SavedViewConfig.
 */
export function listStateToSavedViewConfig(
  state: ListUrlState,
  columns?: readonly string[],
): SavedViewConfig {
  const config: SavedViewConfig = {};
  if (state.q.trim().length > 0) {
    config.q = state.q.trim();
  }
  if (state.filter.conditions.length > 0) {
    config.filter = {
      match: state.filter.match,
      conditions: state.filter.conditions.map((c) => ({
        field: c.field,
        op: c.op,
        ...(c.value !== undefined ? { value: c.value } : {}),
      })),
    };
  }
  if (state.sort.length > 0) {
    config.sort = state.sort.map((s) => ({ field: s.field, direction: s.direction }));
  }
  config.size = state.size;
  if (state.archived && state.archived !== "active") {
    config.archived = state.archived;
  }
  if (state.view && state.view !== "pivot") {
    config.viewMode = state.view;
  }
  if (state.groupBy !== undefined) {
    config.groupBy = state.groupBy;
  }
  if (state.dateField !== undefined) {
    config.dateField = state.dateField;
  }
  if (columns && columns.length > 0) {
    config.columns = [...columns];
  }
  return config;
}
