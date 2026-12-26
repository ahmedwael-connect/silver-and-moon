import { defineModel, field } from "@silvermoon/sdk";

export const purchaseOrderLineModel = defineModel("purchase_order_line", {
  label: "Purchase Order Lines",
  scope: "company",
  fields: {
    order_id: field.raw("many_to_one", {
      label: "Purchase Order",
      required: true,
      relation: {
        targetAppApiName: "purchase",
        targetModelApiName: "purchase_order",
        onDelete: "cascade",
      },
    }),
    product_id: field.raw("many_to_one", {
      label: "Product",
      required: true,
      relation: {
        targetAppApiName: "products",
        targetModelApiName: "product",
        onDelete: "restrict",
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
    description: field.raw("text", {
      label: "Description",
    }),
    uom_id: field.raw("many_to_one", {
      label: "Unit of Measure",
      relation: {
        targetAppApiName: "products",
        targetModelApiName: "uom",
        onDelete: "set_null",
      },
    }),
    tax_id: field.raw("many_to_one", {
      label: "Tax",
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "tax",
        onDelete: "set_null",
      },
    }),
    qty_ordered: field.raw("decimal", {
      label: "Quantity",
      required: true,
      config: {
        defaultValue: "1.0000",
        precision: 12,
        scale: 4,
      },
    }),
    qty_received: field.raw("decimal", {
      label: "Received",
      config: {
        defaultValue: "0.0000",
        precision: 12,
        scale: 4,
      },
    }),
    qty_billed: field.raw("decimal", {
      label: "Billed",
      config: {
        defaultValue: "0.0000",
        precision: 12,
        scale: 4,
      },
    }),
    unit_price: field.raw("decimal", {
      label: "Unit Price",
      required: true,
      config: {
        defaultValue: "0.0000",
        precision: 14,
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
    subtotal: field.raw("decimal", {
      label: "Subtotal",
      config: {
        currencyCode: "EGP",
        defaultValue: "0.00",
        precision: 16,
        scale: 2,
        widget: "currency",
        formula: "round(qty_ordered * unit_price * (1 - discount_pct / 100), 2)",
      },
    }),
    tax_amount: field.raw("decimal", {
      label: "Tax Amount",
      config: {
        currencyCode: "EGP",
        defaultValue: "0.00",
        precision: 16,
        scale: 2,
        widget: "currency",
      },
    }),
    line_total: field.raw("decimal", {
      label: "Line Total",
      config: {
        currencyCode: "EGP",
        defaultValue: "0.00",
        precision: 16,
        scale: 2,
        widget: "currency",
        formula: "round(subtotal + tax_amount, 2)",
      },
    }),
    date_planned: field.raw("date", {
      label: "Expected Date",
    }),
  },
  settings: {
    displayFieldApiName: "description",
    defaultColumnApiNames: [
      "order_id",
      "product_id",
      "description",
      "qty_ordered",
      "qty_received",
      "qty_billed",
      "unit_price",
      "discount_pct",
      "subtotal",
      "tax_amount",
      "line_total",
    ],
    softDelete: true,
  },
});
