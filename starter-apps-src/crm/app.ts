import { defineApp } from "@silvermoon/sdk";
import { crmStageModel } from "./models/crm_stage.js";
import { crmTagModel } from "./models/crm_tag.js";
import { crmLostReasonModel } from "./models/crm_lost_reason.js";
import { crmSourceModel } from "./models/crm_source.js";
import { crmLeadModel } from "./models/crm_lead.js";
import { workflows } from "./workflows.js";
import { scripts } from "./scripts.js";
import { actions } from "./actions.js";
import { dashboards } from "./dashboards.js";
import { menus, permissions, savedViews } from "./extra.js";

export default defineApp({
  formatVersion: 2,
  apiName: "crm",
  label: "CRM",
  version: "2.4.0",
  sdkVersion: "2.0",
  minPlatformVersion: "2.4.0",
  description:
    "Official CRM starter app with pipeline stages, leads and opportunities, weighted revenue forecasting, lost reasons, tags, sources, quotation conversion, kanban pipeline board, and pipeline overview dashboard.",
  author: "Silver & Moon",
  iconConfig: {
    kind: "preset",
    icon: "Handshake",
    color: "#ffffff",
    bgColor: "#f97316",
    pinned: true,
  },
  exportedAt: "2026-12-26T00:00:00.000Z",
  dependencies: [
    {
      appApiName: "contacts",
      modelApiNames: ["company_account", "contact", "partner"],
    },
    {
      appApiName: "sales",
      modelApiNames: ["sales_order", "sales_team"],
    },
  ],
  models: [crmStageModel, crmTagModel, crmLostReasonModel, crmSourceModel, crmLeadModel],
  extensions: [],
  workflows,
  scripts,
  actions,
  dashboards,
  printTemplates: [],
  sequences: [],
  rules: [],
  wizards: [],
  permissions,
  savedViews,
  customViews: [],
  menus,
});
