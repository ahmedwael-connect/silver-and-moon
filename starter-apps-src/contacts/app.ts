import { defineApp } from "@silvermoon/sdk";
import { companyAccountModel } from "./models/company_account.js";
import { contactModel } from "./models/contact.js";
import { contactTitleModel } from "./models/contact_title.js";
import { partnerTagModel } from "./models/partner_tag.js";
import { partnerModel } from "./models/partner.js";
import { partnerBankModel } from "./models/partner_bank.js";
import { scripts } from "./scripts.js";
import { actions } from "./actions.js";
import { wizards, permissions, savedViews, menus } from "./extra.js";

export default defineApp({
  formatVersion: 2,
  apiName: "contacts",
  label: "Contacts",
  version: "2.6.0",
  sdkVersion: "2.0",
  minPlatformVersion: "2.6.0",
  description:
    "Official Contacts starter app for managing partners, contacts, company accounts, tags, bank accounts, and quick sales order creation.",
  author: "Silver & Moon",
  iconConfig: {
    kind: "preset",
    icon: "Users",
    color: "#ffffff",
    bgColor: "#6366f1",
    pinned: true,
  },
  exportedAt: "2026-12-24T00:00:00.000Z",
  models: [
    companyAccountModel,
    contactModel,
    contactTitleModel,
    partnerTagModel,
    partnerModel,
    partnerBankModel,
  ],
  scripts,
  actions,
  wizards,
  permissions,
  savedViews,
  menus,
});
