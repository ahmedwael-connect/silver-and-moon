import type { FieldType, FieldWidget, SelectOptionColor } from "@erp/shared";
import { createEmptyDraftField, type DraftField, type DraftSelectOption } from "./draft";

export type FieldPresetId =
  "address_block" | "money_tax_total" | "status_owner_due" | "notes_attachment";

export interface FieldPresetItemSpec {
  apiName: string;
  label: string;
  type: FieldType;
  required?: boolean;
  decimalPrecision?: number;
  decimalScale?: number;
  currencyCode?: string;
  widget?: FieldWidget;
  selectOptions?: ReadonlyArray<{
    value: string;
    label: string;
    color?: SelectOptionColor;
  }>;
}

export interface FieldPresetDefinition {
  id: FieldPresetId;
  titleKey: string;
  descriptionKey: string;
  fields: readonly FieldPresetItemSpec[];
}

export const FIELD_PRESETS: readonly FieldPresetDefinition[] = [
  {
    id: "address_block",
    titleKey: "builder.presets.items.address_block.title",
    descriptionKey: "builder.presets.items.address_block.description",
    fields: [
      { apiName: "street", label: "Street", type: "text" },
      { apiName: "city", label: "City", type: "text" },
      { apiName: "state", label: "State / Region", type: "text" },
      { apiName: "postal_code", label: "Postal Code", type: "text" },
      { apiName: "country", label: "Country", type: "text" },
    ],
  },
  {
    id: "money_tax_total",
    titleKey: "builder.presets.items.money_tax_total.title",
    descriptionKey: "builder.presets.items.money_tax_total.description",
    fields: [
      {
        apiName: "subtotal",
        label: "Subtotal",
        type: "decimal",
        decimalPrecision: 18,
        decimalScale: 2,
        currencyCode: "USD",
        widget: "currency",
      },
      {
        apiName: "tax_rate",
        label: "Tax Rate",
        type: "decimal",
        decimalPrecision: 7,
        decimalScale: 2,
        widget: "percentage",
      },
      {
        apiName: "tax_amount",
        label: "Tax Amount",
        type: "decimal",
        decimalPrecision: 18,
        decimalScale: 2,
        currencyCode: "USD",
        widget: "currency",
      },
      {
        apiName: "total",
        label: "Total",
        type: "decimal",
        decimalPrecision: 18,
        decimalScale: 2,
        currencyCode: "USD",
        widget: "currency",
      },
    ],
  },
  {
    id: "status_owner_due",
    titleKey: "builder.presets.items.status_owner_due.title",
    descriptionKey: "builder.presets.items.status_owner_due.description",
    fields: [
      {
        apiName: "status",
        label: "Status",
        type: "select",
        widget: "pills",
        selectOptions: [
          { value: "open", label: "Open", color: "info" },
          { value: "in_progress", label: "In Progress", color: "warning" },
          { value: "done", label: "Done", color: "success" },
          { value: "cancelled", label: "Cancelled", color: "destructive" },
        ],
      },
      { apiName: "owner_name", label: "Owner Name", type: "text" },
      { apiName: "due_date", label: "Due Date", type: "date" },
    ],
  },
  {
    id: "notes_attachment",
    titleKey: "builder.presets.items.notes_attachment.title",
    descriptionKey: "builder.presets.items.notes_attachment.description",
    fields: [
      { apiName: "notes", label: "Notes", type: "text", widget: "textarea" },
      { apiName: "attachment", label: "Attachment", type: "file" },
    ],
  },
];

let presetKeyCounter = 0;

function makeClientKey(prefix: string): string {
  presetKeyCounter += 1;
  return `${prefix}_${Date.now()}_${presetKeyCounter}`;
}

export function resolveUniqueApiName(base: string, takenLower: ReadonlySet<string>): string {
  const normalizedBase = base.trim().toLowerCase();
  if (!takenLower.has(normalizedBase)) {
    return normalizedBase;
  }
  let suffix = 2;
  while (takenLower.has(`${normalizedBase}_${suffix}`)) {
    suffix += 1;
  }
  return `${normalizedBase}_${suffix}`;
}

function cloneSelectOptions(options: ReadonlyArray<DraftSelectOption>): DraftSelectOption[] {
  return options.map((opt) => ({
    value: opt.value,
    label: opt.label,
    ...(opt.color ? { color: opt.color } : {}),
  }));
}

export function getFieldPreset(presetId: FieldPresetId): FieldPresetDefinition | undefined {
  return FIELD_PRESETS.find((p) => p.id === presetId);
}

export function instantiateFieldPreset(
  presetId: FieldPresetId,
  existingApiNames: readonly string[],
  keyPrefix = "preset",
): DraftField[] {
  const preset = getFieldPreset(presetId);
  if (!preset) {
    return [];
  }

  const taken = new Set(existingApiNames.map((n) => n.trim().toLowerCase()).filter(Boolean));
  const created: DraftField[] = [];

  for (const spec of preset.fields) {
    const apiName = resolveUniqueApiName(spec.apiName, taken);
    taken.add(apiName.toLowerCase());

    const base = createEmptyDraftField(makeClientKey(keyPrefix), spec.type);
    const field: DraftField = {
      ...base,
      label: spec.label,
      apiName,
      apiNameTouched: true,
      required: spec.required ?? false,
      unique: false,
      ...(spec.decimalPrecision !== undefined ? { decimalPrecision: spec.decimalPrecision } : {}),
      ...(spec.decimalScale !== undefined ? { decimalScale: spec.decimalScale } : {}),
      ...(spec.currencyCode ? { currencyCode: spec.currencyCode } : {}),
      ...(spec.widget ? { widget: spec.widget } : {}),
      ...(spec.selectOptions ? { selectOptions: cloneSelectOptions(spec.selectOptions) } : {}),
    };
    created.push(field);
  }

  return created;
}

export function duplicateDraftField(
  field: DraftField,
  existingApiNames: readonly string[],
  keyPrefix = "dup",
): DraftField {
  const taken = new Set(existingApiNames.map((n) => n.trim().toLowerCase()).filter(Boolean));
  const baseApiName = `${field.apiName.trim() || "field"}_copy`;
  const apiName = resolveUniqueApiName(baseApiName, taken);
  const baseLabel = field.label.trim() || field.apiName.trim() || "Field";

  return {
    ...field,
    clientKey: makeClientKey(keyPrefix),
    label: `${baseLabel} (Copy)`,
    apiName,
    apiNameTouched: true,
    unique: false,
    selectOptions: cloneSelectOptions(field.selectOptions),
    ...(field.columns ? { columns: [...field.columns] } : {}),
    ...(field.sumColumns ? { sumColumns: [...field.sumColumns] } : {}),
    ...(field.displayStyle ? { displayStyle: { ...field.displayStyle } } : {}),
    ...(field.readableRoles !== undefined
      ? { readableRoles: field.readableRoles ? [...field.readableRoles] : null }
      : {}),
    ...(field.writableRoles !== undefined
      ? { writableRoles: field.writableRoles ? [...field.writableRoles] : null }
      : {}),
  };
}
