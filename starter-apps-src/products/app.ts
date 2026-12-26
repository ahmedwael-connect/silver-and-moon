import { defineApp } from "@silvermoon/sdk";
import { uomCategoryModel } from "./models/uom_category.js";
import { uomModel } from "./models/uom.js";
import { productCategoryModel } from "./models/product_category.js";
import { productAttributeModel } from "./models/product_attribute.js";
import { productAttributeValueModel } from "./models/product_attribute_value.js";
import { productModel } from "./models/product.js";
import { productVariantModel } from "./models/product_variant.js";
import { productPackagingModel } from "./models/product_packaging.js";
import { scripts } from "./scripts.js";
import { actions } from "./actions.js";
import { dashboards } from "./dashboards.js";
import { permissions, menus } from "./extra.js";

export default defineApp({
  formatVersion: 2,
  apiName: "products",
  label: "Products",
  version: "2.4.0",
  sdkVersion: "2.0",
  minPlatformVersion: "2.4.0",
  description:
    "Standalone product master foundation app with Units of Measure, hierarchical categories, product attributes & variants, packagings, UoM conversion library, and catalog KPI dashboard.",
  author: "Silver & Moon",
  iconConfig: {
    kind: "preset",
    icon: "Package",
    color: "#ffffff",
    bgColor: "#0ea5e9",
    pinned: true,
  },
  defaultDashboardName: "product_catalog_overview",
  exportedAt: "2026-12-25T00:00:00.000Z",
  dependencies: [],
  models: [
    uomCategoryModel,
    uomModel,
    productCategoryModel,
    productAttributeModel,
    productAttributeValueModel,
    productModel,
    productVariantModel,
    productPackagingModel,
  ],
  scripts,
  actions,
  dashboards,
  permissions,
  menus,
});
