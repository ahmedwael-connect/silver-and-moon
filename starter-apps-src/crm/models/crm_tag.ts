import { defineModel, field } from "@silvermoon/sdk";

export const crmTagModel = defineModel("crm_tag", {
  label: "CRM Tags",
  scope: "company",
  fields: {
    name: field.raw("text", {
      label: "Tag Name",
      required: true,
    }),
    color: field.raw("select", {
      label: "Color",
      config: {
        defaultValue: "default",
        options: [
          { color: "default", label: "Default", value: "default" },
          { color: "success", label: "Success", value: "success" },
          { color: "warning", label: "Warning", value: "warning" },
          { color: "info", label: "Info", value: "info" },
          { color: "destructive", label: "Destructive", value: "destructive" },
          { color: "secondary", label: "Secondary", value: "secondary" },
        ],
        widget: "badge",
      },
    }),
  },
  settings: {
    displayFieldApiName: "name",
    defaultColumnApiNames: ["name", "color"],
    softDelete: true,
  },
  indexes: [],
});
