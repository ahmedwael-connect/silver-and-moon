import { defineModel, field } from "@silvermoon/sdk";

export const posOrderLineModel = defineModel("pos_order_line", {
  label: "POS Order Lines",
  scope: "company",
  fields: {
    order_id: field.raw("many_to_one", {
      label: "Order",
      required: true,
      relation: {
        targetAppApiName: "pos",
        targetModelApiName: "pos_order",
        onDelete: "cascade",
      },
    }),
    product_id: field.raw("many_to_one", {
      label: "Product",
      relation: {
        targetAppApiName: "sales",
        targetModelApiName: "product",
        onDelete: "set_null",
      },
    }),
    catalog_product_id: field.raw("many_to_one", {
      label: "Catalog Product",
      relation: {
        targetAppApiName: "products",
        targetModelApiName: "product",
        onDelete: "set_null",
      },
    }),
    variant_id: field.raw("many_to_one", {
      label: "Product Variant",
      relation: {
        targetAppApiName: "products",
        targetModelApiName: "product_variant",
        onDelete: "set_null",
      },
    }),
    pos_category_id: field.raw("many_to_one", {
      label: "POS Category",
      relation: {
        targetAppApiName: "pos",
        targetModelApiName: "pos_category",
        onDelete: "set_null",
      },
    }),
    description: field.raw("text", {
      label: "Item",
      required: true,
    }),
    quantity: field.raw("number", {
      label: "Quantity",
      required: true,
      config: {
        defaultValue: 1,
      },
    }),
    unit_price: field.raw("decimal", {
      label: "Unit Price",
      required: true,
      config: {
        defaultValue: "0.00",
        precision: 12,
        scale: 2,
        currencyCode: "EGP",
        widget: "currency",
      },
    }),
    discount_pct: field.raw("decimal", {
      label: "Discount (%)",
      config: {
        defaultValue: "0.00",
        precision: 5,
        scale: 2,
        widget: "percentage",
      },
    }),
    line_total: field.raw("decimal", {
      label: "Line Total",
      config: {
        defaultValue: "0.00",
        precision: 14,
        scale: 2,
        currencyCode: "EGP",
        widget: "currency",
        formula: "round(quantity * unit_price * (1 - discount_pct / 100), 2)",
      },
    }),
  },
  settings: {
    displayFieldApiName: "description",
    defaultColumnApiNames: ["description", "quantity", "unit_price", "discount_pct", "line_total"],
    softDelete: true,
  },
});
