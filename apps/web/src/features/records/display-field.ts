import {
  type CatalogField,
  type CatalogModel,
  extractSelectOptions,
  formatDisplayTemplate,
} from "@erp/shared";
import { shortenId } from "./format";

export type DisplayFieldCandidate = Pick<
  CatalogField,
  "apiName" | "label" | "type" | "required" | "position"
>;

/**
 * Deterministic display-field heuristic (M4.2 Section 2.3):
 * 1. A `text` field with `apiName === "name"`
 * 2. Else the first required `text` field by position (tie-broken by `apiName`)
 * 3. Else the first `text` field by position (tie-broken by `apiName`)
 * 4. Else `null` (caller falls back to a shortened `id`)
 */
export function getAutomaticDisplayField<T extends DisplayFieldCandidate>(model: {
  fields: readonly T[];
}): T | null {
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
 * Resolves the display field for a model: explicit `model.displayField` first
 * (when it matches an active `text` field in the catalog), otherwise the automatic heuristic.
 */
export function getDisplayField(
  model: Pick<CatalogModel, "fields"> & { displayField?: string | null },
): CatalogField | null {
  if (typeof model.displayField === "string" && model.displayField.length > 0) {
    const explicit = model.fields.find(
      (f) => f.apiName === model.displayField && f.type === "text",
    );
    if (explicit) {
      return explicit;
    }
  }
  return getAutomaticDisplayField(model);
}

/**
 * Resolves a human-readable display label for a record (e.g. an expanded relation target
 * or a selected row), falling back to a shortened ID when no display field or value exists.
 */
export function getRecordDisplayLabel(
  record: Record<string, unknown>,
  targetModel?:
    | (Pick<CatalogModel, "fields"> & {
        displayField?: string | null;
        displayTemplate?: string | null;
      })
    | null,
  expandedRelations?: Record<string, string | null | undefined>,
): string {
  if (targetModel) {
    if (
      typeof targetModel.displayTemplate === "string" &&
      targetModel.displayTemplate.trim().length > 0
    ) {
      const formatted = formatDisplayTemplate(
        targetModel.displayTemplate,
        record,
        targetModel.fields,
        expandedRelations,
      );
      if (formatted) {
        let humanized = formatted;
        for (const field of targetModel.fields) {
          if (field.type !== "select") {
            continue;
          }
          const rawVal = record[field.apiName];
          if (typeof rawVal !== "string" || rawVal.length === 0) {
            continue;
          }
          const matchedOption = extractSelectOptions(field.config).find(
            (opt) => opt.value === rawVal,
          );
          if (matchedOption && matchedOption.label !== rawVal) {
            humanized = humanized.replace(
              new RegExp(`\\b${rawVal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "g"),
              matchedOption.label,
            );
          }
        }
        return humanized;
      }
    }
    const displayField = getDisplayField(targetModel);
    if (displayField) {
      const val = record[displayField.apiName];
      if (typeof val === "string" && val.trim().length > 0) {
        return val;
      }
    }
    const hasExplicitDisplayField =
      typeof targetModel.displayField === "string" &&
      targetModel.displayField.length > 0 &&
      targetModel.fields.some((f) => f.apiName === targetModel.displayField && f.type === "text");
    const hasDisplayTemplate =
      typeof targetModel.displayTemplate === "string" &&
      targetModel.displayTemplate.trim().length > 0;
    if (
      (!hasExplicitDisplayField || hasDisplayTemplate) &&
      typeof record.name === "string" &&
      record.name.trim().length > 0
    ) {
      return record.name;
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
