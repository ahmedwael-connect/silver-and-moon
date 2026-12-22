import {
  extractDisplayTemplatePlaceholders,
  type FieldDto,
  MAX_DEFAULT_COLUMNS,
  MAX_DISPLAY_TEMPLATE_LENGTH,
  type ModelWithFieldsDto,
  type UpdateModelSettingsInput,
} from "@erp/shared";
import type { TFunction } from "i18next";
import { getAutomaticDisplayField } from "@/features/records/display-field";
import { ApiError, getErrorMessage } from "@/lib/errors";

export interface ModelSettingsFormState {
  displayFieldId: string | null;
  displayTemplate?: string | null;
  defaultColumnIds: string[] | null;
  softDelete?: boolean;
}

export interface ModelSettingsValidationResult {
  valid: boolean;
  displayFieldError?: string;
  displayTemplateError?: string;
  defaultColumnsError?: string;
}

export interface MappedModelSettingsError {
  isStale: boolean;
  bannerError?: string;
  displayFieldError?: string;
  displayTemplateError?: string;
  defaultColumnsError?: string;
}

export function getOrderedActiveFields(fields: readonly FieldDto[]): FieldDto[] {
  return fields
    .filter((f) => f.status === "active")
    .slice()
    .sort((a, b) => {
      if (a.position !== b.position) {
        return a.position - b.position;
      }
      return a.apiName.localeCompare(b.apiName);
    });
}

/**
 * Only active `text` fields can represent a model in relation labels and pickers.
 */
export function getEligibleDisplayFields(fields: readonly FieldDto[]): FieldDto[] {
  return getOrderedActiveFields(fields).filter((f) => f.type === "text");
}

/**
 * Mirrors runtime automatic display field selection for the Builder preview option.
 */
export function getAutomaticDisplayFieldPreview(fields: readonly FieldDto[]): FieldDto | null {
  return getAutomaticDisplayField({ fields: getOrderedActiveFields(fields) });
}

export function modelSettingsToFormState(
  model: Pick<ModelWithFieldsDto, "fields" | "settings">,
): ModelSettingsFormState {
  const activeById = new Map(
    model.fields.filter((f) => f.status === "active").map((f) => [f.id, f]),
  );

  const rawDisplayId = model.settings?.displayFieldId ?? null;
  const displayField = rawDisplayId ? activeById.get(rawDisplayId) : undefined;
  const displayFieldId = displayField && displayField.type === "text" ? displayField.id : null;

  const rawCols = model.settings?.defaultColumnIds;
  let defaultColumnIds: string[] | null = null;
  if (Array.isArray(rawCols) && rawCols.length > 0) {
    const validCols: string[] = [];
    const seen = new Set<string>();
    for (const id of rawCols) {
      if (activeById.has(id) && !seen.has(id)) {
        seen.add(id);
        validCols.push(id);
      }
    }
    if (validCols.length > 0) {
      defaultColumnIds = validCols.slice(0, MAX_DEFAULT_COLUMNS);
    }
  }

  return {
    displayFieldId,
    defaultColumnIds,
    ...(model.settings?.displayTemplate !== undefined
      ? { displayTemplate: model.settings.displayTemplate }
      : {}),
    ...(model.settings?.softDelete !== undefined ? { softDelete: model.settings.softDelete } : {}),
  };
}

export function isModelSettingsDirty(
  initial: ModelSettingsFormState,
  current: ModelSettingsFormState,
): boolean {
  if (Boolean(initial.softDelete) !== Boolean(current.softDelete)) {
    return true;
  }
  if (initial.displayFieldId !== current.displayFieldId) {
    return true;
  }
  if ((initial.displayTemplate ?? "") !== (current.displayTemplate ?? "")) {
    return true;
  }
  if (initial.defaultColumnIds === null && current.defaultColumnIds === null) {
    return false;
  }
  if (initial.defaultColumnIds === null || current.defaultColumnIds === null) {
    return true;
  }
  if (initial.defaultColumnIds.length !== current.defaultColumnIds.length) {
    return true;
  }
  for (let i = 0; i < initial.defaultColumnIds.length; i += 1) {
    if (initial.defaultColumnIds[i] !== current.defaultColumnIds[i]) {
      return true;
    }
  }
  return false;
}

/**
 * Toggles a field inside default columns.
 * Starting from automatic (`null`), checking a field begins an explicit list with `[fieldId]`.
 * Checking beyond `MAX_DEFAULT_COLUMNS` refuses the addition cleanly via `limitExceeded: true`.
 */
export function toggleDefaultColumn(
  current: string[] | null,
  fieldId: string,
): { next: string[] | null; limitExceeded: boolean } {
  if (current === null) {
    return { next: [fieldId], limitExceeded: false };
  }
  if (current.includes(fieldId)) {
    return {
      next: current.filter((id) => id !== fieldId),
      limitExceeded: false,
    };
  }
  if (current.length >= MAX_DEFAULT_COLUMNS) {
    return { next: current, limitExceeded: true };
  }
  return {
    next: [...current, fieldId],
    limitExceeded: false,
  };
}

export function moveDefaultColumn(
  current: string[],
  fieldId: string,
  direction: "up" | "down",
): string[] {
  const index = current.indexOf(fieldId);
  if (index === -1) {
    return current;
  }
  const targetIndex = direction === "up" ? index - 1 : index + 1;
  if (targetIndex < 0 || targetIndex >= current.length) {
    return current;
  }
  const next = current.slice();
  const currentId = next[index];
  const neighborId = next[targetIndex];
  if (currentId === undefined || neighborId === undefined) {
    return current;
  }
  next[index] = neighborId;
  next[targetIndex] = currentId;
  return next;
}

export function validateModelSettingsForm(
  form: ModelSettingsFormState,
  fields: readonly FieldDto[],
  t: TFunction,
): ModelSettingsValidationResult {
  const activeById = new Map(fields.filter((f) => f.status === "active").map((f) => [f.id, f]));
  let displayFieldError: string | undefined;
  let displayTemplateError: string | undefined;
  let defaultColumnsError: string | undefined;

  if (
    form.displayTemplate !== undefined &&
    form.displayTemplate !== null &&
    form.displayTemplate.trim().length > 0
  ) {
    const trimmed = form.displayTemplate.trim();
    if (trimmed.length > MAX_DISPLAY_TEMPLATE_LENGTH) {
      displayTemplateError = t("builder.settings.errors.displayTemplateTooLong", {
        max: MAX_DISPLAY_TEMPLATE_LENGTH,
      });
    } else {
      const activeByApiName = new Set(
        fields.filter((f) => f.status === "active").map((f) => f.apiName),
      );
      const unknown = extractDisplayTemplatePlaceholders(trimmed).filter(
        (tok) => !activeByApiName.has(tok),
      );
      if (unknown.length > 0) {
        displayTemplateError = t("builder.settings.errors.unknownTemplateFields", {
          fields: unknown.join(", "),
        });
      }
    }
  }

  if (form.displayFieldId !== null) {
    const df = activeById.get(form.displayFieldId);
    if (!df || df.type !== "text") {
      displayFieldError = t("builder.settings.errors.invalidDisplayField");
    }
  }

  if (form.defaultColumnIds !== null) {
    if (form.defaultColumnIds.length === 0) {
      defaultColumnsError = t("builder.settings.errors.emptyColumns");
    } else if (form.defaultColumnIds.length > MAX_DEFAULT_COLUMNS) {
      defaultColumnsError = t("builder.settings.errors.tooManyColumns", {
        max: MAX_DEFAULT_COLUMNS,
      });
    } else {
      const seen = new Set<string>();
      for (const colId of form.defaultColumnIds) {
        if (!activeById.has(colId) || seen.has(colId)) {
          defaultColumnsError = t("builder.settings.errors.invalidColumn");
          break;
        }
        seen.add(colId);
      }
    }
  }

  return {
    valid: !displayFieldError && !displayTemplateError && !defaultColumnsError,
    ...(displayFieldError ? { displayFieldError } : {}),
    ...(displayTemplateError ? { displayTemplateError } : {}),
    ...(defaultColumnsError ? { defaultColumnsError } : {}),
  };
}

export function formStateToSettingsPayload(
  baseRevision: number,
  form: ModelSettingsFormState,
): UpdateModelSettingsInput {
  return {
    baseRevision,
    displayFieldId: form.displayFieldId,
    ...(form.displayTemplate !== undefined
      ? {
          displayTemplate:
            form.displayTemplate && form.displayTemplate.trim().length > 0
              ? form.displayTemplate.trim()
              : null,
        }
      : {}),
    defaultColumnIds: form.defaultColumnIds ? [...form.defaultColumnIds] : null,
    ...(form.softDelete !== undefined ? { softDelete: form.softDelete } : {}),
  };
}

export function mapFieldIdsToApiNames(
  ids: readonly string[],
  fields: readonly FieldDto[],
): string[] {
  const byId = new Map(fields.map((f) => [f.id, f.apiName]));
  const result: string[] = [];
  for (const id of ids) {
    const apiName = byId.get(id);
    if (apiName) {
      result.push(apiName);
    }
  }
  return result;
}

export function mapApiNamesToFieldIds(
  apiNames: readonly string[],
  fields: readonly FieldDto[],
): string[] {
  const byApiName = new Map(fields.map((f) => [f.apiName, f.id]));
  const result: string[] = [];
  for (const name of apiNames) {
    const id = byApiName.get(name);
    if (id) {
      result.push(id);
    }
  }
  return result;
}

export function mapModelSettingsError(error: unknown, t: TFunction): MappedModelSettingsError {
  if (error instanceof ApiError) {
    if (error.code === "PLAN_STALE") {
      return {
        isStale: true,
        bannerError: getErrorMessage(t, error),
      };
    }

    if (error.code === "SETTINGS_INVALID") {
      let displayFieldError: string | undefined;
      let displayTemplateError: string | undefined;
      let defaultColumnsError: string | undefined;
      const otherDetails: string[] = [];

      for (const detail of error.details ?? []) {
        if (detail.field === "displayFieldId") {
          displayFieldError ??= detail.message;
        } else if (detail.field === "displayTemplate") {
          displayTemplateError ??= detail.message;
        } else if (detail.field === "defaultColumnIds") {
          defaultColumnsError ??= detail.message;
        } else if (detail.message) {
          otherDetails.push(detail.message);
        }
      }

      if (displayFieldError || displayTemplateError || defaultColumnsError) {
        return {
          isStale: false,
          ...(displayFieldError ? { displayFieldError } : {}),
          ...(displayTemplateError ? { displayTemplateError } : {}),
          ...(defaultColumnsError ? { defaultColumnsError } : {}),
          ...(otherDetails.length > 0 ? { bannerError: otherDetails.join("; ") } : {}),
        };
      }

      return {
        isStale: false,
        bannerError: otherDetails[0] ?? (error.message || getErrorMessage(t, error)),
      };
    }
  }

  return {
    isStale: false,
    bannerError: getErrorMessage(t, error),
  };
}
