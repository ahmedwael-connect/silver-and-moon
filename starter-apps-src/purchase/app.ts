import { defineApp } from "@silvermoon/sdk";
import { vendorPricelistModel } from "./models/vendor_pricelist.js";
import { purchaseOrderModel } from "./models/purchase_order.js";
import { purchaseOrderLineModel } from "./models/purchase_order_line.js";
import { purchaseAgreementModel } from "./models/purchase_agreement.js";
import { purchaseAgreementLineModel } from "./models/purchase_agreement_line.js";
import { extensions } from "./extensions.js";
import { workflows } from "./workflows.js";
import { scripts } from "./scripts.js";
import { actions } from "./actions.js";
import { dashboards } from "./dashboards.js";
import { printTemplates } from "./reports.js";
import { menus, permissions, savedViews, sequences } from "./extra.js";

export default defineApp({
  formatVersion: 2,
  apiName: "purchase",
  label: "Purchase",
  version: "2.4.0",
  sdkVersion: "2.0",
  minPlatformVersion: "2.4.0",
  description:
    "Official Purchase starter app with vendor pricelists, RFQs and purchase orders, blanket orders & calls for tender, multi-track receipt/billing workflows, approval thresholds, automated incoming receipt generation, 3-way matching guard, vendor bill creation, RFQ/PO print template, and purchase overview dashboard.",
  author: "Silver & Moon",
  iconConfig: {
    kind: "preset",
    icon: "ShoppingCart",
    color: "#ffffff",
    bgColor: "#8b5cf6",
    pinned: false,
  },
  exportedAt: "2026-12-26T00:00:00.000Z",
  dependencies: [
    {
      appApiName: "contacts",
      modelApiNames: ["partner"],
    },
    {
      appApiName: "products",
      modelApiNames: ["product", "product_variant", "uom"],
    },
    {
      appApiName: "inventory",
      modelApiNames: [
        "warehouse",
        "stock_location",
        "operation_type",
        "stock_picking",
        "stock_move",
      ],
    },
    {
      appApiName: "accounting",
      modelApiNames: ["tax", "payment_term", "fiscal_position", "invoice", "invoice_line"],
    },
  ],
  models: [
    vendorPricelistModel,
    purchaseOrderModel,
    purchaseOrderLineModel,
    purchaseAgreementModel,
    purchaseAgreementLineModel,
  ],
  extensions,
  workflows,
  scripts,
  actions,
  dashboards,
  printTemplates,
  sequences,
  rules: [],
  wizards: [],
  permissions,
  savedViews,
  customViews: [],
  menus,
});
