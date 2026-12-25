import { defineModel, field } from "@silvermoon/sdk";

export const glAccountModel = defineModel("gl_account", {
  label: "GL Accounts",
  scope: "company",
  fields: {
    code: field.raw("text", {
      label: "Account Code",
      required: true,
      unique: true,
    }),
    name: field.raw("text", {
      label: "Account Name",
      required: true,
    }),
    account_type: field.raw("select", {
      label: "Account Type",
      required: true,
      config: {
        options: [
          {
            color: "info",
            label: "Asset",
            value: "asset",
          },
          {
            color: "warning",
            label: "Liability",
            value: "liability",
          },
          {
            color: "secondary",
            label: "Equity",
            value: "equity",
          },
          {
            color: "success",
            label: "Revenue",
            value: "revenue",
          },
          {
            color: "destructive",
            label: "Expense",
            value: "expense",
          },
        ],
        widget: "pills",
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
    displayTemplate: "{code} — {name}",
    defaultColumnApiNames: ["code", "name", "account_type", "is_active"],
    softDelete: true,
    statButtons: [
      {
        appApiName: "accounting",
        modelApiName: "journal_line",
        filterFieldApiName: "account_id",
        label: "Journal Lines",
        icon: "list",
        position: 1,
      },
    ],
  },
});
