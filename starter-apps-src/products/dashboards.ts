import { dashboard } from "@silvermoon/sdk";

export const dashboards = [
  dashboard({
    name: "product_catalog_overview",
    label: "Product Catalog KPIs",
    description: "Catalog counts, variant coverage, category distribution, and product type mix.",
    widgets: [
      {
        id: "kpi_total_products",
        type: "kpi",
        title: "Total Products",
        appApiName: "products",
        modelApiName: "product",
        metric: {
          fn: "count",
          alias: "product_count",
        },
      },
      {
        id: "kpi_total_variants",
        type: "kpi",
        title: "Total Variants",
        appApiName: "products",
        modelApiName: "product_variant",
        metric: {
          fn: "count",
          alias: "variant_count",
        },
      },
      {
        id: "kpi_total_categories",
        type: "kpi",
        title: "Product Categories",
        appApiName: "products",
        modelApiName: "product_category",
        metric: {
          fn: "count",
          alias: "category_count",
        },
      },
      {
        id: "bar_products_by_category",
        type: "bar",
        title: "Products by Category",
        appApiName: "products",
        modelApiName: "product",
        groupBy: "category_id",
        metric: {
          fn: "count",
          alias: "count",
        },
      },
      {
        id: "donut_products_by_type",
        type: "donut",
        title: "Products by Type",
        appApiName: "products",
        modelApiName: "product",
        groupBy: "product_type",
        metric: {
          fn: "count",
          alias: "count",
        },
      },
    ],
    allowedRoles: [],
    enabled: true,
  }),
];
