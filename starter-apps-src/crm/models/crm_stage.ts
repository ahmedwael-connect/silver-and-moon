import { defineModel, field } from "@silvermoon/sdk";

export const crmStageModel = defineModel("crm_stage", {
  label: "Pipeline Stages",
  scope: "company",
  fields: {
    name: field.raw("text", {
      label: "Stage Name",
      required: true,
    }),
    sequence: field.raw("number", {
      label: "Sequence",
      config: {
        defaultValue: 10,
      },
    }),
    probability: field.raw("decimal", {
      label: "Default Probability (%)",
      config: {
        defaultValue: "10.00",
        precision: 5,
        scale: 2,
        widget: "percentage",
      },
    }),
    is_won: field.raw("boolean", {
      label: "Won Stage",
      config: {
        defaultValue: false,
        widget: "switch",
      },
    }),
    fold: field.raw("boolean", {
      label: "Folded in Kanban",
      config: {
        defaultValue: false,
        widget: "switch",
      },
    }),
    sales_team_id: field.raw("many_to_one", {
      label: "Sales Team",
      relation: {
        targetAppApiName: "sales",
        targetModelApiName: "sales_team",
        onDelete: "set_null",
      },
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
    defaultColumnApiNames: ["name", "sequence", "probability", "is_won", "fold", "is_active"],
    softDelete: true,
  },
  indexes: [
    {
      name: "ix_crm_stage_sequence",
      fieldApiNames: ["sequence", "is_active"],
      isUnique: false,
    },
  ],
});
