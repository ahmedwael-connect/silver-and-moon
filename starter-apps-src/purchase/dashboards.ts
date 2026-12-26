import { dashboard } from "@silvermoon/sdk";

export const dashboards = [
  dashboard({
    name: "purchase_overview",
    label: "Purchase Overview",
    description:
      "Spend totals, open RFQs and orders, receipt/billing status breakdown, and vendor order volume.",
    widgets: [
      {
        id: "kpi_po_count",
        type: "kpi",
        title: "Purchase Orders",
        appApiName: "purchase",
        modelApiName: "purchase_order",
        metric: {
          fn: "count",
          alias: "po_count",
        },
      },
      {
        id: "kpi_total_spend",
        type: "kpi",
        title: "Total Spend",
        appApiName: "purchase",
        modelApiName: "purchase_order",
        metric: {
          fn: "sum",
          field: "amount_total",
          alias: "total_spend",
        },
      },
      {
        id: "donut_po_by_status",
        type: "donut",
        title: "Orders by Status",
        appApiName: "purchase",
        modelApiName: "purchase_order",
        groupBy: "status",
        metric: {
          fn: "count",
          alias: "count",
        },
      },
      {
        id: "bar_spend_by_vendor",
        type: "bar",
        title: "Spend by Vendor",
        appApiName: "purchase",
        modelApiName: "purchase_order",
        groupBy: "vendor_id",
        metric: {
          fn: "sum",
          field: "amount_total",
          alias: "spend",
        },
      },
    ],
    allowedRoles: [],
    enabled: true,
  }),
];
