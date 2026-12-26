import { customView, defineApp } from "@silvermoon/sdk";
import { glAccountModel } from "./models/gl_account.js";
import { journalEntryModel } from "./models/journal_entry.js";
import { journalLineModel } from "./models/journal_line.js";
import { invoiceModel } from "./models/invoice.js";
import { paymentModel } from "./models/payment.js";
import { journalModel } from "./models/journal.js";
import { taxGroupModel } from "./models/tax_group.js";
import { taxModel } from "./models/tax.js";
import { fiscalPositionModel } from "./models/fiscal_position.js";
import { fiscalPositionTaxMapModel } from "./models/fiscal_position_tax_map.js";
import { fiscalPositionAccountMapModel } from "./models/fiscal_position_account_map.js";
import { paymentTermModel } from "./models/payment_term.js";
import { paymentTermLineModel } from "./models/payment_term_line.js";
import { invoiceLineModel } from "./models/invoice_line.js";
import { bankStatementModel } from "./models/bank_statement.js";
import { bankStatementLineModel } from "./models/bank_statement_line.js";
import { reconciliationModel } from "./models/reconciliation_model.js";
import { extensions } from "./extensions.js";
import { workflows } from "./workflows.js";
import { scripts } from "./scripts.js";
import { actions } from "./actions.js";
import { dashboards } from "./dashboards.js";
import { printTemplates } from "./reports.js";
import { sequences, rules, wizards, permissions, savedViews, menus } from "./extra.js";
import { coaTreeCss, coaTreeHtml, coaTreeTsx } from "./views/coa_tree_source.js";
import {
  bankReconciliationCss,
  bankReconciliationHtml,
  bankReconciliationTsx,
} from "./views/bank_reconciliation_source.js";

const customViews = [
  customView({
    apiName: "coa_tree",
    label: "Chart of Accounts Tree",
    description:
      "Interactive hierarchical Chart of Accounts tree view with search, type filter, expand/collapse, and rolled-up balances.",
    icon: "FolderTree",
    sourceHtml: coaTreeHtml,
    sourceCss: coaTreeCss,
    sourceTs: coaTreeTsx,
    allowedRoles: [],
    fullScreen: false,
    mountMode: "model_view",
    targetModelApiName: "gl_account",
    targetViewType: null,
    enabled: true,
  }),
  customView({
    apiName: "bank_reconciliation",
    label: "Bank Reconciliation",
    description:
      "Split-pane bank reconciliation workbench matching statement lines against invoices or write-off reconciliation models.",
    icon: "Scale",
    sourceHtml: bankReconciliationHtml,
    sourceCss: bankReconciliationCss,
    sourceTs: bankReconciliationTsx,
    allowedRoles: [],
    fullScreen: false,
    mountMode: "page",
    targetModelApiName: null,
    targetViewType: null,
    enabled: true,
  }),
];

export default defineApp({
  formatVersion: 2,
  apiName: "accounting",
  label: "Accounting",
  version: "2.4.0",
  sdkVersion: "2.0",
  minPlatformVersion: "2.4.0",
  description:
    "Official double-entry Accounting starter app with hierarchical Chart of Accounts, Journals, Taxes, Fiscal Positions, Payment Terms, Invoice Lines, Bank Statements & Reconciliation, balanced journal entries, payment recording wizard, bilingual EN/AR tax invoice print template, and accounting overview dashboard.",
  author: "Silver & Moon",
  iconConfig: {
    kind: "preset",
    icon: "Wallet",
    color: "#ffffff",
    bgColor: "#f59e0b",
    pinned: false,
  },
  exportedAt: "2026-12-24T00:00:00.000Z",
  dependencies: [
    {
      appApiName: "contacts",
      modelApiNames: ["company_account", "contact", "partner"],
    },
    {
      appApiName: "sales",
      modelApiNames: ["sales_order"],
    },
    {
      appApiName: "products",
      modelApiNames: ["product_category", "product"],
    },
  ],
  models: [
    glAccountModel,
    journalEntryModel,
    journalLineModel,
    invoiceModel,
    paymentModel,
    journalModel,
    taxGroupModel,
    taxModel,
    fiscalPositionModel,
    fiscalPositionTaxMapModel,
    fiscalPositionAccountMapModel,
    paymentTermModel,
    paymentTermLineModel,
    invoiceLineModel,
    bankStatementModel,
    bankStatementLineModel,
    reconciliationModel,
  ],
  extensions,
  workflows,
  scripts,
  actions,
  dashboards,
  printTemplates,
  sequences,
  rules,
  wizards,
  permissions,
  savedViews,
  customViews,
  menus,
});
