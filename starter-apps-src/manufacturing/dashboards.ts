import { dashboard } from "@silvermoon/sdk";

export const dashboards = [
  dashboard({
    name: "mrp_overview",
    label: "MRP Overview",
    description:
      "Manufacturing order volume, production status breakdown, work order execution, and active work centers.",
    widgets: [
      {
        id: "kpi_mo_count",
        type: "kpi",
        title: "Manufacturing Orders",
        appApiName: "manufacturing",
        modelApiName: "mrp_production",
        metric: {
          fn: "count",
          alias: "mo_count",
        },
      },
      {
        id: "kpi_wo_count",
        type: "kpi",
        title: "Work Orders",
        appApiName: "manufacturing",
        modelApiName: "mrp_workorder",
        metric: {
          fn: "count",
          alias: "wo_count",
        },
      },
      {
        id: "donut_mo_by_status",
        type: "donut",
        title: "Orders by Status",
        appApiName: "manufacturing",
        modelApiName: "mrp_production",
        groupBy: "status",
        metric: {
          fn: "count",
          alias: "count",
        },
      },
      {
        id: "bar_wo_by_workcenter",
        type: "bar",
        title: "Work Orders by Work Center",
        appApiName: "manufacturing",
        modelApiName: "mrp_workorder",
        groupBy: "workcenter_id",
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
