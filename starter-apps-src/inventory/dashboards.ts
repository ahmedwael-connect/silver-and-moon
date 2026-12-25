import { dashboard } from "@silvermoon/sdk";

export const dashboards = [
  dashboard({
    name: "inventory_overview",
    label: "Inventory Overview",
    description:
      "Warehouse stock levels, move volume, stock by warehouse, and move type breakdown.",
    widgets: [
      {
        id: "kpi_total_units",
        type: "kpi",
        title: "Total Units on Hand",
        appApiName: "inventory",
        modelApiName: "stock_level",
        metric: {
          fn: "sum",
          field: "qty_on_hand",
          alias: "total_units",
        },
      },
      {
        id: "kpi_move_count",
        type: "kpi",
        title: "Stock Moves",
        appApiName: "inventory",
        modelApiName: "stock_move",
        metric: {
          fn: "count",
          alias: "move_count",
        },
      },
      {
        id: "bar_stock_by_warehouse",
        type: "bar",
        title: "Stock by Warehouse",
        appApiName: "inventory",
        modelApiName: "stock_level",
        groupBy: "warehouse_id",
        metric: {
          fn: "sum",
          field: "qty_on_hand",
          alias: "units",
        },
      },
      {
        id: "donut_moves_by_type",
        type: "donut",
        title: "Moves by Type",
        appApiName: "inventory",
        modelApiName: "stock_move",
        groupBy: "move_type",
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
