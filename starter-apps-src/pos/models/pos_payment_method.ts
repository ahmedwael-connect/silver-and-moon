import { defineModel, field } from "@silvermoon/sdk";

export const posPaymentMethodModel = defineModel("pos_payment_method", {
  label: "POS Payment Methods",
  scope: "company",
  fields: {
    name: field.raw("text", {
      label: "Method Name",
      required: true,
    }),
    code: field.raw("select", {
      label: "Code",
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
    journal_id: field.raw("many_to_one", {
      label: "Journal",
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "journal",
        onDelete: "set_null",
      },
    }),
    receivable_account_id: field.raw("many_to_one", {
      label: "Receivable Account",
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "gl_account",
        onDelete: "set_null",
      },
    }),
    is_cash_count: field.raw("boolean", {
      label: "Cash Control",
      config: {
        defaultValue: false,
        widget: "switch",
      },
    }),
    is_active: field.raw("boolean", {
      label: "Active",
      config: {
        defaultValue: true,
        widget: "switch",
      },
    }),
  },
  settings: {
    displayFieldApiName: "name",
    defaultColumnApiNames: ["name", "code", "journal_id", "is_cash_count", "is_active"],
    softDelete: true,
  },
});
