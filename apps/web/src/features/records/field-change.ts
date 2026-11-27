import type { CatalogField, DataRecord } from "@erp/shared";
import { type FormValues, recordToFormValues } from "./form-schema";

export function shouldTriggerFieldChange(
  fieldChangeFields: readonly string[] | undefined,
  fieldName: string,
): boolean {
  if (!fieldChangeFields || fieldChangeFields.length === 0) {
    return false;
  }
  return fieldChangeFields.includes("*") || fieldChangeFields.includes(fieldName);
}

export function mergeFieldChangeValues(
  fields: readonly CatalogField[],
  returnedValues: Record<string, unknown>,
  currentValues: FormValues,
  setValue: (name: string, value: string, options?: { shouldDirty?: boolean }) => void,
): string[] {
  const formatted = recordToFormValues({ fields: [...fields] }, returnedValues as DataRecord);
  const updatedFields: string[] = [];

  for (const field of fields) {
    if (!(field.apiName in returnedValues)) {
      continue;
    }
    const nextVal = formatted[field.apiName] ?? "";
    if (nextVal !== (currentValues[field.apiName] ?? "")) {
      setValue(field.apiName, nextVal, { shouldDirty: true });
      updatedFields.push(field.apiName);
    }
  }

  return updatedFields;
}
