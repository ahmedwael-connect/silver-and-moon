import { defineModel, field } from "@silvermoon/sdk";

export const paymentModel = defineModel("payment", {
  label: "Payments",
  scope: "company",
  fields: {
    payment_number: field.raw("text", {
      label: "Payment Number",
      config: {
        sequenceName: "payment_seq",
        sequenceReadonly: true,
      },
    }),
    invoice_id: field.raw("many_to_one", {
      label: "Invoice",
      required: true,
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "invoice",
        onDelete: "restrict",
      },
    }),
    payment_date: field.raw("date", {
      label: "Payment Date",
      required: true,
    }),
    amount: field.raw("decimal", {
      label: "Amount",
      required: true,
      config: {
        currencyCode: "EGP",
        precision: 14,
        scale: 2,
        widget: "currency",
      },
    }),
    method: field.raw("select", {
      label: "Payment Method",
      required: true,
      config: {
        options: [
          {
            color: "success",
            label: "Cash",
            value: "cash",
          },
          {
            color: "info",
            label: "Bank Transfer",
            value: "bank_transfer",
          },
          {
            color: "secondary",
            label: "Card",
            value: "card",
          },
          {
            color: "warning",
            label: "Check",
            value: "check",
          },
        ],
        widget: "pills",
      },
    }),
    reference: field.raw("text", {
      label: "Reference",
    }),
    proof_file: field.raw("file", {
      label: "Payment Proof",
    }),
  },
  settings: {
    displayFieldApiName: "payment_number",
    displayTemplate: "{payment_number} — {method}",
    defaultColumnApiNames: ["payment_number", "invoice_id", "payment_date", "amount", "method"],
    softDelete: true,
  },
});
