import { defineApp } from "@silvermoon/sdk";
import { posProductExtension } from "./extensions.js";
import { posSessionModel } from "./models/pos_session.js";
import { posOrderModel } from "./models/pos_order.js";
import { posOrderLineModel } from "./models/pos_order_line.js";
import { posCategoryModel } from "./models/pos_category.js";
import { posPaymentMethodModel } from "./models/pos_payment_method.js";
import { posConfigModel } from "./models/pos_config.js";
import { posPaymentModel } from "./models/pos_payment.js";
import { workflows } from "./workflows.js";
import { scripts } from "./scripts.js";
import { actions } from "./actions.js";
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
    "Official Point of Sale starter app extending sales.product with barcode & POS availability, plus full-screen TSX POS Register, live session summary form widget, shift workflows, split payments, inventory delivery, accounting closing entries, and thermal receipt printing.",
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
      modelApiNames: ["contact", "partner"],
    },
    {
      appApiName: "products",
      modelApiNames: ["product", "product_variant", "uom"],
    },
    {
      appApiName: "sales",
      modelApiNames: ["product", "pricelist"],
    },
    {
      appApiName: "inventory",
      modelApiNames: [
        "warehouse",
        "stock_location",
        "operation_type",
        "stock_picking",
        "stock_move",
        "stock_quant",
      ],
    },
    {
      appApiName: "accounting",
      modelApiNames: ["gl_account", "journal", "journal_entry", "journal_line"],
    },
  ],
  models: [
    posSessionModel,
    posOrderModel,
    posOrderLineModel,
    posCategoryModel,
    posPaymentMethodModel,
    posConfigModel,
    posPaymentModel,
  ],
  extensions: [posProductExtension],
  workflows,
  scripts,
  actions,
  printTemplates,
  sequences,
  settingDefinitions,
  permissions,
  menus,
  customViews,
});
