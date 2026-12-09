import {
  type ActionFormLocation,
  type ActionPermission,
  type ActionPlacement,
  type ActionVariant,
  API_NAME_PATTERN,
  type CreateActionInput,
  type CreateRuleInput,
  extractSelectOptions,
  type OnDeleteAction,
  parseExpression,
  type RuleKind,
  type UiRuleEffect,
  type UpdateActionInput,
  type UpdateRuleInput,
  type WizardField,
} from "@erp/shared";
import type { DraftField } from "@/features/builder/draft";

export function formatOptionLabel(label: string, apiName: string): string {
  return `${label} (${apiName})`;
}

export function formatRuleSummary(name: string, expression: string): string {
  return `${name}: ${expression}`;
}

export type ExpressionValidationResult = { ok: true } | { ok: false; error: string };

export function validateExpressionLive(expr: string): ExpressionValidationResult {
  try {
    parseExpression(expr);
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export interface RuleFormValues {
  name: string;
  label: string;
  kind: RuleKind;
  targetField: string;
  watchField: string;
  expression: string;
  conditionExpr: string;
  message: string;
  uiEffect: UiRuleEffect | "";
  enabled: boolean;
}

export interface RuleFormValidationErrors {
  name?: string;
  label?: string;
  targetField?: string;
  watchField?: string;
  expression?: string;
  conditionExpr?: string;
  message?: string;
  uiEffect?: string;
}

export function validateRuleForm(
  values: RuleFormValues,
  options?: { isEditing?: boolean },
): RuleFormValidationErrors {
  const errors: RuleFormValidationErrors = {};

  if (!options?.isEditing) {
    const trimmedName = values.name.trim();
    if (!trimmedName) {
      errors.name = "builder.rules.errors.nameRequired";
    } else if (!API_NAME_PATTERN.test(trimmedName)) {
      errors.name = "builder.rules.errors.nameInvalid";
    }
  }

  if (!values.label.trim()) {
    errors.label = "builder.rules.errors.labelRequired";
  }

  if (
    (values.kind === "default" ||
      values.kind === "computed" ||
      values.kind === "on_change" ||
      values.kind === "ui_condition") &&
    !values.targetField.trim()
  ) {
    errors.targetField = "builder.rules.errors.targetFieldRequired";
  }

  if (values.kind === "on_change" && !values.watchField.trim()) {
    errors.watchField = "builder.rules.errors.watchFieldRequired";
  }

  if (values.kind === "validation" && !values.message.trim()) {
    errors.message = "builder.rules.errors.messageRequired";
  }

  if (values.kind === "ui_condition" && !values.uiEffect) {
    errors.uiEffect = "builder.rules.errors.uiEffectRequired";
  }

  const exprCheck = validateExpressionLive(values.expression);
  if (!exprCheck.ok) {
    errors.expression = exprCheck.error;
  }

  if (values.conditionExpr.trim().length > 0) {
    const condCheck = validateExpressionLive(values.conditionExpr);
    if (!condCheck.ok) {
      errors.conditionExpr = condCheck.error;
    }
  }

  return errors;
}

export function buildRulePayload(modelId: string, values: RuleFormValues): CreateRuleInput {
  const targetField = values.targetField.trim();
  const watchField = values.watchField.trim();
  const conditionExpr = values.conditionExpr.trim();
  const message = values.message.trim();

  return {
    modelId,
    name: values.name.trim(),
    label: values.label.trim(),
    kind: values.kind,
    targetField: targetField.length > 0 ? targetField : null,
    watchField: values.kind === "on_change" && watchField.length > 0 ? watchField : null,
    expression: values.expression.trim(),
    conditionExpr: conditionExpr.length > 0 ? conditionExpr : null,
    message: values.kind === "validation" && message.length > 0 ? message : null,
    uiEffect: values.kind === "ui_condition" && values.uiEffect ? values.uiEffect : null,
    enabled: values.enabled,
  };
}

export function buildUpdateRulePayload(
  baseRevision: number,
  values: RuleFormValues,
): UpdateRuleInput {
  const targetField = values.targetField.trim();
  const watchField = values.watchField.trim();
  const conditionExpr = values.conditionExpr.trim();
  const message = values.message.trim();

  return {
    baseRevision,
    label: values.label.trim(),
    targetField: targetField.length > 0 ? targetField : null,
    watchField: values.kind === "on_change" && watchField.length > 0 ? watchField : null,
    expression: values.expression.trim(),
    conditionExpr: conditionExpr.length > 0 ? conditionExpr : null,
    message: values.kind === "validation" && message.length > 0 ? message : null,
    uiEffect: values.kind === "ui_condition" && values.uiEffect ? values.uiEffect : null,
    enabled: values.enabled,
  };
}

export function parseRolesInput(raw: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of raw.split(",")) {
    const trimmed = part.trim();
    if (trimmed.length > 0 && !seen.has(trimmed)) {
      seen.add(trimmed);
      result.push(trimmed);
    }
  }
  return result;
}

export interface ActionFormValues {
  name: string;
  label: string;
  scriptId: string;
  placement: ActionPlacement;
  formLocation?: ActionFormLocation;
  variant: ActionVariant;
  requiredPermission: ActionPermission;
  allowedRolesText: string;
  visibilityExpr: string;
  confirmTitle: string;
  confirmMessage: string;
  position: number;
  enabled: boolean;
}

export function buildActionPayload(
  appId: string,
  modelId: string,
  values: ActionFormValues,
): CreateActionInput {
  const visibilityExpr = values.visibilityExpr.trim();
  const confirmTitle = values.confirmTitle.trim();
  const confirmMessage = values.confirmMessage.trim();

  return {
    appId,
    modelId,
    scriptId: values.scriptId,
    name: values.name.trim(),
    label: values.label.trim(),
    placement: values.placement,
    formLocation: values.formLocation ?? "bar",
    variant: values.variant,
    requiredPermission: values.requiredPermission,
    allowedRoles: parseRolesInput(values.allowedRolesText),
    visibilityExpr: visibilityExpr.length > 0 ? visibilityExpr : null,
    confirmTitle: confirmTitle.length > 0 ? confirmTitle : null,
    confirmMessage: confirmMessage.length > 0 ? confirmMessage : null,
    position:
      Number.isFinite(values.position) && values.position >= 0 ? Math.trunc(values.position) : 0,
    enabled: values.enabled,
  };
}

export function buildUpdateActionPayload(
  baseRevision: number,
  values: ActionFormValues,
): UpdateActionInput {
  const visibilityExpr = values.visibilityExpr.trim();
  const confirmTitle = values.confirmTitle.trim();
  const confirmMessage = values.confirmMessage.trim();

  return {
    baseRevision,
    scriptId: values.scriptId,
    label: values.label.trim(),
    placement: values.placement,
    formLocation: values.formLocation ?? "bar",
    variant: values.variant,
    requiredPermission: values.requiredPermission,
    allowedRoles: parseRolesInput(values.allowedRolesText),
    visibilityExpr: visibilityExpr.length > 0 ? visibilityExpr : null,
    confirmTitle: confirmTitle.length > 0 ? confirmTitle : null,
    confirmMessage: confirmMessage.length > 0 ? confirmMessage : null,
    position:
      Number.isFinite(values.position) && values.position >= 0 ? Math.trunc(values.position) : 0,
    enabled: values.enabled,
  };
}

export function draftFieldToWizardField(draft: DraftField): WizardField {
  let config: Record<string, unknown> = {};
  if (draft.type === "decimal") {
    config = {
      precision: draft.decimalPrecision,
      scale: draft.decimalScale,
    };
  } else if (draft.type === "select") {
    config = {
      options: draft.selectOptions
        .filter((o) => o.value.trim().length > 0)
        .map((o) => ({
          value: o.value.trim(),
          label: o.label.trim() || o.value.trim(),
        })),
    };
  } else if (draft.type === "many_to_one") {
    config = {
      targetModelId: draft.targetModelId,
      onDelete: draft.onDelete,
    };
  }

  return {
    apiName: draft.apiName.trim(),
    label: draft.label.trim(),
    type: draft.type,
    required: draft.required,
    config,
  };
}

export function wizardFieldToDraftField(field: WizardField, clientKey?: string): DraftField {
  const precision = typeof field.config.precision === "number" ? field.config.precision : 18;
  const scale = typeof field.config.scale === "number" ? field.config.scale : 2;
  const selectOptions = extractSelectOptions(field.config).map((o) => ({
    value: o.value,
    label: o.label,
  }));
  const targetModelId =
    typeof field.config.targetModelId === "string" ? field.config.targetModelId : "";
  const rawOnDelete = field.config.onDelete;
  const onDelete: OnDeleteAction =
    rawOnDelete === "set_null" || rawOnDelete === "restrict" ? rawOnDelete : "restrict";

  return {
    clientKey: clientKey ?? `wiz_${field.apiName}`,
    label: field.label,
    apiName: field.apiName,
    apiNameTouched: true,
    type: field.type,
    required: field.required,
    unique: false,
    decimalPrecision: precision,
    decimalScale: scale,
    selectOptions: selectOptions.length > 0 ? selectOptions : [{ value: "", label: "" }],
    targetModelId,
    onDelete,
  };
}

export function reorderWizardFields(
  fields: readonly WizardField[],
  index: number,
  direction: "up" | "down",
): WizardField[] {
  const targetIndex = direction === "up" ? index - 1 : index + 1;
  if (index < 0 || index >= fields.length || targetIndex < 0 || targetIndex >= fields.length) {
    return [...fields];
  }
  const next = [...fields];
  const currentItem = next[index];
  const swapItem = next[targetIndex];
  if (!currentItem || !swapItem) {
    return [...fields];
  }
  next[index] = swapItem;
  next[targetIndex] = currentItem;
  return next;
}
