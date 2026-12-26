import { defineModel, field } from "@silvermoon/sdk";

export const posCategoryModel = defineModel("pos_category", {
  label: "POS Categories",
  scope: "company",
  fields: {
    name: field.raw("text", {
      label: "Category Name",
      required: true,
    }),
    sequence: field.raw("number", {
      label: "Sequence",
      config: {
        defaultValue: 10,
      },
    }),
    parent_id: field.raw("many_to_one", {
      label: "Parent Category",
      relation: {
        targetAppApiName: "pos",
        targetModelApiName: "pos_category",
        onDelete: "set_null",
      },
    }),
    color: field.raw("select", {
      label: "Color",
      config: {
        defaultValue: "default",
        options: [
          { label: "Default", value: "default", color: "default" },
          { label: "Success", value: "success", color: "success" },
          { label: "Warning", value: "warning", color: "warning" },
          { label: "Info", value: "info", color: "info" },
          { label: "Destructive", value: "destructive", color: "destructive" },
          { label: "Secondary", value: "secondary", color: "secondary" },
        ],
        widget: "select",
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
    defaultColumnApiNames: ["name", "parent_id", "sequence", "color", "is_active"],
    softDelete: true,
  },
});
