import { defineApp } from "@silvermoon/sdk";
import { warehouseModel } from "./models/warehouse.js";
import { stockLevelModel } from "./models/stock_level.js";
import { stockMoveModel } from "./models/stock_move.js";
import { workflows } from "./workflows.js";
import { scripts } from "./scripts.js";
import { actions } from "./actions.js";
import { dashboards } from "./dashboards.js";
import { sequences, rules, wizards, permissions, savedViews } from "./extra.js";

export default defineApp({
  formatVersion: 2,
  apiName: "inventory",
  label: "Inventory",
  version: "2.4.0",
  sdkVersion: "2.0",
  minPlatformVersion: "2.4.0",
  description:
    "Official Inventory starter app with warehouses, stock levels, auto-numbered stock moves, strict delivery stock enforcement, low-stock admin alerts, adjustment wizard, and inventory overview dashboard.",
  author: "Silver & Moon",
  iconConfig: {
    kind: "preset",
    icon: "Package",
    color: "#ffffff",
    bgColor: "#10b981",
    pinned: false,
  },
  exportedAt: "2026-12-24T00:00:00.000Z",
  dependencies: [
    {
      appApiName: "sales",
      modelApiNames: ["product"],
    },
  ],
  models: [warehouseModel, stockLevelModel, stockMoveModel],
  workflows,
  scripts,
  actions,
  dashboards,
  sequences,
  rules,
  wizards,
  permissions,
  savedViews,
});
