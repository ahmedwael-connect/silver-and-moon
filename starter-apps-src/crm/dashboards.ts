import { dashboard } from "@silvermoon/sdk";

export const dashboards = [
  dashboard({
    name: "crm_pipeline_overview",
    label: "Pipeline Overview",
    description:
      "Opportunity count, expected and weighted pipeline revenue, stage breakdown, and priority distribution.",
    widgets: [
      {
        id: "kpi_lead_count",
        type: "kpi",
        title: "Opportunities & Leads",
        appApiName: "crm",
        modelApiName: "crm_lead",
        metric: {
          fn: "count",
          alias: "lead_count",
        },
      },
      {
        id: "kpi_expected_revenue",
        type: "kpi",
        title: "Expected Revenue",
        appApiName: "crm",
        modelApiName: "crm_lead",
        metric: {
          fn: "sum",
          field: "expected_revenue",
          alias: "expected_revenue",
        },
      },
      {
        id: "kpi_weighted_revenue",
        type: "kpi",
        title: "Weighted Pipeline",
        appApiName: "crm",
        modelApiName: "crm_lead",
        metric: {
          fn: "sum",
          field: "weighted_revenue",
          alias: "weighted_revenue",
        },
      },
      {
        id: "donut_leads_by_stage",
        type: "donut",
        title: "Opportunities by Stage",
        appApiName: "crm",
        modelApiName: "crm_lead",
        groupBy: "stage_key",
        metric: {
          fn: "count",
          alias: "count",
        },
      },
      {
        id: "bar_revenue_by_stage",
        type: "bar",
        title: "Expected Revenue by Stage",
        appApiName: "crm",
        modelApiName: "crm_lead",
        groupBy: "stage_key",
        metric: {
          fn: "sum",
          field: "expected_revenue",
          alias: "revenue",
        },
      },
    ],
    allowedRoles: [],
    enabled: true,
  }),
];
