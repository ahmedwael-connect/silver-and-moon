import {
  type CatalogField,
  type CatalogModel,
  type DataRecord,
  type DynamicFieldOverride,
  extractSelectOptions,
  validateCalendarDate,
  validateDecimalString,
  validateSafeInteger,
  validateSelectOption,
  validateUuid,
} from "@erp/shared";
import type { TFunction } from "i18next";
import { z } from "zod";
import { localInputToUtcIso, utcIsoToLocalInput } from "./datetime";

export type FormValues = Record<string, string>;

function getOrderedFields(model: Pick<CatalogModel, "fields">): CatalogField[] {
  return model.fields
    .slice()
    .sort((a, b) =>
      a.position !== b.position ? a.position - b.position : a.apiName.localeCompare(b.apiName),
    );
}

/**
 * Converts a loaded API record (or `null` for create mode) into plain string form values.
 */
export function recordToFormValues(
  model: Pick<CatalogModel, "fields">,
  record: DataRecord | null,
): FormValues {
  const values: FormValues = {};
  for (const field of getOrderedFields(model)) {
    if (!record) {
      const def = field.defaultValue;
      if (def !== undefined && def !== null) {
        if (field.type === "boolean") {
          values[field.apiName] = def ? "true" : "false";
        } else if (field.type === "datetime") {
          values[field.apiName] = utcIsoToLocalInput(String(def));
        } else {
          values[field.apiName] = String(def);
        }
      } else {
        values[field.apiName] = field.type === "boolean" && field.required ? "false" : "";
      }
      continue;
    }

    const raw = record[field.apiName];
    if (raw === null || raw === undefined) {
      values[field.apiName] = field.type === "boolean" && field.required ? "false" : "";
      continue;
    }

    switch (field.type) {
      case "text":
      case "decimal":
      case "date":
      case "select":
        values[field.apiName] = String(raw);
        break;
      case "number":
        values[field.apiName] = String(raw);
        break;
      case "boolean":
        values[field.apiName] = raw ? "true" : "false";
        break;
      case "datetime":
        values[field.apiName] = utcIsoToLocalInput(String(raw));
        break;
      case "many_to_one":
        if (typeof raw === "object" && raw !== null && "id" in raw) {
          values[field.apiName] = String((raw as { id: unknown }).id);
        } else {
          values[field.apiName] = String(raw);
        }
        break;
      case "one_to_many":
        values[field.apiName] = Array.isArray(raw) ? JSON.stringify({ initialRows: raw }) : "";
        break;
      case "many_to_many":
        values[field.apiName] = Array.isArray(raw) ? JSON.stringify(raw) : "";
        break;
    }
  }
  return values;
}

export interface BuildFormSchemaOptions {
  initialValues?: FormValues;
  mode?: "create" | "edit";
  t?: TFunction;
  dynamicOverrides?: Record<string, DynamicFieldOverride>;
  uiRuleState?: {
    hiddenFields: ReadonlySet<string>;
    requiredFields?: ReadonlySet<string>;
  };
}

function msg(
  t: TFunction | undefined,
  key: string,
  fallback: string,
  params?: Record<string, unknown>,
): string {
  if (!t) {
    return fallback;
  }
  return params ? t(key, params) : t(key);
}

/**
 * Builds a Zod schema from the runtime catalog model calling `@erp/shared` validators.
 * - Required `text` blocks blank (whitespace-only) input in the UI without trimming stored text.
 * - Removed `select` options stay valid while unchanged from `initialValues`, and are rejected if edited.
 */
export function buildFormSchema(
  model: Pick<CatalogModel, "fields">,
  options?: BuildFormSchemaOptions,
): z.ZodObject<Record<string, z.ZodType<string>>> {
  const t = options?.t;
  const initialValues = options?.initialValues ?? {};
  const shape: Record<string, z.ZodType<string>> = {};

  for (const field of model.fields) {
    const override = options?.dynamicOverrides?.[field.apiName];
    const isHidden = Boolean(
      options?.uiRuleState?.hiddenFields.has(field.apiName) || override?.hidden === true,
    );
    const isRequired =
      override?.required === true ||
      (override?.required !== false &&
        (field.required || Boolean(options?.uiRuleState?.requiredFields?.has(field.apiName))));

    shape[field.apiName] = z.string().superRefine((val, ctx) => {
      if (isHidden) {
        return;
      }

      const isEmpty = field.type === "text" ? val.trim().length === 0 : val.length === 0;

      if (isEmpty) {
        const allowAutoSeqBlank = Boolean(field.autoSequence) && options?.mode === "create";
        if (isRequired && !allowAutoSeqBlank) {
          ctx.addIssue({
            code: "custom",
            message: msg(t, "form.validation.required", "This field is required."),
          });
        }
        return;
      }

      switch (field.type) {
        case "text":
          return;

        case "number": {
          const check = validateSafeInteger(val, { allowString: true });
          if (!check.ok) {
            ctx.addIssue({
              code: "custom",
              message:
                check.code === "OUT_OF_RANGE"
                  ? msg(
                      t,
                      "form.validation.safeInteger",
                      "Number is outside the supported safe integer range.",
                    )
                  : msg(t, "form.validation.integer", "Enter a valid whole number."),
            });
          }
          return;
        }

        case "decimal": {
          const precision =
            typeof field.config.precision === "number" ? field.config.precision : 18;
          const scale = typeof field.config.scale === "number" ? field.config.scale : 4;
          const check = validateDecimalString(val, { precision, scale, allowNumber: false });
          if (!check.ok) {
            if (check.code === "SCALE_EXCEEDED") {
              ctx.addIssue({
                code: "custom",
                message: msg(
                  t,
                  "form.validation.decimalScale",
                  `Exceeds maximum of ${scale} decimal places.`,
                  { scale },
                ),
              });
            } else if (check.code === "PRECISION_EXCEEDED") {
              const maxInt = precision - scale;
              ctx.addIssue({
                code: "custom",
                message: msg(
                  t,
                  "form.validation.decimalPrecision",
                  `Exceeds maximum of ${maxInt} integer digits.`,
                  { maxInt },
                ),
              });
            } else {
              ctx.addIssue({
                code: "custom",
                message: msg(t, "form.validation.decimal", "Enter a valid decimal number."),
              });
            }
          }
          return;
        }

        case "boolean": {
          if (val !== "true" && val !== "false") {
            ctx.addIssue({
              code: "custom",
              message: msg(t, "form.validation.required", "This field is required."),
            });
          }
          return;
        }

        case "date": {
          const check = validateCalendarDate(val);
          if (!check.ok) {
            ctx.addIssue({
              code: "custom",
              message: msg(t, "form.validation.date", "Enter a valid calendar date (YYYY-MM-DD)."),
            });
          }
          return;
        }

        case "datetime": {
          const check = localInputToUtcIso(val);
          if (!check.ok) {
            ctx.addIssue({
              code: "custom",
              message:
                check.code === "NONEXISTENT_LOCAL_TIME"
                  ? msg(
                      t,
                      "form.validation.nonexistentLocalTime",
                      "This time does not exist in your timezone.",
                    )
                  : msg(t, "form.validation.datetime", "Enter a valid date and time."),
            });
          }
          return;
        }

        case "select": {
          const initialVal = initialValues[field.apiName];
          if (initialVal !== undefined && val === initialVal && val !== "") {
            // Stored historical option stays valid while unchanged
            return;
          }
          const optionList = Array.isArray(override?.options)
            ? override.options
            : extractSelectOptions(field.config);
          const allowed = new Set(optionList.map((o) => o.value));
          const check = validateSelectOption(val, allowed);
          if (!check.ok) {
            ctx.addIssue({
              code: "custom",
              message: msg(t, "form.validation.selectOption", "Select a valid option."),
            });
          }
          return;
        }

        case "many_to_one": {
          const check = validateUuid(val);
          if (!check.ok) {
            ctx.addIssue({
              code: "custom",
              message: msg(t, "form.validation.uuid", "Select a valid related record."),
            });
          }
          return;
        }

        case "one_to_many":
        case "many_to_many":
          return;
      }
    });
  }

  return z.object(shape);
}

function formValueToApiValue(field: CatalogField, rawVal: string): unknown {
  if (rawVal === "") {
    return null;
  }
  switch (field.type) {
    case "text":
      return rawVal;
    case "number": {
      const check = validateSafeInteger(rawVal, { allowString: true });
      return check.ok ? check.value : rawVal;
    }
    case "decimal":
    case "date":
    case "select":
    case "many_to_one":
      return rawVal;
    case "boolean":
      return rawVal === "true";
    case "datetime": {
      const check = localInputToUtcIso(rawVal);
      return check.ok ? check.value : rawVal;
    }
    case "one_to_many": {
      try {
        const parsed = JSON.parse(rawVal) as { diff?: Record<string, unknown> };
        return parsed.diff ?? {};
      } catch {
        return {};
      }
    }
    case "many_to_many": {
      try {
        const parsed = JSON.parse(rawVal) as unknown;
        if (!Array.isArray(parsed)) return [];
        return parsed
          .map((item) =>
            typeof item === "string"
              ? item
              : typeof item === "object" && item !== null && "id" in item
                ? String((item as { id: unknown }).id)
                : "",
          )
          .filter((id) => id.length > 0);
      } catch {
        return [];
      }
    }
  }
}

/**
 * Builds a CREATE payload containing only non-empty fields (omitting empty optionals).
 */
export function formValuesToCreatePayload(
  model: Pick<CatalogModel, "fields">,
  values: FormValues,
): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  for (const field of model.fields) {
    if (field.type === "many_to_one" && field.relation && !field.relation.targetReadable) {
      continue;
    }
    const raw = values[field.apiName] ?? "";
    if (raw === "") {
      continue;
    }
    const apiVal = formValueToApiValue(field, raw);
    if (
      field.type === "one_to_many" &&
      (typeof apiVal !== "object" || apiVal === null || Object.keys(apiVal).length === 0)
    ) {
      continue;
    }
    if (field.type === "many_to_many" && Array.isArray(apiVal) && apiVal.length === 0) {
      continue;
    }
    payload[field.apiName] = apiVal;
  }
  return payload;
}

/**
 * Computes dirty fields by comparing against `initialValues` (so reverting a field
 * makes it pristine again) and builds a PATCH payload with only changed fields
 * (clearing an optional field sends `null`).
 */
export function formValuesToPatchPayload(
  model: Pick<CatalogModel, "fields">,
  values: FormValues,
  initialValues: FormValues,
): { payload: Record<string, unknown>; dirtyFields: string[] } {
  const payload: Record<string, unknown> = {};
  const dirtyFields: string[] = [];

  for (const field of model.fields) {
    if (field.type === "many_to_one" && field.relation && !field.relation.targetReadable) {
      // Unreadable relation targets are read-only and never sent unless cleared
      continue;
    }
    const current = values[field.apiName] ?? "";
    const initial = initialValues[field.apiName] ?? "";
    if (current === initial) {
      continue;
    }
    const apiVal = formValueToApiValue(field, current);
    if (
      field.type === "one_to_many" &&
      (typeof apiVal !== "object" || apiVal === null || Object.keys(apiVal).length === 0)
    ) {
      continue;
    }
    dirtyFields.push(field.apiName);
    payload[field.apiName] = apiVal;
  }

  return { payload, dirtyFields };
}
