import { defineModel, field } from "@silvermoon/sdk";

export const posPaymentModel = defineModel("pos_payment", {
  label: "POS Payments",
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
    session_id: field.raw("many_to_one", {
      label: "POS Session",
      relation: {
        targetAppApiName: "pos",
        targetModelApiName: "pos_session",
        onDelete: "set_null",
      },
    }),
    payment_method_id: field.raw("many_to_one", {
      label: "Payment Method",
      relation: {
        targetAppApiName: "pos",
        targetModelApiName: "pos_payment_method",
        onDelete: "set_null",
      },
    }),
    payment_type: field.raw("select", {
      label: "Payment Type",
      required: true,
      config: {
        defaultValue: "cash",
        options: [
          { label: "Cash", value: "cash", color: "success" },
          { label: "Card", value: "card", color: "info" },
          { label: "Bank", value: "bank", color: "secondary" },
          { label: "Wallet", value: "wallet", color: "warning" },
        ],
        widget: "select",
      },
    }),
    amount: field.raw("decimal", {
      label: "Amount",
      required: true,
      config: {
        defaultValue: "0.00",
        precision: 14,
        scale: 2,
        currencyCode: "EGP",
        widget: "currency",
      },
    }),
    payment_date: field.raw("datetime", {
      label: "Payment Date",
    }),
    reference: field.raw("text", {
      label: "Reference",
    }),
  },
  settings: {
    displayFieldApiName: "payment_type",
    defaultColumnApiNames: [
      "order_id",
      "session_id",
      "payment_type",
      "amount",
      "payment_date",
      "reference",
    ],
    softDelete: true,
  },
});
