import { defineModel, field } from "@silvermoon/sdk";

export const productAttributeValueModel = defineModel("product_attribute_value", {
  label: "Attribute Values",
  scope: "shared",
  fields: {
    attribute_id: field.raw("many_to_one", {
      label: "Attribute",
      required: true,
      relation: {
        targetAppApiName: "products",
        targetModelApiName: "product_attribute",
        onDelete: "cascade",
      },
    }),
    name: field.raw("text", {
      label: "Value Name",
      required: true,
    }),
    color_hex: field.raw("text", {
      label: "Color Hex",
    }),
    default_price_extra: field.raw("decimal", {
      label: "Default Price Extra",
      config: {
        precision: 12,
        scale: 2,
        defaultValue: "0.00",
      },
    }),
  },
  settings: {
    displayFieldApiName: "name",
    defaultColumnApiNames: ["attribute_id", "name", "color_hex", "default_price_extra"],
    softDelete: true,
  },
});
