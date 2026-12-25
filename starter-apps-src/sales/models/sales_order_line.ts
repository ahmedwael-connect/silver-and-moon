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
        formula: "round(quantity * unit_price, 2)",
      },
    }),
  },
  settings: {
    displayFieldApiName: "description",
    defaultColumnApiNames: ["description", "quantity", "unit_price", "line_total"],
    softDelete: true,
  },
});
