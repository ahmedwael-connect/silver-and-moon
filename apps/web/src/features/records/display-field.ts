import type { CatalogField, CatalogModel } from "@erp/shared";
import { shortenId } from "./format";

/**
 * Deterministic display-field heuristic (M4.2 Section 2.3):
 * 1. A `text` field with `apiName === "name"`
 * 2. Else the first required `text` field by position (tie-broken by `apiName`)
 * 3. Else the first `text` field by position (tie-broken by `apiName`)
 * 4. Else `null` (caller falls back to a shortened `id`)
 */
export function getDisplayField(model: Pick<CatalogModel, "fields">): CatalogField | null {
  const textFields = model.fields
    .filter((f) => f.type === "text")
    .slice()
    .sort((a, b) => {
      if (a.position !== b.position) {
        return a.position - b.position;
      }
      return a.apiName.localeCompare(b.apiName);
    });

  if (textFields.length === 0) {
    return null;
  }

  const exactName = textFields.find((f) => f.apiName === "name");
  if (exactName) {
    return exactName;
  }

  const firstRequired = textFields.find((f) => f.required);
  if (firstRequired) {
    return firstRequired;
  }

  return textFields[0] ?? null;
}

/**
 * Resolves a human-readable display label for a record (e.g. an expanded relation target
 * or a selected row), falling back to a shortened ID when no display field or value exists.
 */
export function getRecordDisplayLabel(
  record: Record<string, unknown>,
  targetModel?: Pick<CatalogModel, "fields"> | null,
): string {
  if (targetModel) {
    const displayField = getDisplayField(targetModel);
    if (displayField) {
      const val = record[displayField.apiName];
      if (typeof val === "string" && val.trim().length > 0) {
        return val;
      }
    }
  } else {
    // If targetModel metadata isn't provided, check "name" first, then any string field
    if (typeof record.name === "string" && record.name.trim().length > 0) {
      return record.name;
    }
    for (const [key, val] of Object.entries(record)) {
      if (
        key !== "id" &&
        key !== "companyId" &&
        key !== "createdAt" &&
        key !== "updatedAt" &&
        key !== "createdBy" &&
        key !== "updatedBy" &&
        typeof val === "string" &&
        val.trim().length > 0
      ) {
        return val;
      }
    }
  }

  const id = typeof record.id === "string" ? record.id : "";
  return id ? shortenId(id) : "";
}
