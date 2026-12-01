import {
  type CatalogField,
  type DataRecord,
  type RecordHistoryAction,
  type RecordHistoryEntry,
  extractSelectOptions,
} from "@erp/shared";
import { formatCalendarDate, formatDateTime, formatDecimalString } from "./format";

export function isRecordArchived(
  record: Pick<DataRecord, "archivedAt"> | null | undefined,
): boolean {
  return typeof record?.archivedAt === "string" && record.archivedAt.length > 0;
}

export function isRecordFormReadOnly(params: {
  isCreateMode: boolean;
  canUpdate: boolean;
  archived: boolean;
}): boolean {
  if (params.isCreateMode) {
    return false;
  }
  return !params.canUpdate || params.archived;
}

export function resolveHistoryFieldLabel(
  fieldName: string,
  fields: readonly CatalogField[],
): string {
  const found = fields.find((f) => f.apiName === fieldName);
  return found ? found.label : fieldName;
}

export function formatHistoryValue(
  value: unknown,
  field: CatalogField | undefined,
  emptyLabel: string,
  boolLabels: { trueLabel: string; falseLabel: string },
): string {
  if (value === null || value === undefined || value === "") {
    return emptyLabel;
  }
  if (typeof value === "boolean") {
    return value ? boolLabels.trueLabel : boolLabels.falseLabel;
  }
  if (field?.type === "select" && typeof value === "string") {
    const options = extractSelectOptions(field.config);
    const matched = options.find((opt) => opt.value === value);
    return matched ? matched.label : value;
  }
  if (field?.type === "date" && typeof value === "string") {
    return formatCalendarDate(value);
  }
  if (field?.type === "decimal" && typeof value === "string") {
    return formatDecimalString(value);
  }
  if (field?.type === "datetime" && typeof value === "string") {
    return formatDateTime(value).localText;
  }
  return String(value);
}

export interface FormattedHistoryDiff {
  fieldName: string;
  fieldLabel: string;
  oldText: string;
  newText: string;
}

export interface FormattedHistoryEntry {
  id: string;
  action: RecordHistoryAction;
  actorId: string | null;
  createdAt: string;
  diffs: FormattedHistoryDiff[];
}

export function formatHistoryEntries(
  entries: readonly RecordHistoryEntry[],
  fields: readonly CatalogField[],
  emptyLabel: string,
  boolLabels: { trueLabel: string; falseLabel: string },
): FormattedHistoryEntry[] {
  const fieldsByName = new Map(fields.map((f) => [f.apiName, f]));

  return entries.map((entry) => {
    const diffs: FormattedHistoryDiff[] = Object.entries(entry.changes).map(
      ([fieldName, change]) => {
        const field = fieldsByName.get(fieldName);
        return {
          fieldName,
          fieldLabel: field ? field.label : fieldName,
          oldText: formatHistoryValue(change.old, field, emptyLabel, boolLabels),
          newText: formatHistoryValue(change.new, field, emptyLabel, boolLabels),
        };
      },
    );

    return {
      id: entry.id,
      action: entry.action,
      actorId: entry.actorId,
      createdAt: entry.createdAt,
      diffs,
    };
  });
}
