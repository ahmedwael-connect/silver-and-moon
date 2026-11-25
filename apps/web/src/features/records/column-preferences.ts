import {
  type CatalogField,
  type CatalogModel,
  UI_SYSTEM_COLUMN_NAMES,
  type UiSystemColumnName,
} from "@erp/shared";

export const NARROW_SCREEN_BREAKPOINT_PX = 768;
export const NARROW_DEFAULT_MAX_COLUMNS = 8;

export interface ColumnDescriptor {
  id: string;
  labelKey?: string;
  label: string;
  isSystem: boolean;
  field?: CatalogField;
  systemName?: UiSystemColumnName;
}

export function getColumnStorageKey(
  userId: string,
  appApiName: string,
  modelApiName: string,
): string {
  return `erp:columns:${userId}:${appApiName}.${modelApiName}`;
}

export function getOrderedUserFields(model: Pick<CatalogModel, "fields">): CatalogField[] {
  return model.fields.slice().sort((a, b) => {
    if (a.position !== b.position) {
      return a.position - b.position;
    }
    return a.apiName.localeCompare(b.apiName);
  });
}

export function getAllAvailableColumnIds(model: Pick<CatalogModel, "fields">): Set<string> {
  const set = new Set<string>();
  for (const f of model.fields) {
    set.add(f.apiName);
  }
  for (const sys of UI_SYSTEM_COLUMN_NAMES) {
    set.add(sys);
  }
  return set;
}

export function getDefaultVisibleColumnIds(
  model: Pick<CatalogModel, "fields"> & { defaultColumns?: string[] | null },
  isNarrowScreen = false,
): string[] {
  if (Array.isArray(model.defaultColumns) && model.defaultColumns.length > 0) {
    const activeFieldNames = new Set(model.fields.map((f) => f.apiName));
    const resolved: string[] = [];
    const seen = new Set<string>();
    for (const col of model.defaultColumns) {
      if (activeFieldNames.has(col) && !seen.has(col)) {
        seen.add(col);
        resolved.push(col);
      }
    }
    if (resolved.length > 0) {
      // Explicit model defaults bypass the narrow-screen automatic 8-column cap.
      return resolved;
    }
  }

  const ordered = getOrderedUserFields(model).map((f) => f.apiName);
  if (ordered.length === 0) {
    return ["createdAt"];
  }
  if (isNarrowScreen && ordered.length > NARROW_DEFAULT_MAX_COLUMNS) {
    return ordered.slice(0, NARROW_DEFAULT_MAX_COLUMNS);
  }
  return ordered;
}

export interface LoadColumnPreferenceResult {
  visibleColumnIds: string[];
  droppedMissingColumns: boolean;
}

export function loadVisibleColumnIds(
  userId: string,
  appApiName: string,
  modelApiName: string,
  model: Pick<CatalogModel, "fields"> & { defaultColumns?: string[] | null },
  isNarrowScreen = false,
): LoadColumnPreferenceResult {
  const key = getColumnStorageKey(userId, appApiName, modelApiName);
  const available = getAllAvailableColumnIds(model);
  const defaults = getDefaultVisibleColumnIds(model, isNarrowScreen);

  try {
    const raw = localStorage.getItem(key);
    if (!raw) {
      return { visibleColumnIds: defaults, droppedMissingColumns: false };
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return { visibleColumnIds: defaults, droppedMissingColumns: false };
    }

    const validIds: string[] = [];
    const seen = new Set<string>();
    let droppedMissingColumns = false;

    for (const item of parsed) {
      if (typeof item !== "string") {
        continue;
      }
      if (!available.has(item)) {
        droppedMissingColumns = true;
        continue;
      }
      if (!seen.has(item)) {
        seen.add(item);
        validIds.push(item);
      }
    }

    if (validIds.length === 0) {
      return { visibleColumnIds: defaults, droppedMissingColumns };
    }

    if (droppedMissingColumns) {
      saveVisibleColumnIds(userId, appApiName, modelApiName, validIds);
    }

    return { visibleColumnIds: validIds, droppedMissingColumns };
  } catch {
    return { visibleColumnIds: defaults, droppedMissingColumns: false };
  }
}

export function saveVisibleColumnIds(
  userId: string,
  appApiName: string,
  modelApiName: string,
  columnIds: readonly string[],
): void {
  if (columnIds.length === 0) {
    return;
  }
  const key = getColumnStorageKey(userId, appApiName, modelApiName);
  try {
    localStorage.setItem(key, JSON.stringify(columnIds));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearSavedColumnIds(
  userId: string,
  appApiName: string,
  modelApiName: string,
): void {
  const key = getColumnStorageKey(userId, appApiName, modelApiName);
  try {
    localStorage.removeItem(key);
  } catch {
    // Ignore storage errors
  }
}
