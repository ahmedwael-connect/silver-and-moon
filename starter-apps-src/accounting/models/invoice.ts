import { defineModel, field } from "@silvermoon/sdk";

export const invoiceModel = defineModel("invoice", {
  label: "Invoices",
  scope: "company",
  fields: {
    invoice_number: field.raw("text", {
      label: "Invoice Number",
      config: {
        sequenceName: "invoice_seq",
        sequenceReadonly: true,
      },
    }),
    customer_id: field.raw("many_to_one", {
      label: "Customer",
      required: true,
      relation: {
        targetAppApiName: "contacts",
        targetModelApiName: "contact",
        onDelete: "restrict",
      },
    }),
    account_id: field.raw("many_to_one", {
      label: "Account",
      relation: {
        targetAppApiName: "contacts",
        targetModelApiName: "company_account",
        onDelete: "set_null",
      },
    }),
    sales_order_id: field.raw("many_to_one", {
      label: "Sales Order",
      relation: {
        targetAppApiName: "sales",
        targetModelApiName: "sales_order",
        onDelete: "set_null",
      },
    }),
    invoice_date: field.raw("date", {
      label: "Invoice Date",
      required: true,
    }),
    due_date: field.raw("date", {
      label: "Due Date",
      required: true,
    }),
    status: field.raw("select", {
      label: "Status",
      required: true,
      config: {
        options: [
          {
            color: "default",
            label: "Draft",
            value: "draft",
          },
          {
            color: "info",
            label: "Posted",
            value: "posted",
          },
          {
            color: "success",
            label: "Paid",
            value: "paid",
          },
          {
            color: "success",
            label: "Void",
            value: "void",
          },
        ],
        widget: "badge",
      },
    }),
    subtotal: field.raw("decimal", {
      label: "Subtotal",
      required: true,
      config: {
        currencyCode: "EGP",
        defaultValue: "0.00",
        precision: 14,
        scale: 2,
        widget: "currency",
      },
    }),
    tax_rate: field.raw("decimal", {
      label: "Tax Rate (%)",
      config: {
        defaultValue: "14.00",
        precision: 5,
        scale: 2,
        widget: "percentage",
      },
    }),
    tax_amount: field.raw("decimal", {
      label: "Tax Amount",
      config: {
        currencyCode: "EGP",
        defaultValue: "0.00",
        precision: 14,
        scale: 2,
        widget: "currency",
        formula: "round(subtotal * (tax_rate / 100), 2)",
      },
    }),
    total: field.raw("decimal", {
      label: "Total",
      config: {
        currencyCode: "EGP",
        defaultValue: "0.00",
        precision: 14,
        scale: 2,
        widget: "currency",
        formula: "round(subtotal + tax_amount, 2)",
      },
    }),
    amount_paid: field.raw("decimal", {
      label: "Amount Paid",
      config: {
        currencyCode: "EGP",
        defaultValue: "0.00",
        precision: 14,
        scale: 2,
        widget: "currency",
      },
    }),
    balance_due: field.raw("decimal", {
      label: "Balance Due",
      config: {
        currencyCode: "EGP",
        defaultValue: "0.00",
        precision: 14,
        scale: 2,
        widget: "currency",
        formula: "round(total - amount_paid, 2)",
      },
    }),
    notes: field.raw("text", {
      label: "Notes",
    }),
    receipt_pdf: field.raw("file", {
      label: "Signed Receipt",
    }),
  },
  settings: {
    displayFieldApiName: "invoice_number",
    displayTemplate: "{invoice_number} — {status}",
    defaultColumnApiNames: [
      "invoice_number",
      "customer_id",
      "invoice_date",
      "due_date",
      "status",
      "total",
      "balance_due",
    ],
    softDelete: true,
    statButtons: [
      {
        appApiName: "accounting",
        modelApiName: "payment",
        filterFieldApiName: "invoice_id",
        label: "Payments",
        icon: "credit-card",
        position: 1,
      },
    ],
  },
  indexes: [
    {
      name: "ix_invoice_status_date",
      fieldApiNames: ["status", "invoice_date"],
      isUnique: false,
    },
  ],
});
