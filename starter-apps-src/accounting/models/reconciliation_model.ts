import { defineModel, field } from "@silvermoon/sdk";

export const reconciliationModel = defineModel("reconciliation_model", {
  label: "Reconciliation Models",
  scope: "company",
  fields: {
    name: field.raw("text", {
      label: "Model Name",
      required: true,
      unique: true,
    }),
    rule_type: field.raw("select", {
      label: "Rule Type",
      config: {
        defaultValue: "writeoff_button",
        options: [
          {
            color: "info",
            label: "Write-Off Button",
            value: "writeoff_button",
          },
          {
            color: "success",
            label: "Invoice Matching",
            value: "invoice_matching",
          },
        ],
        widget: "pills",
      },
    }),
    match_label_contains: field.raw("text", {
      label: "Label Contains",
    }),
    account_id: field.raw("many_to_one", {
      label: "Counterpart Account",
      required: true,
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "gl_account",
        onDelete: "restrict",
      },
    }),
    tax_id: field.raw("many_to_one", {
      label: "Tax",
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "tax",
        onDelete: "set_null",
      },
    }),
    active: field.raw("boolean", {
      label: "Active",
      config: {
        defaultValue: true,
        widget: "switch",
      },
    }),
  },
  settings: {
    displayFieldApiName: "name",
    defaultColumnApiNames: ["name", "rule_type", "match_label_contains", "account_id", "active"],
    softDelete: true,
  },
});
