import type {
  FieldDto,
  ModelScope,
  ModelWithFieldsDto,
  OnDeleteAction,
  SelectOption,
} from "@erp/shared";
import type { ValidatedDesiredField, ValidatedDesiredSpec } from "./spec.js";

export type ChangeOp =
  | { kind: "archive_model"; modelId: string }
  | { kind: "change_scope"; from: ModelScope; to: ModelScope }
  | { kind: "rename_model_api_name"; from: string; to: string }
  | { kind: "rename_model_label"; from: string; to: string }
  | { kind: "archive_field"; field: FieldDto }
  | { kind: "add_field"; field: ValidatedDesiredField }
  | { kind: "rename_field_api_name"; fieldId: string; from: string; to: string }
  | { kind: "rename_field_label"; fieldId: string; apiName: string; from: string; to: string }
  | { kind: "reorder_field"; fieldId: string; apiName: string; from: number; to: number }
  | { kind: "change_field_acl"; fieldId: string; apiName: string }
  | {
      kind: "change_type";
      current: FieldDto;
      desired: ValidatedDesiredField;
    }
  | {
      kind: "change_required";
      fieldId: string;
      apiName: string;
      from: boolean;
      to: boolean;
      backfillValue?: unknown;
      fieldType: FieldDto["type"];
      desiredConfig: Record<string, unknown>;
    }
  | { kind: "change_unique"; fieldId: string; apiName: string; from: boolean; to: boolean }
  | {
      kind: "change_select_options";
      fieldId: string;
      apiName: string;
      newOptions: SelectOption[];
      addedValues: string[];
      removedValues: string[];
    }
  | {
      kind: "change_relation";
      fieldId: string;
      apiName: string;
      fromTargetModelId: string;
      toTargetModelId: string;
      fromOnDelete: OnDeleteAction;
      toOnDelete: OnDeleteAction;
    }
  | {
      kind: "change_field_defaults";
      fieldId: string;
      apiName: string;
    };

export interface ChangeSet {
  modelId: string;
  baseRevision: number;
  operations: ChangeOp[];
  isNoop: boolean;
}

function getDecimalParams(config: Record<string, unknown>): { precision: number; scale: number } {
  return {
    precision: Number(config.precision),
    scale: Number(config.scale),
  };
}

function getSelectOptions(config: Record<string, unknown>): SelectOption[] {
  const opts = config.options;
  return Array.isArray(opts) ? (opts as SelectOption[]) : [];
}

function isTypeOrPrecisionChanged(current: FieldDto, desired: ValidatedDesiredField): boolean {
  if (current.type !== desired.validated.type) {
    return true;
  }
  if (current.type === "decimal") {
    const a = getDecimalParams(current.config);
    const b = getDecimalParams(desired.validated.config);
    return a.precision !== b.precision || a.scale !== b.scale;
  }
  return false;
}

export function diffModel(
  currentModel: ModelWithFieldsDto,
  desiredSpec: ValidatedDesiredSpec,
): ChangeSet {
  if (desiredSpec.kind === "archive") {
    return {
      modelId: currentModel.id,
      baseRevision: currentModel.revision,
      operations: [{ kind: "archive_model", modelId: currentModel.id }],
      isNoop: false,
    };
  }

  const operations: ChangeOp[] = [];

  if (desiredSpec.scope !== undefined && desiredSpec.scope !== currentModel.scope) {
    operations.push({
      kind: "change_scope",
      from: currentModel.scope,
      to: desiredSpec.scope,
    });
  }

  if (desiredSpec.apiName !== currentModel.apiName) {
    operations.push({
      kind: "rename_model_api_name",
      from: currentModel.apiName,
      to: desiredSpec.apiName,
    });
  }

  if (desiredSpec.label !== currentModel.label) {
    operations.push({
      kind: "rename_model_label",
      from: currentModel.label,
      to: desiredSpec.label,
    });
  }

  const desiredById = new Map<string, ValidatedDesiredField>();
  for (const field of desiredSpec.fields) {
    if (!field.isNew) {
      desiredById.set(field.id, field);
    }
  }

  // Fields missing from desiredSpec are archived (dropped).
  for (const currentField of currentModel.fields) {
    if (!desiredById.has(currentField.id)) {
      operations.push({ kind: "archive_field", field: currentField });
    }
  }

  const currentById = new Map(currentModel.fields.map((f) => [f.id, f]));

  for (const desiredField of desiredSpec.fields) {
    if (desiredField.isNew) {
      operations.push({ kind: "add_field", field: desiredField });
      continue;
    }

    const currentField = currentById.get(desiredField.id);
    if (!currentField) {
      continue;
    }

    if (desiredField.input.apiName !== currentField.apiName) {
      operations.push({
        kind: "rename_field_api_name",
        fieldId: currentField.id,
        from: currentField.apiName,
        to: desiredField.input.apiName,
      });
    }

    if (desiredField.input.label !== currentField.label) {
      operations.push({
        kind: "rename_field_label",
        fieldId: currentField.id,
        apiName: desiredField.input.apiName,
        from: currentField.label,
        to: desiredField.input.label,
      });
    }

    if (desiredField.position !== currentField.position) {
      operations.push({
        kind: "reorder_field",
        fieldId: currentField.id,
        apiName: desiredField.input.apiName,
        from: currentField.position,
        to: desiredField.position,
      });
    }

    const normRoles = (r: string[] | null | undefined): string =>
      JSON.stringify(r && r.length > 0 ? [...r].sort() : null);
    const readChanged =
      desiredField.input.readableRoles !== undefined &&
      normRoles(desiredField.input.readableRoles) !== normRoles(currentField.readableRoles);
    const writeChanged =
      desiredField.input.writableRoles !== undefined &&
      normRoles(desiredField.input.writableRoles) !== normRoles(currentField.writableRoles);
    if (readChanged || writeChanged) {
      operations.push({
        kind: "change_field_acl",
        fieldId: currentField.id,
        apiName: desiredField.input.apiName,
      });
    }

    const typeChanged = isTypeOrPrecisionChanged(currentField, desiredField);
    if (typeChanged) {
      operations.push({
        kind: "change_type",
        current: currentField,
        desired: desiredField,
      });
      // Type change handles required/unique/options/relation on the new column directly.
      continue;
    }

    if (desiredField.input.required !== currentField.required) {
      operations.push({
        kind: "change_required",
        fieldId: currentField.id,
        apiName: desiredField.input.apiName,
        from: currentField.required,
        to: desiredField.input.required,
        ...(desiredField.input.backfillValue !== undefined
          ? { backfillValue: desiredField.input.backfillValue }
          : {}),
        fieldType: desiredField.validated.type,
        desiredConfig: desiredField.validated.config,
      });
    }

    if (desiredField.input.unique !== currentField.unique) {
      operations.push({
        kind: "change_unique",
        fieldId: currentField.id,
        apiName: desiredField.input.apiName,
        from: currentField.unique,
        to: desiredField.input.unique,
      });
    }

    if (currentField.type === "select") {
      const oldOpts = getSelectOptions(currentField.config);
      const newOpts = getSelectOptions(desiredField.validated.config);
      const oldMap = new Map(oldOpts.map((o) => [o.value, o.label]));
      const newMap = new Map(newOpts.map((o) => [o.value, o.label]));

      const addedValues = newOpts.filter((o) => !oldMap.has(o.value)).map((o) => o.value);
      const removedValues = oldOpts.filter((o) => !newMap.has(o.value)).map((o) => o.value);
      const labelChanged = newOpts.some(
        (o) => oldMap.has(o.value) && oldMap.get(o.value) !== o.label,
      );
      const orderChanged =
        oldOpts.length !== newOpts.length ||
        oldOpts.some((o, idx) => newOpts[idx]?.value !== o.value);

      if (addedValues.length > 0 || removedValues.length > 0 || labelChanged || orderChanged) {
        operations.push({
          kind: "change_select_options",
          fieldId: currentField.id,
          apiName: desiredField.input.apiName,
          newOptions: newOpts,
          addedValues,
          removedValues,
        });
      }
    }

    if (
      currentField.type === "many_to_one" &&
      currentField.relation &&
      desiredField.validated.relation
    ) {
      const fromTarget = currentField.relation.targetModelId;
      const toTarget = desiredField.validated.relation.targetModelId;
      const fromOnDelete = currentField.relation.onDelete;
      const toOnDelete = desiredField.validated.relation.onDelete;

      if (fromTarget !== toTarget || fromOnDelete !== toOnDelete) {
        operations.push({
          kind: "change_relation",
          fieldId: currentField.id,
          apiName: desiredField.input.apiName,
          fromTargetModelId: fromTarget,
          toTargetModelId: toTarget,
          fromOnDelete,
          toOnDelete,
        });
      }
    }

    const oldDefault = currentField.config.defaultValue ?? null;
    const newDefault = desiredField.validated.config.defaultValue ?? null;
    const oldSeq =
      typeof currentField.config.sequenceId === "string" ? currentField.config.sequenceId : null;
    const newSeq =
      typeof desiredField.validated.config.sequenceId === "string"
        ? desiredField.validated.config.sequenceId
        : null;

    const oldColumns = JSON.stringify(currentField.config.columns ?? null);
    const newColumns = JSON.stringify(desiredField.validated.config.columns ?? null);
    const oldSumColumns = JSON.stringify(currentField.config.sumColumns ?? null);
    const newSumColumns = JSON.stringify(desiredField.validated.config.sumColumns ?? null);
    const oldWidget = currentField.config.widget ?? null;
    const newWidget = desiredField.validated.config.widget ?? null;
    const oldDisplayStyle = JSON.stringify(currentField.config.displayStyle ?? null);
    const newDisplayStyle = JSON.stringify(desiredField.validated.config.displayStyle ?? null);
    const oldDomain = JSON.stringify(currentField.config.domain ?? null);
    const newDomain = JSON.stringify(desiredField.validated.config.domain ?? null);
    const oldAllowLink = currentField.config.allowLinkExisting ?? null;
    const newAllowLink = desiredField.validated.config.allowLinkExisting ?? null;
    const oldAllowCreate = currentField.config.allowCreateNew ?? null;
    const newAllowCreate = desiredField.validated.config.allowCreateNew ?? null;
    const oldAllowReassign = currentField.config.allowReassign ?? null;
    const newAllowReassign = desiredField.validated.config.allowReassign ?? null;

    if (
      oldDefault !== newDefault ||
      oldSeq !== newSeq ||
      oldColumns !== newColumns ||
      oldSumColumns !== newSumColumns ||
      oldWidget !== newWidget ||
      oldDisplayStyle !== newDisplayStyle ||
      oldDomain !== newDomain ||
      oldAllowLink !== newAllowLink ||
      oldAllowCreate !== newAllowCreate ||
      oldAllowReassign !== newAllowReassign
    ) {
      operations.push({
        kind: "change_field_defaults",
        fieldId: currentField.id,
        apiName: desiredField.input.apiName,
      });
    }
  }

  return {
    modelId: currentModel.id,
    baseRevision: currentModel.revision,
    operations,
    isNoop: operations.length === 0,
  };
}
