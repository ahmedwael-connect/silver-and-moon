import { defineModel, field } from "@silvermoon/sdk";

export const productAttributeModel = defineModel("product_attribute", {
  label: "Product Attributes",
  scope: "shared",
  fields: {
    name: field.raw("text", {
      label: "Attribute Name",
      required: true,
      unique: true,
    }),
    display_type: field.raw("select", {
      label: "Display Type",
      required: true,
      config: {
        defaultValue: "pills",
        options: [
          {
            label: "Pills",
            value: "pills",
            color: "info",
          },
          {
            label: "Select",
            value: "select",
            color: "secondary",
          },
          {
            label: "Color",
            value: "color",
            color: "warning",
          },
        ],
        widget: "pills",
      },
    }),
  },
  settings: {
    displayFieldApiName: "name",
    defaultColumnApiNames: ["name", "display_type"],
    softDelete: true,
  },
});
