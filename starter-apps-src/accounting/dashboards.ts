import { dashboard } from "@silvermoon/sdk";

export const dashboards = [
  dashboard({
    name: "accounting_overview",
    label: "Accounting Overview",
    description: "Invoiced revenue, collected payments, outstanding balances, and payment methods.",
    widgets: [
      {
        id: "kpi_total_invoiced",
        type: "kpi",
        title: "Total Invoiced",
        appApiName: "accounting",
        modelApiName: "invoice",
        metric: {
          fn: "sum",
          field: "total",
          alias: "total_invoiced",
        },
      },
      {
        id: "kpi_total_collected",
        type: "kpi",
        title: "Total Collected",
        appApiName: "accounting",
        modelApiName: "invoice",
        metric: {
          fn: "sum",
          field: "amount_paid",
          alias: "total_collected",
        },
      },
      {
        id: "kpi_outstanding_balance",
        type: "kpi",
        title: "Outstanding Balance",
        appApiName: "accounting",
        modelApiName: "invoice",
        metric: {
          fn: "sum",
          field: "balance_due",
          alias: "outstanding_balance",
        },
      },
      {
        id: "bar_revenue_by_status",
        type: "bar",
        title: "Revenue by Invoice Status",
        appApiName: "accounting",
        modelApiName: "invoice",
        groupBy: "status",
        metric: {
          fn: "sum",
          field: "total",
          alias: "revenue",
        },
      },
      {
        id: "donut_payments_by_method",
        type: "donut",
        title: "Payments by Method",
        appApiName: "accounting",
        modelApiName: "payment",
        groupBy: "method",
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
