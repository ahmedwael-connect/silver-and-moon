import { defineModel, field } from "@silvermoon/sdk";

export const invoiceLineModel = defineModel("invoice_line", {
  label: "Invoice Lines",
  scope: "company",
  fields: {
    invoice_id: field.raw("many_to_one", {
      label: "Invoice",
      required: true,
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "invoice",
        onDelete: "cascade",
      },
    }),
    product_id: field.raw("many_to_one", {
      label: "Product",
      relation: {
        targetAppApiName: "products",
        targetModelApiName: "product",
        onDelete: "set_null",
      },
    }),
    description: field.raw("text", {
      label: "Description",
      required: true,
    }),
    account_id: field.raw("many_to_one", {
      label: "Account",
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "gl_account",
        onDelete: "set_null",
      },
    }),
    quantity: field.raw("decimal", {
      label: "Quantity",
      config: {
        defaultValue: "1.0000",
        precision: 12,
        scale: 4,
      },
    }),
    unit_price: field.raw("decimal", {
      label: "Unit Price",
      config: {
        currencyCode: "EGP",
        defaultValue: "0.00",
        precision: 12,
        scale: 2,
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
    tax_id: field.raw("many_to_one", {
      label: "Tax",
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "tax",
        onDelete: "set_null",
      },
    }),
    subtotal: field.raw("decimal", {
      label: "Subtotal",
      config: {
        currencyCode: "EGP",
        defaultValue: "0.00",
        precision: 12,
        scale: 2,
        widget: "currency",
      },
    }),
  },
  settings: {
    displayFieldApiName: "description",
    defaultColumnApiNames: [
      "invoice_id",
      "product_id",
      "description",
      "quantity",
      "unit_price",
      "discount_pct",
      "tax_id",
      "subtotal",
    ],
    softDelete: true,
  },
});
