import { defineModel, field } from "@silvermoon/sdk";

export const productPackagingModel = defineModel("product_packaging", {
  label: "Product Packagings",
  scope: "company",
  fields: {
    product_id: field.raw("many_to_one", {
      label: "Product",
      required: true,
      relation: {
        targetAppApiName: "products",
        targetModelApiName: "product",
        onDelete: "cascade",
      },
    }),
    name: field.raw("text", {
      label: "Packaging Name",
      required: true,
    }),
    qty: field.raw("decimal", {
      label: "Contained Quantity",
      required: true,
      config: {
        precision: 12,
        scale: 4,
      },
    }),
    barcode: field.raw("text", {
      label: "Barcode",
    }),
    sales_enabled: field.raw("boolean", {
      label: "Sales",
      config: {
        defaultValue: true,
        widget: "switch",
      },
    }),
    purchase_enabled: field.raw("boolean", {
      label: "Purchase",
      config: {
        defaultValue: true,
        widget: "switch",
      },
    }),
  },
  settings: {
    displayFieldApiName: "name",
    defaultColumnApiNames: [
      "product_id",
      "name",
      "qty",
      "barcode",
      "sales_enabled",
      "purchase_enabled",
    ],
    softDelete: true,
  },
});
