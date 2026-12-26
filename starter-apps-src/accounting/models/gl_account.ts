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
    parent_account_id: field.raw("many_to_one", {
      label: "Parent Account",
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "gl_account",
        onDelete: "set_null",
      },
    }),
    account_subtype: field.raw("select", {
      label: "Account Subtype",
      config: {
        options: [
          { color: "info", label: "Receivable", value: "asset_receivable" },
          { color: "success", label: "Bank and Cash", value: "asset_cash" },
          { color: "info", label: "Current Assets", value: "asset_current" },
          { color: "secondary", label: "Non-current Assets", value: "asset_non_current" },
          { color: "secondary", label: "Fixed Assets", value: "asset_fixed" },
          { color: "warning", label: "Payable", value: "liability_payable" },
          { color: "warning", label: "Current Liabilities", value: "liability_current" },
          { color: "default", label: "Non-current Liabilities", value: "liability_non_current" },
          { color: "secondary", label: "Equity", value: "equity" },
          { color: "success", label: "Income", value: "income" },
          { color: "success", label: "Other Income", value: "income_other" },
          { color: "destructive", label: "Expenses", value: "expense" },
          { color: "destructive", label: "Cost of Revenue", value: "expense_cogs" },
          { color: "destructive", label: "Depreciation", value: "expense_depreciation" },
        ],
        widget: "badge",
      },
    }),
    reconcilable: field.raw("boolean", {
      label: "Allow Reconciliation",
      config: {
        defaultValue: false,
        widget: "switch",
      },
    }),
    currency_code: field.raw("text", {
      label: "Currency Code",
      config: {
        defaultValue: "EGP",
      },
    }),
    deprecated: field.raw("boolean", {
      label: "Deprecated",
      config: {
        defaultValue: false,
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
