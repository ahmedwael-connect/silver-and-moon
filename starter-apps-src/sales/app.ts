import { defineApp } from "@silvermoon/sdk";
import { productModel } from "./models/product.js";
import { salesOrderModel } from "./models/sales_order.js";
import { salesOrderLineModel } from "./models/sales_order_line.js";
import { salesTeamModel } from "./models/sales_team.js";
import { pricelistModel } from "./models/pricelist.js";
import { pricelistItemModel } from "./models/pricelist_item.js";
import { workflows } from "./workflows.js";
import { scripts } from "./scripts.js";
import { actions } from "./actions.js";
import { dashboards } from "./dashboards.js";
import { printTemplates } from "./reports.js";
import { sequences, rules, wizards, permissions, savedViews, customViews } from "./extra.js";

export default defineApp({
  formatVersion: 2,
  apiName: "sales",
  label: "Sales",
  version: "2.4.0",
  sdkVersion: "2.0",
  minPlatformVersion: "2.4.0",
  description:
    "Official Sales starter app with products, auto-numbered sales orders, 14% VAT calculation, approval workflows, discount wizard, bilingual tax invoice print template, and executive dashboard.",
  author: "Silver & Moon",
  iconConfig: {
    kind: "preset",
    icon: "ShoppingCart",
    color: "#ffffff",
    bgColor: "#0ea5e9",
    pinned: true,
  },
  defaultDashboardName: "sales_overview",
  exportedAt: "2026-12-24T00:00:00.000Z",
  dependencies: [
    {
      appApiName: "contacts",
      modelApiNames: ["company_account", "contact", "partner"],
    },
    {
      appApiName: "products",
      modelApiNames: ["product", "product_variant", "product_category", "uom"],
    },
  ],
  models: [
    productModel,
    salesOrderModel,
    salesOrderLineModel,
    salesTeamModel,
    pricelistModel,
    pricelistItemModel,
  ],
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
});
