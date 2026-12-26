import { customView, defineApp } from "@silvermoon/sdk";
import { mrpBomModel } from "./models/mrp_bom.js";
import { mrpBomLineModel } from "./models/mrp_bom_line.js";
import { mrpBomByproductModel } from "./models/mrp_bom_byproduct.js";
import { mrpWorkcenterModel } from "./models/mrp_workcenter.js";
import { mrpRoutingOperationModel } from "./models/mrp_routing_operation.js";
import { mrpProductionModel } from "./models/mrp_production.js";
import { mrpWorkorderModel } from "./models/mrp_workorder.js";
import { extensions } from "./extensions.js";
import { workflows } from "./workflows.js";
import { scripts } from "./scripts.js";
import { actions } from "./actions.js";
import { dashboards } from "./dashboards.js";
import { menus, permissions, savedViews, sequences } from "./extra.js";
import { shopFloorCss, shopFloorHtml, shopFloorTsx } from "./views/shop_floor_source.js";

const customViews = [
  customView({
    apiName: "shop_floor",
    label: "Shop Floor",
    description:
      "Touch-friendly full-screen Shop Floor console for operators to start, pause, inspect, and complete manufacturing work orders.",
    icon: "Wrench",
    sourceHtml: shopFloorHtml,
    sourceCss: shopFloorCss,
    sourceTs: shopFloorTsx,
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
  apiName: "manufacturing",
  label: "Manufacturing",
  version: "2.4.0",
  sdkVersion: "2.0",
  minPlatformVersion: "2.4.0",
  description:
    "Official Manufacturing (MRP) starter app with bills of materials, by-products, work centers, routing operations, manufacturing orders, work orders, component availability checks, stock move & valuation layer generation, BigInt costing & OEE library, and MRP overview dashboard.",
  author: "Silver & Moon",
  iconConfig: {
    kind: "preset",
    icon: "Wrench",
    color: "#ffffff",
    bgColor: "#6366f1",
    pinned: false,
  },
  exportedAt: "2026-12-26T00:00:00.000Z",
  dependencies: [
    {
      appApiName: "products",
      modelApiNames: ["product", "product_variant", "uom"],
    },
    {
      appApiName: "inventory",
      modelApiNames: [
        "warehouse",
        "stock_location",
        "stock_move",
        "stock_quant",
        "stock_valuation_layer",
      ],
    },
    {
      appApiName: "accounting",
      modelApiNames: ["gl_account", "journal", "journal_entry"],
    },
  ],
  models: [
    mrpBomModel,
    mrpBomLineModel,
    mrpBomByproductModel,
    mrpWorkcenterModel,
    mrpRoutingOperationModel,
    mrpProductionModel,
    mrpWorkorderModel,
  ],
  extensions,
  workflows,
  scripts,
  actions,
  dashboards,
  printTemplates: [],
  sequences,
  rules: [],
  wizards: [],
  permissions,
  savedViews,
  customViews,
  menus,
});
