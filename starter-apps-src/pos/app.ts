import { defineApp } from "@silvermoon/sdk";
import { posProductExtension } from "./extensions.js";
import { posSessionModel } from "./models/pos_session.js";
import { posOrderModel } from "./models/pos_order.js";
import { posOrderLineModel } from "./models/pos_order_line.js";
import { workflows } from "./workflows.js";
import { printTemplates } from "./reports.js";
import { sequences, settingDefinitions, permissions, menus, customViews } from "./extra.js";

export default defineApp({
  formatVersion: 2,
  apiName: "pos",
  label: "Point of Sale",
  version: "2.4.0",
  sdkVersion: "2.0",
  minPlatformVersion: "2.4.0",
  description:
    "Official Point of Sale starter app extending sales.product with barcode & POS availability, plus full-screen TSX POS Register, live session summary form widget, shift workflows, and thermal receipt printing.",
  author: "Silver & Moon",
  iconConfig: {
    kind: "preset",
    icon: "Store",
    color: "#ffffff",
    bgColor: "#f59e0b",
    pinned: true,
  },
  exportedAt: "2026-12-25T00:00:00.000Z",
  dependencies: [
    {
      appApiName: "contacts",
      modelApiNames: ["contact"],
    },
    {
      appApiName: "sales",
      modelApiNames: ["product"],
    },
  ],
  models: [posSessionModel, posOrderModel, posOrderLineModel],
  extensions: [posProductExtension],
  workflows,
  printTemplates,
  sequences,
  settingDefinitions,
  permissions,
  menus,
  customViews,
});
