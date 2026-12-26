import { defineModel, field } from "@silvermoon/sdk";

export const crmLostReasonModel = defineModel("crm_lost_reason", {
  label: "Lost Reasons",
  scope: "company",
  fields: {
    name: field.raw("text", {
      label: "Reason",
      required: true,
    }),
    code: field.raw("text", {
      label: "Code",
    }),
    is_active: field.raw("boolean", {
      label: "Active",
      config: {
        defaultValue: true,
        widget: "switch",
      },
    }),
  },
  settings: {
    displayFieldApiName: "name",
    defaultColumnApiNames: ["name", "code", "is_active"],
    softDelete: true,
  },
  indexes: [],
});
