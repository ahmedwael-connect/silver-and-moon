import type { FieldDto, ModelWithFieldsDto } from "@erp/shared";
import type { DraftField } from "@/features/builder/draft";
import { type EditOperation, fieldDtoToDraftField } from "@/features/builder/edit-operations";

export type RebaseConflictKind = "add_name_taken" | "field_removed" | "property_conflict";

export interface RebaseConflict {
  operationId: string;
  fieldKey: string;
  fieldLabel: string;
  kind: RebaseConflictKind;
  property?: keyof DraftField;
}

export interface RebaseResult {
  rebasedOperations: EditOperation[];
  conflicts: RebaseConflict[];
  droppedReorder: boolean;
}

function valuesEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function rebaseOperations(
  oldBase: ModelWithFieldsDto,
  newBase: ModelWithFieldsDto,
  operations: readonly EditOperation[],
): RebaseResult {
  const oldById = new Map<string, FieldDto>(oldBase.fields.map((f) => [f.id, f]));
  const newById = new Map<string, FieldDto>(newBase.fields.map((f) => [f.id, f]));
  const newApiNamesLower = new Set(newBase.fields.map((f) => f.apiName.toLowerCase()));

  const rebasedOperations: EditOperation[] = [];
  const conflicts: RebaseConflict[] = [];
  let droppedReorder = false;

  for (const op of operations) {
    if (op.kind === "add_field") {
      if (newApiNamesLower.has(op.field.apiName.trim().toLowerCase())) {
        conflicts.push({
          operationId: op.id,
          fieldKey: op.clientKey,
          fieldLabel: op.field.label || op.field.apiName,
          kind: "add_name_taken",
        });
      } else {
        rebasedOperations.push(op);
      }
    } else if (op.kind === "remove_field") {
      if (newById.has(op.fieldId)) {
        rebasedOperations.push(op);
      }
      // If already removed in newBase, silently drop (no-op)
    } else if (op.kind === "reorder") {
      droppedReorder = true;
    } else if (op.kind === "edit_field") {
      const oldField = oldById.get(op.fieldId);
      const newField = newById.get(op.fieldId);
      if (!newField) {
        conflicts.push({
          operationId: op.id,
          fieldKey: op.fieldId,
          fieldLabel: oldField?.label ?? op.fieldId,
          kind: "field_removed",
        });
        continue;
      }

      const oldDraft = oldField ? fieldDtoToDraftField(oldField) : null;
      const newDraft = fieldDtoToDraftField(newField);
      const survivingPatch: Partial<DraftField> = {};
      let hadConflict = false;

      for (const prop of Object.keys(op.patch) as Array<keyof DraftField>) {
        const userVal = op.patch[prop];
        const oldVal = oldDraft ? oldDraft[prop] : undefined;
        const newVal = newDraft[prop];

        const serverChangedProp = oldDraft !== null && !valuesEqual(oldVal, newVal);
        if (serverChangedProp && !valuesEqual(userVal, newVal)) {
          hadConflict = true;
          conflicts.push({
            operationId: op.id,
            fieldKey: op.fieldId,
            fieldLabel: newField.label,
            kind: "property_conflict",
            property: prop,
          });
        } else {
          (survivingPatch as Record<string, unknown>)[prop] = userVal;
        }
      }

      if (!hadConflict && Object.keys(survivingPatch).length > 0) {
        rebasedOperations.push({ ...op, patch: survivingPatch });
      }
    }
  }

  return { rebasedOperations, conflicts, droppedReorder };
}
