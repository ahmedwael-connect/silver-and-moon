import { defineApp } from "@silvermoon/sdk";
import { glAccountModel } from "./models/gl_account.js";
import { journalEntryModel } from "./models/journal_entry.js";
import { journalLineModel } from "./models/journal_line.js";
import { invoiceModel } from "./models/invoice.js";
import { paymentModel } from "./models/payment.js";
import { workflows } from "./workflows.js";
import { scripts } from "./scripts.js";
import { actions } from "./actions.js";
import { dashboards } from "./dashboards.js";
import { printTemplates } from "./reports.js";
import { sequences, rules, wizards, permissions, savedViews } from "./extra.js";

export default defineApp({
  formatVersion: 2,
  apiName: "accounting",
  label: "Accounting",
  version: "2.4.0",
  sdkVersion: "2.0",
  minPlatformVersion: "2.4.0",
  description:
    "Official lightweight double-entry Accounting starter app with GL accounts, balanced journal entries, 14% VAT customer invoices, payment recording wizard, bilingual EN/AR tax invoice print template, and accounting overview dashboard.",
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
      modelApiNames: ["company_account", "contact"],
    },
    {
      appApiName: "sales",
      modelApiNames: ["sales_order"],
    },
  ],
  models: [glAccountModel, journalEntryModel, journalLineModel, invoiceModel, paymentModel],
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
});
