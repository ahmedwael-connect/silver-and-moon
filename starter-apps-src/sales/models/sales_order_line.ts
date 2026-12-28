import { defineModel, field } from "@silvermoon/sdk";

export const salesOrderLineModel = defineModel("sales_order_line", {
  label: "Sales Order Lines",
  scope: "company",
  fields: {
    order_id: field.raw("many_to_one", {
      label: "Order",
      required: true,
      relation: {
        targetAppApiName: "sales",
        targetModelApiName: "sales_order",
        onDelete: "cascade",
      },
    }),
    description: field.raw("text", {
      label: "Description",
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
        currencyCode: "EGP",
        precision: 12,
        scale: 2,
        widget: "currency",
      },
    }),
    line_total: field.raw("decimal", {
      label: "Line Total",
      config: {
        currencyCode: "EGP",
        defaultValue: "0.00",
        precision: 14,
        scale: 2,
        widget: "currency",
        formula: "round(quantity * unit_price * (1 - discount_pct / 100), 2)",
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
    uom_id: field.raw("many_to_one", {
      label: "Unit of Measure",
      relation: {
        targetAppApiName: "products",
        targetModelApiName: "uom",
        onDelete: "set_null",
      },
    }),
    qty_delivered: field.raw("decimal", {
      label: "Delivered Qty",
      config: {
        defaultValue: "0.0000",
        precision: 12,
        scale: 4,
      },
    }),
    qty_invoiced: field.raw("decimal", {
      label: "Invoiced Qty",
      config: {
        defaultValue: "0.0000",
        precision: 12,
        scale: 4,
      },
    }),
    discount_pct: field.raw("decimal", {
      label: "Discount (%)",
      config: {
        defaultValue: "0.00",
        precision: 6,
        scale: 2,
        widget: "percentage",
      },
    }),
  },
  settings: {
    displayFieldApiName: "description",
    defaultColumnApiNames: ["description", "quantity", "unit_price", "line_total"],
    softDelete: true,
  },
});
