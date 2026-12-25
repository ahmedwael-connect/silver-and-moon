import { defineApp } from "@silvermoon/sdk";
import { companyAccountModel } from "./models/company_account.js";
import { contactModel } from "./models/contact.js";
import { scripts } from "./scripts.js";
import { actions } from "./actions.js";
import { wizards, permissions, savedViews } from "./extra.js";

export default defineApp({
  formatVersion: 2,
  apiName: "contacts",
  label: "Contacts",
  version: "2.4.0",
  sdkVersion: "2.0",
  minPlatformVersion: "2.4.0",
  description:
    "Official CRM starter app for managing company accounts, contacts, and quick sales order creation.",
  author: "Silver & Moon",
  iconConfig: {
    kind: "preset",
    icon: "Users",
    color: "#ffffff",
    bgColor: "#6366f1",
    pinned: true,
  },
  exportedAt: "2026-12-24T00:00:00.000Z",
  models: [companyAccountModel, contactModel],
  scripts,
  actions,
  wizards,
  permissions,
  savedViews,
});
