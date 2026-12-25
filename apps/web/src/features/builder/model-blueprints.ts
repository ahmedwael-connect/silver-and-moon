import type { ModelScope } from "@erp/shared";
import { createEmptyDraftField, type DraftField } from "@/features/builder/draft";

export type ModelBlueprintId =
  "blank" | "master_data" | "document" | "ledger_entry" | "pipeline_task";

export interface ModelBlueprint {
  id: ModelBlueprintId;
  labelKey: string;
  descriptionKey: string;
  defaultScope: ModelScope;
  buildFields: () => DraftField[];
}

let blueprintKeyCounter = 0;

function nextBlueprintKey(prefix: string): string {
  blueprintKeyCounter += 1;
  return `bp_${prefix}_${blueprintKeyCounter}`;
}

function makeField(
  prefix: string,
  overrides: Partial<DraftField> & Pick<DraftField, "apiName" | "label" | "type">,
): DraftField {
  const base = createEmptyDraftField(nextBlueprintKey(prefix), overrides.type);
  return {
    ...base,
    ...overrides,
    apiNameTouched: true,
    decimalPrecision: overrides.decimalPrecision ?? 18,
    decimalScale: overrides.decimalScale ?? 2,
    selectOptions: overrides.selectOptions ?? base.selectOptions,
  };
}

export const MODEL_BLUEPRINTS: readonly ModelBlueprint[] = [
  {
    id: "blank",
    labelKey: "builder.blueprints.items.blank.label",
    descriptionKey: "builder.blueprints.items.blank.description",
    defaultScope: "company",
    buildFields: () => [],
  },
  {
    id: "master_data",
    labelKey: "builder.blueprints.items.master_data.label",
    descriptionKey: "builder.blueprints.items.master_data.description",
    defaultScope: "company",
    buildFields: () => [
      makeField("md", {
        apiName: "name",
        label: "Name",
        type: "text",
        required: true,
      }),
      makeField("md", {
        apiName: "code",
        label: "Code",
        type: "text",
        unique: true,
      }),
      makeField("md", {
        apiName: "email",
        label: "Email",
        type: "text",
        widget: "email",
      }),
      makeField("md", {
        apiName: "phone",
        label: "Phone",
        type: "text",
        widget: "phone",
      }),
      makeField("md", {
        apiName: "is_active",
        label: "Active",
        type: "boolean",
        widget: "switch",
        defaultValue: true,
      }),
      makeField("md", {
        apiName: "notes",
        label: "Notes",
        type: "text",
        widget: "textarea",
      }),
    ],
  },
  {
    id: "document",
    labelKey: "builder.blueprints.items.document.label",
    descriptionKey: "builder.blueprints.items.document.description",
    defaultScope: "company",
    buildFields: () => [
      makeField("doc", {
        apiName: "number",
        label: "Document Number",
        type: "text",
        required: true,
      }),
      makeField("doc", {
        apiName: "doc_date",
        label: "Document Date",
        type: "date",
      }),
      makeField("doc", {
        apiName: "status",
        label: "Status",
        type: "select",
        widget: "pills",
        defaultValue: "draft",
        selectOptions: [
          { value: "draft", label: "Draft", color: "secondary" },
          { value: "confirmed", label: "Confirmed", color: "info" },
          { value: "done", label: "Done", color: "success" },
          { value: "cancelled", label: "Cancelled", color: "destructive" },
        ],
      }),
      makeField("doc", {
        apiName: "subtotal",
        label: "Subtotal",
        type: "decimal",
        widget: "currency",
        decimalPrecision: 18,
        decimalScale: 2,
      }),
      makeField("doc", {
        apiName: "tax_amount",
        label: "Tax Amount",
        type: "decimal",
        widget: "currency",
        decimalPrecision: 18,
        decimalScale: 2,
      }),
      makeField("doc", {
        apiName: "total",
        label: "Total",
        type: "decimal",
        widget: "currency",
        decimalPrecision: 18,
        decimalScale: 2,
      }),
      makeField("doc", {
        apiName: "notes",
        label: "Notes",
        type: "text",
        widget: "textarea",
      }),
    ],
  },
  {
    id: "ledger_entry",
    labelKey: "builder.blueprints.items.ledger_entry.label",
    descriptionKey: "builder.blueprints.items.ledger_entry.description",
    defaultScope: "company",
    buildFields: () => [
      makeField("led", {
        apiName: "entry_number",
        label: "Entry Number",
        type: "text",
        required: true,
      }),
      makeField("led", {
        apiName: "entry_date",
        label: "Entry Date",
        type: "date",
        required: true,
      }),
      makeField("led", {
        apiName: "reference",
        label: "Reference",
        type: "text",
      }),
      makeField("led", {
        apiName: "debit",
        label: "Debit",
        type: "decimal",
        widget: "currency",
        decimalPrecision: 18,
        decimalScale: 2,
      }),
      makeField("led", {
        apiName: "credit",
        label: "Credit",
        type: "decimal",
        widget: "currency",
        decimalPrecision: 18,
        decimalScale: 2,
      }),
      makeField("led", {
        apiName: "status",
        label: "Status",
        type: "select",
        widget: "pills",
        defaultValue: "draft",
        selectOptions: [
          { value: "draft", label: "Draft", color: "secondary" },
          { value: "posted", label: "Posted", color: "success" },
        ],
      }),
    ],
  },
  {
    id: "pipeline_task",
    labelKey: "builder.blueprints.items.pipeline_task.label",
    descriptionKey: "builder.blueprints.items.pipeline_task.description",
    defaultScope: "company",
    buildFields: () => [
      makeField("task", {
        apiName: "title",
        label: "Title",
        type: "text",
        required: true,
      }),
      makeField("task", {
        apiName: "stage",
        label: "Stage",
        type: "select",
        widget: "pills",
        defaultValue: "todo",
        selectOptions: [
          { value: "todo", label: "To Do", color: "secondary" },
          { value: "in_progress", label: "In Progress", color: "info" },
          { value: "review", label: "Review", color: "warning" },
          { value: "done", label: "Done", color: "success" },
        ],
      }),
      makeField("task", {
        apiName: "priority",
        label: "Priority",
        type: "select",
        defaultValue: "medium",
        selectOptions: [
          { value: "low", label: "Low", color: "secondary" },
          { value: "medium", label: "Medium", color: "warning" },
          { value: "high", label: "High", color: "destructive" },
        ],
      }),
      makeField("task", {
        apiName: "due_date",
        label: "Due Date",
        type: "date",
      }),
      makeField("task", {
        apiName: "description",
        label: "Description",
        type: "text",
        widget: "textarea",
      }),
    ],
  },
];
