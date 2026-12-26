import { customView, defineApp } from "@silvermoon/sdk";
import { warehouseModel } from "./models/warehouse.js";
import { stockLevelModel } from "./models/stock_level.js";
import { stockMoveModel } from "./models/stock_move.js";
import { stockLocationModel } from "./models/stock_location.js";
import { operationTypeModel } from "./models/operation_type.js";
import { stockRouteModel } from "./models/stock_route.js";
import { stockRuleModel } from "./models/stock_rule.js";
import { stockPickingModel } from "./models/stock_picking.js";
import { stockLotModel } from "./models/stock_lot.js";
import { stockQuantModel } from "./models/stock_quant.js";
import { reorderingRuleModel } from "./models/reordering_rule.js";
import { inventoryAdjustmentModel } from "./models/inventory_adjustment.js";
import { stockScrapModel } from "./models/stock_scrap.js";
import { stockValuationLayerModel } from "./models/stock_valuation_layer.js";
import { extensions } from "./extensions.js";
import { workflows } from "./workflows.js";
import { scripts } from "./scripts.js";
import { actions } from "./actions.js";
import { dashboards } from "./dashboards.js";
import { sequences, rules, wizards, permissions, savedViews, menus } from "./extra.js";
import {
  warehouseOverviewCss,
  warehouseOverviewHtml,
  warehouseOverviewTsx,
} from "./views/warehouse_overview_source.js";
import {
  barcodeScannerCss,
  barcodeScannerHtml,
  barcodeScannerTsx,
} from "./views/barcode_scanner_source.js";

const customViews = [
  customView({
    apiName: "warehouse_overview",
    label: "Warehouse Overview",
    description:
      "Operations dashboard showing Receipts, Deliveries, Internal Transfers, Pick/Pack/QC, and Manufacturing queues with live counts.",
    icon: "LayoutDashboard",
    sourceHtml: warehouseOverviewHtml,
    sourceCss: warehouseOverviewCss,
    sourceTs: warehouseOverviewTsx,
    allowedRoles: [],
    fullScreen: false,
    mountMode: "page",
    targetModelApiName: null,
    targetViewType: null,
    enabled: true,
  }),
  customView({
    apiName: "barcode_scanner",
    label: "Barcode Scanner",
    description:
      "Touch-friendly full-screen barcode scanner console for receiving, delivering, internal transfers, and quick inventory adjustments.",
    icon: "ScanBarcode",
    sourceHtml: barcodeScannerHtml,
    sourceCss: barcodeScannerCss,
    sourceTs: barcodeScannerTsx,
    allowedRoles: [],
    fullScreen: true,
    mountMode: "page",
    targetModelApiName: null,
    targetViewType: null,
    enabled: true,
  }),
];

export default defineApp({
  formatVersion: 2,
  apiName: "inventory",
  label: "Inventory",
  version: "2.4.0",
  sdkVersion: "2.0",
  minPlatformVersion: "2.4.0",
  description:
    "Official Inventory starter app with warehouses, hierarchical locations, operation types, routes & push/pull rules, transfers with backorders, lots/serials, on-hand quants, reordering rules, inventory adjustments, scrap orders, AVCO/FIFO/Standard valuation layers, and optional perpetual GL posting.",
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
    {
      appApiName: "contacts",
      modelApiNames: ["partner"],
    },
    {
      appApiName: "products",
      modelApiNames: ["product", "product_variant", "uom"],
    },
    {
      appApiName: "accounting",
      modelApiNames: ["gl_account", "journal", "journal_entry"],
    },
  ],
  models: [
    warehouseModel,
    stockLevelModel,
    stockMoveModel,
    stockLocationModel,
    operationTypeModel,
    stockRouteModel,
    stockRuleModel,
    stockPickingModel,
    stockLotModel,
    stockQuantModel,
    reorderingRuleModel,
    inventoryAdjustmentModel,
    stockScrapModel,
    stockValuationLayerModel,
  ],
  extensions,
  workflows,
  scripts,
  actions,
  dashboards,
  sequences,
  rules,
  wizards,
  permissions,
  savedViews,
  customViews,
  menus,
});
