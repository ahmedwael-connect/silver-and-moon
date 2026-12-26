import { extendModel, field } from "@silvermoon/sdk";

export const productCategoryAccountingExtension = extendModel("products.product_category", {
  fields: {
    income_account_id: field.raw("many_to_one", {
      label: "Income Account",
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "gl_account",
        onDelete: "set_null",
      },
    }),
    expense_account_id: field.raw("many_to_one", {
      label: "Expense Account",
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "gl_account",
        onDelete: "set_null",
      },
    }),
    stock_valuation_account_id: field.raw("many_to_one", {
      label: "Stock Valuation Account",
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "gl_account",
        onDelete: "set_null",
      },
    }),
    stock_input_account_id: field.raw("many_to_one", {
      label: "Stock Input Account",
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "gl_account",
        onDelete: "set_null",
      },
    }),
    stock_output_account_id: field.raw("many_to_one", {
      label: "Stock Output Account",
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "gl_account",
        onDelete: "set_null",
      },
    }),
  },
  formLayoutPatches: [
    {
      op: "append_section",
      section: {
        id: "accounting_accounts",
        title: "Accounting Accounts",
        fields: [
          "income_account_id",
          "expense_account_id",
          "stock_valuation_account_id",
          "stock_input_account_id",
          "stock_output_account_id",
        ],
      },
    },
  ],
});

export const partnerAccountingExtension = extendModel("contacts.partner", {
  fields: {
    property_account_receivable_id: field.raw("many_to_one", {
      label: "Account Receivable",
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "gl_account",
        onDelete: "set_null",
      },
    }),
    property_account_payable_id: field.raw("many_to_one", {
      label: "Account Payable",
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "gl_account",
        onDelete: "set_null",
      },
    }),
    property_payment_term_id: field.raw("many_to_one", {
      label: "Payment Term",
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "payment_term",
        onDelete: "set_null",
      },
    }),
    property_fiscal_position_id: field.raw("many_to_one", {
      label: "Fiscal Position",
      relation: {
        targetAppApiName: "accounting",
        targetModelApiName: "fiscal_position",
        onDelete: "set_null",
      },
    }),
  },
  formLayoutPatches: [
    {
      op: "append_section",
      section: {
        id: "partner_accounting",
        title: "Accounting",
        fields: [
          "property_account_receivable_id",
          "property_account_payable_id",
          "property_payment_term_id",
          "property_fiscal_position_id",
        ],
      },
    },
  ],
});

export const extensions = [productCategoryAccountingExtension, partnerAccountingExtension];
