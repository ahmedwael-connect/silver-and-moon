import { defineModel, field } from "@silvermoon/sdk";

export const uomCategoryModel = defineModel("uom_category", {
  label: "UoM Categories",
  scope: "shared",
  fields: {
    name: field.raw("text", {
      label: "Category Name",
      required: true,
      unique: true,
    }),
  },
  settings: {
    displayFieldApiName: "name",
    defaultColumnApiNames: ["name"],
    softDelete: true,
  },
});
