import { type CatalogUiRule, evaluateExpression, type ExpressionResult } from "@erp/shared";

export interface UiRuleEvaluationState {
  hiddenFields: Set<string>;
  readonlyFields: Set<string>;
}

function isRuleTruthy(value: ExpressionResult): boolean {
  if (value === null) return false;
  if (typeof value === "boolean") return value;
  if (value === "" || value === "0") return false;
  return true;
}

function formValuesToEvalRecord(values: Record<string, string>): Record<string, unknown> {
  const record: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(values)) {
    if (raw === "") {
      record[key] = null;
    } else if (raw === "true") {
      record[key] = true;
    } else if (raw === "false") {
      record[key] = false;
    } else {
      record[key] = raw;
    }
  }
  return record;
}

export function evaluateFormUiRules(
  uiRules: readonly CatalogUiRule[] | undefined,
  values: Record<string, string>,
): UiRuleEvaluationState {
  const hiddenFields = new Set<string>();
  const readonlyFields = new Set<string>();

  if (!uiRules || uiRules.length === 0) {
    return { hiddenFields, readonlyFields };
  }

  const evalRecord = formValuesToEvalRecord(values);

  for (const rule of uiRules) {
    try {
      const result = evaluateExpression(rule.expression, evalRecord);
      if (isRuleTruthy(result)) {
        if (rule.effect === "hidden") {
          hiddenFields.add(rule.targetField);
        } else if (rule.effect === "readonly") {
          readonlyFields.add(rule.targetField);
        }
      }
    } catch {
      // Partial user typing (e.g. "-" or incomplete text) must never crash the form.
    }
  }

  return { hiddenFields, readonlyFields };
}
