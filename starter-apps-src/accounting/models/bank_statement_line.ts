import { defineModel, field } from "@silvermoon/sdk";

export const bankStatementLineModel = defineModel("bank_statement_line", {
  label: "Bank Statement Lines",
  scope: "company",
  fields: {
    statement_id: field.raw("many_to_one", {
      label: "Bank Statement",
      required: true,
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "bank_statement",
        onDelete: "cascade",
      },
    }),
    date: field.raw("date", {
      label: "Date",
    }),
    payment_ref: field.raw("text", {
      label: "Payment Reference",
      required: true,
    }),
    partner_id: field.raw("many_to_one", {
      label: "Partner",
      relation: {
        targetAppApiName: "contacts",
        targetModelApiName: "partner",
        onDelete: "set_null",
      },
    }),
    amount: field.raw("decimal", {
      label: "Amount",
      required: true,
      config: {
        currencyCode: "EGP",
        precision: 12,
        scale: 2,
        widget: "currency",
      },
    }),
    is_reconciled: field.raw("boolean", {
      label: "Reconciled",
      config: {
        defaultValue: false,
        widget: "switch",
      },
    }),
    matched_invoice_id: field.raw("many_to_one", {
      label: "Matched Invoice",
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "invoice",
        onDelete: "set_null",
      },
    }),
    matched_journal_entry_id: field.raw("many_to_one", {
      label: "Matched Journal Entry",
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "journal_entry",
        onDelete: "set_null",
      },
    }),
  },
  settings: {
    displayFieldApiName: "payment_ref",
    defaultColumnApiNames: [
      "statement_id",
      "date",
      "payment_ref",
      "partner_id",
      "amount",
      "is_reconciled",
      "matched_invoice_id",
    ],
    softDelete: true,
  },
});
