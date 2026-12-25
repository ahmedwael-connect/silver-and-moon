import {
  API_NAME_PATTERN,
  type AutoFillFieldConfig,
  type CreateFieldInput,
  type CreateModelInput,
  type DesiredModelSpec,
  type FieldDisplayStyle,
  type FieldType,
  type FieldUiConditions,
  type FieldWidget,
  type FilterNode,
  type ModelScope,
  type ModelWithFieldsDto,
  type OnDeleteAction,
  type RelatedFieldConfig,
  RESERVED_FIELD_NAMES,
  type SelectOptionColor,
  supportsFormulaFieldType,
  validateBooleanValue,
  validateCalendarDate,
  validateDecimalString,
  validateIsoDatetime,
  validateSafeInteger,
  validateSelectOption,
} from "@erp/shared";
import type { TFunction } from "i18next";

export interface DraftSelectOption {
  value: string;
  label: string;
  color?: SelectOptionColor;
}

export interface DraftField {
  clientKey: string;
  label: string;
  apiName: string;
  apiNameTouched: boolean;
  type: FieldType;
  required: boolean;
  unique: boolean;
  decimalPrecision: number;
  decimalScale: number;
  currencyCode?: string;
  currencyField?: string;
  imageShape?: "square" | "circle";
  maxSizeBytes?: number;
  selectOptions: DraftSelectOption[];
  targetModelId: string;
  onDelete: OnDeleteAction;
  inverseFieldId?: string;
  columns?: string[];
  sumColumns?: string[];
  domain?: FilterNode | null;
  allowLinkExisting?: boolean;
  allowCreateNew?: boolean;
  allowReassign?: boolean;
  defaultValue?: string | number | boolean | null;
  sequenceId?: string;
  sequenceReadonly?: boolean;
  widget?: FieldWidget;
  displayStyle?: FieldDisplayStyle;
  formula?: string;
  uiConditions?: FieldUiConditions | null;
  related?: RelatedFieldConfig | null;
  autoFill?: AutoFillFieldConfig | null;
  readableRoles?: string[] | null;
  writableRoles?: string[] | null;
}

export interface DraftModel {
  label: string;
  apiName: string;
  apiNameTouched: boolean;
  scope: ModelScope;
  fields: DraftField[];
}

export interface DraftFieldValidationContext {
  modelScope: ModelScope;
  existingApiNames: string[];
  targetScopeByModelId?: ReadonlyMap<string, ModelScope>;
  t: TFunction;
}

export function createEmptyDraftField(clientKey: string, type: FieldType = "text"): DraftField {
  return {
    clientKey,
    label: "",
    apiName: "",
    apiNameTouched: false,
    type,
    required: false,
    unique: false,
    decimalPrecision: 18,
    decimalScale: 2,
    selectOptions: [{ value: "", label: "" }],
    targetModelId: "",
    onDelete: "restrict",
  };
}

export function validateDraftField(
  field: DraftField,
  ctx: DraftFieldValidationContext,
): Record<string, string> {
  const { t } = ctx;
  const errors: Record<string, string> = {};

  if (field.label.trim().length === 0) {
    errors.label = t("builder.fieldEditor.errors.labelRequired");
  }

  const apiName = field.apiName.trim();
  if (apiName.length === 0) {
    errors.apiName = t("builder.fieldEditor.errors.apiNameRequired");
  } else if (!API_NAME_PATTERN.test(apiName)) {
    errors.apiName = t("builder.fieldEditor.errors.apiNameInvalid");
  } else if ((RESERVED_FIELD_NAMES as readonly string[]).includes(apiName)) {
    errors.apiName = t("builder.fieldEditor.errors.apiNameReserved");
  } else {
    const lowerSet = new Set(ctx.existingApiNames.map((n) => n.toLowerCase()));
    if (lowerSet.has(apiName.toLowerCase())) {
      errors.apiName = t("builder.fieldEditor.errors.apiNameDuplicate");
    }
  }

  if (field.type === "decimal") {
    if (
      !Number.isInteger(field.decimalPrecision) ||
      field.decimalPrecision < 1 ||
      field.decimalPrecision > 38
    ) {
      errors.precision = t("builder.fieldEditor.errors.decimalPrecision");
    }
    if (
      !Number.isInteger(field.decimalScale) ||
      field.decimalScale < 0 ||
      field.decimalScale > field.decimalPrecision
    ) {
      errors.scale = t("builder.fieldEditor.errors.decimalScale");
    }
  }

  if (field.type === "select") {
    if (field.selectOptions.length === 0) {
      errors.options = t("builder.fieldEditor.errors.selectEmpty");
    } else {
      const seenValues = new Set<string>();
      for (const opt of field.selectOptions) {
        const val = opt.value.trim();
        const lbl = opt.label.trim();
        if (val.length === 0 || lbl.length === 0) {
          errors.options = t("builder.fieldEditor.errors.selectOptionIncomplete");
          break;
        }
        if (seenValues.has(val)) {
          errors.options = t("builder.fieldEditor.errors.selectValueDuplicate");
          break;
        }
        seenValues.add(val);
      }
    }
  }

  if (field.type === "many_to_one") {
    if (field.targetModelId.trim().length === 0) {
      errors.targetModelId = t("builder.fieldEditor.errors.relationTargetRequired");
    } else if (field.targetModelId !== "self" && ctx.modelScope === "shared") {
      const targetScope = ctx.targetScopeByModelId?.get(field.targetModelId);
      if (targetScope === "company") {
        errors.targetModelId = t("builder.fieldEditor.errors.relationSharedToCompany");
      }
    }
    if (field.required && field.onDelete === "set_null") {
      errors.onDelete = t("builder.fieldEditor.errors.relationSetNullRequired");
    }
  }

  if (field.type === "one_to_many") {
    if (field.targetModelId.trim().length === 0) {
      errors.targetModelId = t("builder.fieldEditor.errors.relationTargetRequired");
    } else if (ctx.modelScope === "shared") {
      const targetScope = ctx.targetScopeByModelId?.get(field.targetModelId);
      if (targetScope === "company") {
        errors.targetModelId = t("builder.fieldEditor.errors.relationSharedToCompany");
      }
    }
    if (!field.inverseFieldId || field.inverseFieldId.trim().length === 0) {
      errors.inverseFieldId = t("builder.fieldEditor.errors.inverseFieldRequired");
    }
  }

  if (field.type === "many_to_many") {
    if (field.targetModelId.trim().length === 0) {
      errors.targetModelId = t("builder.fieldEditor.errors.relationTargetRequired");
    } else if (ctx.modelScope === "shared") {
      const targetScope = ctx.targetScopeByModelId?.get(field.targetModelId);
      if (targetScope === "company") {
        errors.targetModelId = t("builder.fieldEditor.errors.relationSharedToCompany");
      }
    }
  }

  if (
    field.type === "text" &&
    field.sequenceId &&
    field.sequenceId.trim().length > 0 &&
    field.defaultValue !== undefined &&
    field.defaultValue !== null &&
    field.defaultValue !== ""
  ) {
    errors.defaultValue = t("builder.fieldEditor.errors.defaultAndSequenceConflict");
  } else {
    const defCheck = parseDraftDefaultValue(field);
    if (!defCheck.ok) {
      errors.defaultValue = defCheck.message;
    }
  }

  return errors;
}

export function parseDraftDefaultValue(
  field: DraftField,
): { ok: true; value: string | number | boolean | undefined } | { ok: false; message: string } {
  if (
    field.type === "many_to_one" ||
    field.type === "one_to_many" ||
    field.type === "many_to_many" ||
    field.type === "image" ||
    field.type === "file" ||
    field.defaultValue === undefined ||
    field.defaultValue === null ||
    field.defaultValue === ""
  ) {
    return { ok: true, value: undefined };
  }

  const raw = field.defaultValue;
  switch (field.type) {
    case "text":
      return typeof raw === "string"
        ? { ok: true, value: raw }
        : { ok: false, message: "Expected text string" };
    case "number": {
      const res = validateSafeInteger(typeof raw === "string" ? raw.trim() : raw, {
        allowString: true,
      });
      return res.ok ? { ok: true, value: res.value } : { ok: false, message: res.message };
    }
    case "decimal": {
      const res = validateDecimalString(typeof raw === "string" ? raw.trim() : raw, {
        precision: field.decimalPrecision,
        scale: field.decimalScale,
        allowNumber: true,
      });
      return res.ok ? { ok: true, value: res.value } : { ok: false, message: res.message };
    }
    case "boolean": {
      if (raw === "true") return { ok: true, value: true };
      if (raw === "false") return { ok: true, value: false };
      const res = validateBooleanValue(raw);
      return res.ok ? { ok: true, value: res.value } : { ok: false, message: res.message };
    }
    case "date": {
      const res = validateCalendarDate(typeof raw === "string" ? raw.trim() : raw);
      return res.ok ? { ok: true, value: res.value } : { ok: false, message: res.message };
    }
    case "datetime": {
      const res = validateIsoDatetime(typeof raw === "string" ? raw.trim() : raw);
      return res.ok ? { ok: true, value: res.value } : { ok: false, message: res.message };
    }
    case "select": {
      const allowed = new Set(
        field.selectOptions.map((o) => o.value.trim()).filter((v) => v.length > 0),
      );
      const res = validateSelectOption(raw, allowed);
      return res.ok ? { ok: true, value: res.value } : { ok: false, message: res.message };
    }
  }
}

export function draftFieldToConfig(field: DraftField): Record<string, unknown> {
  let config: Record<string, unknown> = {};
  if (field.type === "decimal") {
    config = {
      precision: field.decimalPrecision,
      scale: field.decimalScale,
      ...(field.currencyCode && field.currencyCode.trim().length === 3
        ? { currencyCode: field.currencyCode.trim().toUpperCase() }
        : {}),
      ...(field.currencyField && field.currencyField.trim().length > 0
        ? { currencyField: field.currencyField.trim() }
        : {}),
    };
  } else if (field.type === "select") {
    config = {
      options: field.selectOptions.map((o) => ({
        value: o.value.trim(),
        label: o.label.trim(),
        ...(o.color ? { color: o.color } : {}),
      })),
    };
  } else if (field.type === "image") {
    config = {
      ...(field.imageShape ? { shape: field.imageShape } : {}),
      ...(field.maxSizeBytes && field.maxSizeBytes > 0 ? { maxSizeBytes: field.maxSizeBytes } : {}),
    };
  } else if (field.type === "file") {
    config = {
      ...(field.maxSizeBytes && field.maxSizeBytes > 0 ? { maxSizeBytes: field.maxSizeBytes } : {}),
    };
  } else if (field.type === "many_to_one") {
    config = {
      targetModelId: field.targetModelId,
      onDelete: field.onDelete,
      ...(field.domain ? { domain: field.domain } : {}),
    };
  } else if (field.type === "one_to_many") {
    config = {
      targetModelId: field.targetModelId,
      inverseFieldId: field.inverseFieldId ?? "",
      ...(field.columns && field.columns.length > 0 ? { columns: field.columns } : {}),
      ...(field.sumColumns && field.sumColumns.length > 0 ? { sumColumns: field.sumColumns } : {}),
      ...(field.domain ? { domain: field.domain } : {}),
      ...(field.allowLinkExisting !== undefined
        ? { allowLinkExisting: field.allowLinkExisting }
        : {}),
      ...(field.allowCreateNew !== undefined ? { allowCreateNew: field.allowCreateNew } : {}),
      ...(field.allowReassign !== undefined ? { allowReassign: field.allowReassign } : {}),
    };
  } else if (field.type === "many_to_many") {
    config = {
      targetModelId: field.targetModelId,
      ...(field.domain ? { domain: field.domain } : {}),
    };
  }

  if (field.type === "text" && field.sequenceId && field.sequenceId.trim().length > 0) {
    config.sequenceId = field.sequenceId.trim();
    if (field.sequenceReadonly === false) {
      config.sequenceReadonly = false;
    }
  } else {
    const parsed = parseDraftDefaultValue(field);
    if (parsed.ok && parsed.value !== undefined) {
      config.defaultValue = parsed.value;
    }
  }

  if (field.widget) {
    config.widget = field.widget;
  }
  if (
    supportsFormulaFieldType(field.type) &&
    typeof field.formula === "string" &&
    field.formula.trim().length > 0
  ) {
    config.formula = field.formula.trim();
  }
  if (
    field.uiConditions &&
    (field.uiConditions.visibleWhen ||
      field.uiConditions.readonlyWhen ||
      field.uiConditions.requiredWhen)
  ) {
    config.uiConditions = {
      ...(field.uiConditions.visibleWhen ? { visibleWhen: field.uiConditions.visibleWhen } : {}),
      ...(field.uiConditions.readonlyWhen ? { readonlyWhen: field.uiConditions.readonlyWhen } : {}),
      ...(field.uiConditions.requiredWhen ? { requiredWhen: field.uiConditions.requiredWhen } : {}),
    };
  }
  if (
    field.displayStyle &&
    (field.displayStyle.width || field.displayStyle.height || field.displayStyle.fontSize)
  ) {
    config.displayStyle = {
      ...(field.displayStyle.width ? { width: field.displayStyle.width } : {}),
      ...(field.displayStyle.height ? { height: field.displayStyle.height } : {}),
      ...(field.displayStyle.fontSize ? { fontSize: field.displayStyle.fontSize } : {}),
    };
  }
  if (field.related && field.related.viaField && field.related.targetField) {
    config.related = {
      viaField: field.related.viaField.trim(),
      targetField: field.related.targetField.trim(),
    };
  } else if (field.autoFill && field.autoFill.viaField && field.autoFill.targetField) {
    config.autoFill = {
      viaField: field.autoFill.viaField.trim(),
      targetField: field.autoFill.targetField.trim(),
      overwrite: field.autoFill.overwrite ?? "if_empty",
    };
  }

  return config;
}

export function draftFieldToCreateInput(field: DraftField): CreateFieldInput {
  return {
    apiName: field.apiName.trim(),
    label: field.label.trim(),
    type: field.type,
    required: field.required,
    unique: field.unique,
    config: draftFieldToConfig(field),
    ...(field.readableRoles !== undefined ? { readableRoles: field.readableRoles } : {}),
    ...(field.writableRoles !== undefined ? { writableRoles: field.writableRoles } : {}),
  };
}

export function draftModelToCreateInput(draft: DraftModel): CreateModelInput {
  return {
    apiName: draft.apiName.trim(),
    label: draft.label.trim(),
    scope: draft.scope,
    fields: draft.fields.map(draftFieldToCreateInput),
  };
}

export function modelToDesiredSpec(
  model: ModelWithFieldsDto,
  overrides?: { apiName?: string; label?: string },
): DesiredModelSpec {
  return {
    apiName: overrides?.apiName ?? model.apiName,
    label: overrides?.label ?? model.label,
    scope: model.scope,
    fields: model.fields.map((field) => ({
      id: field.id,
      apiName: field.apiName,
      label: field.label,
      type: field.type,
      required: field.required,
      unique: field.unique,
      config: field.config,
      ...(field.readableRoles !== undefined ? { readableRoles: field.readableRoles } : {}),
      ...(field.writableRoles !== undefined ? { writableRoles: field.writableRoles } : {}),
    })),
  };
}

export function archiveModelDesiredSpec(): DesiredModelSpec {
  return { archive: true };
}
