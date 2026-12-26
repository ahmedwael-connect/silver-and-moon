import { defineModel, field } from "@silvermoon/sdk";

export const productVariantModel = defineModel("product_variant", {
  label: "Product Variants",
  scope: "company",
  fields: {
    product_id: field.raw("many_to_one", {
      label: "Product Template",
      required: true,
      relation: {
        targetAppApiName: "products",
        targetModelApiName: "product",
        onDelete: "cascade",
      },
    }),
    sku: field.raw("text", {
      label: "SKU",
      required: true,
      unique: true,
    }),
    barcode: field.raw("text", {
      label: "Barcode",
    }),
    variant_name: field.raw("text", {
      label: "Variant Name",
      required: true,
    }),
    attribute_value_ids: field.raw("many_to_many", {
      label: "Attribute Values",
      relation: {
        targetAppApiName: "products",
        targetModelApiName: "product_attribute_value",
        onDelete: "cascade",
      },
    }),
    price_extra: field.raw("decimal", {
      label: "Price Extra",
      config: {
        precision: 12,
        scale: 2,
        defaultValue: "0.00",
        widget: "currency",
      },
    }),
    effective_price: field.raw("decimal", {
      label: "Effective Price",
      config: {
        precision: 12,
        scale: 2,
        widget: "currency",
      },
    }),
    standard_cost: field.raw("decimal", {
      label: "Cost",
      config: {
        precision: 12,
        scale: 2,
        defaultValue: "0.00",
        widget: "currency",
      },
    }),
    is_default: field.raw("boolean", {
      label: "Is Default",
      config: {
        defaultValue: false,
        widget: "switch",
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
    displayFieldApiName: "variant_name",
    displayTemplate: "[{sku}] {variant_name}",
    defaultColumnApiNames: [
      "product_id",
      "sku",
      "variant_name",
      "price_extra",
      "effective_price",
      "is_default",
      "active",
    ],
    softDelete: true,
  },
  indexes: [
    {
      name: "ix_product_variant_product",
      fieldApiNames: ["product_id", "active"],
      isUnique: false,
    },
  ],
});
