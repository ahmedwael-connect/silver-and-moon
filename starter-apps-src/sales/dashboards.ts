import { dashboard } from "@silvermoon/sdk";

export const dashboards = [
  dashboard({
    name: "sales_overview",
    label: "Sales Overview",
    description: "Pipeline revenue, order volume, status breakdown, and priority distribution.",
    widgets: [
      {
        id: "kpi_revenue",
        type: "kpi",
        title: "Total Pipeline Revenue",
        appApiName: "sales",
        modelApiName: "sales_order",
        metric: {
          fn: "sum",
          field: "total",
          alias: "total_revenue",
        },
      },
      {
        id: "kpi_orders",
        type: "kpi",
        title: "Total Orders",
        appApiName: "sales",
        modelApiName: "sales_order",
        metric: {
          fn: "count",
          alias: "order_count",
        },
      },
      {
        id: "kpi_avg_order",
        type: "kpi",
        title: "Average Order Value",
        appApiName: "sales",
        modelApiName: "sales_order",
        metric: {
          fn: "avg",
          field: "total",
          alias: "avg_order",
        },
      },
      {
        id: "bar_revenue_by_status",
        type: "bar",
        title: "Revenue by Status",
        appApiName: "sales",
        modelApiName: "sales_order",
        groupBy: "status",
        metric: {
          fn: "sum",
          field: "total",
          alias: "revenue",
        },
      },
      {
        id: "donut_orders_by_priority",
        type: "donut",
        title: "Orders by Priority",
        appApiName: "sales",
        modelApiName: "sales_order",
        groupBy: "priority",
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
