import { defineModel, field } from "@silvermoon/sdk";

export const taxModel = defineModel("tax", {
  label: "Taxes",
  scope: "company",
  fields: {
    name: field.raw("text", {
      label: "Tax Name",
      required: true,
    }),
    tax_type: field.raw("select", {
      label: "Tax Type",
      config: {
        defaultValue: "sales",
        options: [
          {
            color: "success",
            label: "Sales",
            value: "sales",
          },
          {
            color: "warning",
            label: "Purchase",
            value: "purchase",
          },
          {
            color: "default",
            label: "None",
            value: "none",
          },
        ],
        widget: "badge",
      },
    }),
    amount_type: field.raw("select", {
      label: "Amount Type",
      config: {
        defaultValue: "percent",
        options: [
          {
            color: "info",
            label: "Percentage",
            value: "percent",
          },
          {
            color: "secondary",
            label: "Fixed",
            value: "fixed",
          },
        ],
        widget: "pills",
      },
    }),
    amount: field.raw("decimal", {
      label: "Amount",
      required: true,
      config: {
        defaultValue: "0.0000",
        precision: 10,
        scale: 4,
      },
    }),
    price_include: field.raw("boolean", {
      label: "Included in Price",
      config: {
        defaultValue: false,
        widget: "switch",
      },
    }),
    tax_group_id: field.raw("many_to_one", {
      label: "Tax Group",
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "tax_group",
        onDelete: "set_null",
      },
    }),
    tax_account_id: field.raw("many_to_one", {
      label: "Tax Account",
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "gl_account",
        onDelete: "set_null",
      },
    }),
    refund_account_id: field.raw("many_to_one", {
      label: "Refund Account",
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "gl_account",
        onDelete: "set_null",
      },
    }),
    cash_basis: field.raw("boolean", {
      label: "Cash Basis",
      config: {
        defaultValue: false,
        widget: "switch",
      },
    }),
    active: field.raw("boolean", {
      label: "Active",
      config: {
        defaultValue: true,
        widget: "switch",
      },
    }),
  },
  settings: {
    displayFieldApiName: "name",
    defaultColumnApiNames: [
      "name",
      "tax_type",
      "amount_type",
      "amount",
      "price_include",
      "tax_group_id",
      "active",
    ],
    softDelete: true,
  },
});
