import {
  type DesiredFieldSpec,
  type DesiredModelSpec,
  extractSelectOptions,
  FIELD_CONVERSIONS,
  type FieldDisplayStyle,
  type FieldDto,
  type FieldType,
  FieldUiConditionsSchema,
  type FieldWidget,
  FilterNodeSchema,
  type ModelWithFieldsDto,
  parseFieldAutoFillConfig,
  parseFieldRelatedConfig,
  type SelectOption,
  validateBooleanValue,
  validateCalendarDate,
  validateDecimalString,
  validateSafeInteger,
  validateSelectOption,
  validateTextValue,
  validateUuid,
} from "@erp/shared";
import type { TFunction } from "i18next";
import {
  type DraftField,
  type DraftSelectOption,
  draftFieldToConfig,
} from "@/features/builder/draft";
import { localInputToUtcIso } from "@/features/records/datetime";

export type EditOperation =
  | { id: string; kind: "add_field"; clientKey: string; field: DraftField }
  | { id: string; kind: "edit_field"; fieldId: string; patch: Partial<DraftField> }
  | { id: string; kind: "remove_field"; fieldId: string }
  | { id: string; kind: "reorder"; order: string[] };

export interface EditableDraftField {
  key: string;
  isNew: boolean;
  original: FieldDto | null;
  field: DraftField;
}

export interface EditableModelDraft {
  fields: EditableDraftField[];
  removedFieldIds: Set<string>;
}

export interface ChangeSummaryItem {
  operationId: string;
  kind: EditOperation["kind"];
  key: string;
  label: string;
  changedProps?: string[];
}

export interface ChangeSummary {
  addedCount: number;
  changedCount: number;
  removedCount: number;
  reordered: boolean;
  items: ChangeSummaryItem[];
}

export function fieldDtoToDraftField(field: FieldDto): DraftField {
  const precision = typeof field.config.precision === "number" ? field.config.precision : 18;
  const scale = typeof field.config.scale === "number" ? field.config.scale : 4;
  const selectOptions = extractSelectOptions(field.config).map((o) => ({
    value: o.value,
    label: o.label,
  }));

  const rawDef = field.config.defaultValue;
  const defaultValue =
    rawDef === null ||
    typeof rawDef === "string" ||
    typeof rawDef === "number" ||
    typeof rawDef === "boolean"
      ? rawDef
      : undefined;
  const sequenceId =
    typeof field.config.sequenceId === "string" ? field.config.sequenceId : undefined;
  const sequenceReadonly =
    typeof field.config.sequenceReadonly === "boolean" ? field.config.sequenceReadonly : undefined;
  const widget =
    typeof field.config.widget === "string" ? (field.config.widget as FieldWidget) : undefined;
  const rawStyle = field.config.displayStyle;
  let displayStyle: FieldDisplayStyle | undefined;
  if (typeof rawStyle === "object" && rawStyle !== null && !Array.isArray(rawStyle)) {
    const s = rawStyle as Record<string, unknown>;
    const width = s.width === "half" || s.width === "full" ? s.width : undefined;
    const height =
      s.height === "compact" || s.height === "normal" || s.height === "tall" ? s.height : undefined;
    const fontSize =
      s.fontSize === "normal" || s.fontSize === "large" || s.fontSize === "hero"
        ? s.fontSize
        : undefined;
    if (width || height || fontSize) {
      displayStyle = {
        ...(width ? { width } : {}),
        ...(height ? { height } : {}),
        ...(fontSize ? { fontSize } : {}),
      };
    }
  }

  const parsedDomain =
    field.config.domain !== undefined && field.config.domain !== null
      ? FilterNodeSchema.safeParse(field.config.domain)
      : null;

  const formula =
    typeof field.config.formula === "string" && field.config.formula.trim().length > 0
      ? field.config.formula.trim()
      : undefined;

  const parsedUiConditions =
    field.config.uiConditions !== undefined && field.config.uiConditions !== null
      ? FieldUiConditionsSchema.safeParse(field.config.uiConditions)
      : null;

  const parsedRelated = parseFieldRelatedConfig(field.config);
  const parsedAutoFill = parseFieldAutoFillConfig(field.config);

  return {
    clientKey: field.id,
    label: field.label,
    apiName: field.apiName,
    apiNameTouched: true,
    type: field.type,
    required: field.required,
    unique: field.unique,
    decimalPrecision: precision,
    decimalScale: scale,
    selectOptions: selectOptions.length > 0 ? selectOptions : [{ value: "", label: "" }],
    targetModelId: field.relation?.targetModelId ?? "",
    onDelete: field.relation?.onDelete ?? "restrict",
    ...(field.relation?.inverseFieldId ? { inverseFieldId: field.relation.inverseFieldId } : {}),
    ...(Array.isArray(field.config.columns)
      ? { columns: field.config.columns.filter((c): c is string => typeof c === "string") }
      : {}),
    ...(Array.isArray(field.config.sumColumns)
      ? {
          sumColumns: field.config.sumColumns.filter((c): c is string => typeof c === "string"),
        }
      : {}),
    ...(parsedDomain && parsedDomain.success ? { domain: parsedDomain.data } : {}),
    ...(typeof field.config.allowLinkExisting === "boolean"
      ? { allowLinkExisting: field.config.allowLinkExisting }
      : {}),
    ...(typeof field.config.allowCreateNew === "boolean"
      ? { allowCreateNew: field.config.allowCreateNew }
      : {}),
    ...(typeof field.config.allowReassign === "boolean"
      ? { allowReassign: field.config.allowReassign }
      : {}),
    ...(defaultValue !== undefined ? { defaultValue } : {}),
    ...(sequenceId !== undefined ? { sequenceId } : {}),
    ...(sequenceReadonly !== undefined ? { sequenceReadonly } : {}),
    ...(widget !== undefined ? { widget } : {}),
    ...(displayStyle !== undefined ? { displayStyle } : {}),
    ...(formula !== undefined ? { formula } : {}),
    ...(parsedUiConditions && parsedUiConditions.success
      ? { uiConditions: parsedUiConditions.data }
      : {}),
    ...(parsedRelated ? { related: parsedRelated } : {}),
    ...(parsedAutoFill ? { autoFill: parsedAutoFill } : {}),
    ...(field.readableRoles !== undefined ? { readableRoles: field.readableRoles } : {}),
    ...(field.writableRoles !== undefined ? { writableRoles: field.writableRoles } : {}),
  };
}

export function computeEditFieldPatch(
  originalDraft: DraftField,
  saved: DraftField,
): Partial<DraftField> {
  const patch: Partial<DraftField> = {};
  if (saved.label !== originalDraft.label) patch.label = saved.label;
  if (saved.apiName !== originalDraft.apiName) patch.apiName = saved.apiName;
  if (saved.type !== originalDraft.type) patch.type = saved.type;
  if (saved.required !== originalDraft.required) patch.required = saved.required;
  if (saved.unique !== originalDraft.unique) patch.unique = saved.unique;
  if (saved.decimalPrecision !== originalDraft.decimalPrecision) {
    patch.decimalPrecision = saved.decimalPrecision;
  }
  if (saved.decimalScale !== originalDraft.decimalScale) {
    patch.decimalScale = saved.decimalScale;
  }
  if (JSON.stringify(saved.selectOptions) !== JSON.stringify(originalDraft.selectOptions)) {
    patch.selectOptions = saved.selectOptions;
  }
  if (saved.targetModelId !== originalDraft.targetModelId) {
    patch.targetModelId = saved.targetModelId;
  }
  if (saved.onDelete !== originalDraft.onDelete) {
    patch.onDelete = saved.onDelete;
  }
  if ((saved.inverseFieldId ?? "") !== (originalDraft.inverseFieldId ?? "")) {
    patch.inverseFieldId = saved.inverseFieldId ?? "";
  }
  if (JSON.stringify(saved.columns ?? []) !== JSON.stringify(originalDraft.columns ?? [])) {
    patch.columns = saved.columns;
  }
  if (JSON.stringify(saved.sumColumns ?? []) !== JSON.stringify(originalDraft.sumColumns ?? [])) {
    patch.sumColumns = saved.sumColumns;
  }
  if (JSON.stringify(saved.domain ?? null) !== JSON.stringify(originalDraft.domain ?? null)) {
    patch.domain = saved.domain ?? null;
  }
  if ((saved.allowLinkExisting ?? true) !== (originalDraft.allowLinkExisting ?? true)) {
    patch.allowLinkExisting = saved.allowLinkExisting;
  }
  if ((saved.allowCreateNew ?? true) !== (originalDraft.allowCreateNew ?? true)) {
    patch.allowCreateNew = saved.allowCreateNew;
  }
  if ((saved.allowReassign ?? false) !== (originalDraft.allowReassign ?? false)) {
    patch.allowReassign = saved.allowReassign;
  }
  if ((saved.defaultValue ?? null) !== (originalDraft.defaultValue ?? null)) {
    patch.defaultValue = saved.defaultValue ?? null;
  }
  if ((saved.sequenceId ?? "") !== (originalDraft.sequenceId ?? "")) {
    patch.sequenceId = saved.sequenceId ?? "";
  }
  if (saved.widget !== originalDraft.widget) {
    patch.widget = saved.widget;
  }
  if (
    JSON.stringify(saved.displayStyle ?? null) !==
    JSON.stringify(originalDraft.displayStyle ?? null)
  ) {
    patch.displayStyle = saved.displayStyle;
  }
  if ((saved.formula ?? "") !== (originalDraft.formula ?? "")) {
    patch.formula = saved.formula;
  }
  if (
    JSON.stringify(saved.uiConditions ?? null) !==
    JSON.stringify(originalDraft.uiConditions ?? null)
  ) {
    patch.uiConditions = saved.uiConditions ?? null;
  }
  if (JSON.stringify(saved.related ?? null) !== JSON.stringify(originalDraft.related ?? null)) {
    patch.related = saved.related ?? null;
  }
  if (JSON.stringify(saved.autoFill ?? null) !== JSON.stringify(originalDraft.autoFill ?? null)) {
    patch.autoFill = saved.autoFill ?? null;
  }
  return patch;
}

export function getAllowedConversionTargets(fromType: FieldType): readonly FieldType[] {
  return FIELD_CONVERSIONS[fromType];
}

export function applyOperations(
  base: ModelWithFieldsDto,
  operations: readonly EditOperation[],
): EditableModelDraft {
  const itemsByKey = new Map<string, EditableDraftField>();
  let order: string[] = [];

  for (const f of base.fields) {
    itemsByKey.set(f.id, {
      key: f.id,
      isNew: false,
      original: f,
      field: fieldDtoToDraftField(f),
    });
    order.push(f.id);
  }

  const removedFieldIds = new Set<string>();

  for (const op of operations) {
    if (op.kind === "add_field") {
      itemsByKey.set(op.clientKey, {
        key: op.clientKey,
        isNew: true,
        original: null,
        field: op.field,
      });
      if (!order.includes(op.clientKey)) {
        order.push(op.clientKey);
      }
    } else if (op.kind === "edit_field") {
      const existing = itemsByKey.get(op.fieldId);
      if (existing) {
        itemsByKey.set(op.fieldId, {
          ...existing,
          field: { ...existing.field, ...op.patch },
        });
      }
    } else if (op.kind === "remove_field") {
      removedFieldIds.add(op.fieldId);
    } else if (op.kind === "reorder") {
      const validSet = new Set(order);
      const nextOrder = op.order.filter((k) => validSet.has(k));
      for (const k of order) {
        if (!nextOrder.includes(k)) {
          nextOrder.push(k);
        }
      }
      order = nextOrder;
    }
  }

  const fields: EditableDraftField[] = [];
  for (const key of order) {
    const item = itemsByKey.get(key);
    if (item) {
      fields.push(item);
    }
  }

  return { fields, removedFieldIds };
}

function draftFieldConfig(field: DraftField): Record<string, unknown> {
  return draftFieldToConfig(field);
}

export function draftToDesiredSpec(
  base: ModelWithFieldsDto,
  operations: readonly EditOperation[],
  backfills?: ReadonlyMap<string, unknown>,
): DesiredModelSpec {
  const draft = applyOperations(base, operations);
  const fields: DesiredFieldSpec[] = [];

  for (const item of draft.fields) {
    if (draft.removedFieldIds.has(item.key)) {
      continue;
    }
    const backfill = backfills?.get(item.key);
    const baseSpec: DesiredFieldSpec = item.isNew
      ? {
          clientKey: item.key,
          apiName: item.field.apiName.trim(),
          label: item.field.label.trim(),
          type: item.field.type,
          required: item.field.required,
          unique: item.field.unique,
          config: draftFieldConfig(item.field),
          ...(backfill !== undefined ? { backfillValue: backfill } : {}),
        }
      : {
          id: item.key,
          apiName: item.field.apiName.trim(),
          label: item.field.label.trim(),
          type: item.field.type,
          required: item.field.required,
          unique: item.field.unique,
          config: draftFieldConfig(item.field),
          ...(item.field.readableRoles !== undefined
            ? { readableRoles: item.field.readableRoles }
            : {}),
          ...(item.field.writableRoles !== undefined
            ? { writableRoles: item.field.writableRoles }
            : {}),
          ...(backfill !== undefined ? { backfillValue: backfill } : {}),
        };
    fields.push(baseSpec);
  }

  return {
    apiName: base.apiName,
    label: base.label,
    scope: base.scope,
    fields,
  };
}

export function summarizeOperations(
  base: ModelWithFieldsDto,
  operations: readonly EditOperation[],
): ChangeSummary {
  const baseById = new Map(base.fields.map((f) => [f.id, f]));
  const items: ChangeSummaryItem[] = [];
  let addedCount = 0;
  let changedCount = 0;
  let removedCount = 0;
  let reordered = false;

  for (const op of operations) {
    if (op.kind === "add_field") {
      addedCount += 1;
      items.push({
        operationId: op.id,
        kind: op.kind,
        key: op.clientKey,
        label: op.field.label || op.field.apiName,
      });
    } else if (op.kind === "edit_field") {
      changedCount += 1;
      const orig = baseById.get(op.fieldId);
      items.push({
        operationId: op.id,
        kind: op.kind,
        key: op.fieldId,
        label: op.patch.label ?? orig?.label ?? op.fieldId,
        changedProps: Object.keys(op.patch),
      });
    } else if (op.kind === "remove_field") {
      removedCount += 1;
      const orig = baseById.get(op.fieldId);
      items.push({
        operationId: op.id,
        kind: op.kind,
        key: op.fieldId,
        label: orig?.label ?? op.fieldId,
      });
    } else if (op.kind === "reorder") {
      reordered = true;
      items.push({
        operationId: op.id,
        kind: op.kind,
        key: "__order__",
        label: "reorder",
      });
    }
  }

  return { addedCount, changedCount, removedCount, reordered, items };
}

export function validateExistingSelectOptions(
  originalOptions: readonly SelectOption[],
  nextOptions: readonly DraftSelectOption[],
  t: TFunction,
): { error?: string; lockedValues: ReadonlySet<string>; removedValues: string[] } {
  const lockedValues = new Set(originalOptions.map((o) => o.value));
  const nextValueSet = new Set(nextOptions.map((o) => o.value.trim()));
  const removedValues = originalOptions
    .filter((o) => !nextValueSet.has(o.value))
    .map((o) => o.value);

  if (nextOptions.length === 0) {
    return {
      error: t("builder.fieldEditor.errors.selectEmpty"),
      lockedValues,
      removedValues,
    };
  }

  const seen = new Set<string>();
  for (const opt of nextOptions) {
    const val = opt.value.trim();
    const lbl = opt.label.trim();
    if (val.length === 0 || lbl.length === 0) {
      return {
        error: t("builder.fieldEditor.errors.selectOptionIncomplete"),
        lockedValues,
        removedValues,
      };
    }
    if (seen.has(val)) {
      return {
        error: t("builder.fieldEditor.errors.selectValueDuplicate"),
        lockedValues,
        removedValues,
      };
    }
    seen.add(val);
  }

  return { lockedValues, removedValues };
}

export type BackfillValidationResult =
  { ok: true; value: unknown } | { ok: false; message: string };

export function validateBackfillValue(
  field: DraftField,
  rawValue: string,
  t: TFunction,
): BackfillValidationResult {
  switch (field.type) {
    case "text": {
      if (rawValue.trim().length === 0) {
        return { ok: false, message: t("form.validation.required") };
      }
      const res = validateTextValue(rawValue);
      return res.ok ? { ok: true, value: res.value } : { ok: false, message: res.message };
    }
    case "number": {
      const res = validateSafeInteger(rawValue, { allowString: true });
      return res.ok
        ? { ok: true, value: res.value }
        : { ok: false, message: t("form.validation.invalidInteger") };
    }
    case "decimal": {
      const res = validateDecimalString(rawValue, {
        precision: field.decimalPrecision,
        scale: field.decimalScale,
      });
      return res.ok
        ? { ok: true, value: res.value }
        : {
            ok: false,
            message: t("form.validation.invalidDecimal", {
              precision: field.decimalPrecision,
              scale: field.decimalScale,
            }),
          };
    }
    case "boolean": {
      if (rawValue !== "true" && rawValue !== "false") {
        return { ok: false, message: t("form.validation.required") };
      }
      const res = validateBooleanValue(rawValue === "true");
      return res.ok ? { ok: true, value: res.value } : { ok: false, message: res.message };
    }
    case "date": {
      const res = validateCalendarDate(rawValue);
      return res.ok
        ? { ok: true, value: res.value }
        : { ok: false, message: t("form.validation.invalidDate") };
    }
    case "datetime": {
      const res = localInputToUtcIso(rawValue);
      return res.ok
        ? { ok: true, value: res.value }
        : {
            ok: false,
            message:
              res.code === "NONEXISTENT_LOCAL_TIME"
                ? t("form.validation.nonexistentLocalTime")
                : t("form.validation.invalidDatetime"),
          };
    }
    case "select": {
      const allowed = new Set(field.selectOptions.map((o) => o.value.trim()));
      const res = validateSelectOption(rawValue, allowed);
      return res.ok
        ? { ok: true, value: res.value }
        : { ok: false, message: t("form.validation.invalidSelect") };
    }
    case "many_to_one": {
      const res = validateUuid(rawValue.trim());
      return res.ok
        ? { ok: true, value: res.value }
        : { ok: false, message: t("form.validation.invalidUuid") };
    }
    case "image":
    case "file":
    case "one_to_many":
    case "many_to_many":
      return { ok: true, value: undefined };
  }
}
