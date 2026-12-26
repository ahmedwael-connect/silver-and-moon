import { menu, permission, savedView } from "@silvermoon/sdk";

const MODEL_NAMES = ["crm_stage", "crm_tag", "crm_lost_reason", "crm_source", "crm_lead"];

export const permissions = MODEL_NAMES.flatMap((modelApiName) => [
  permission({
    role: "user",
    modelApiName,
    canRead: true,
    canCreate: true,
    canUpdate: true,
    canDelete: false,
  }),
  permission({
    role: "viewer",
    modelApiName,
    canRead: true,
    canCreate: false,
    canUpdate: false,
    canDelete: false,
  }),
]);

export const menus = [
  menu({
    key: "crm_pipeline_folder",
    kind: "folder",
    label: "Pipeline",
    icon: "Target",
    sequence: 10,
  }),
  menu({
    key: "crm_leads_menu",
    parentKey: "crm_pipeline_folder",
    kind: "model",
    label: "Opportunities & Leads",
    icon: "Briefcase",
    modelApiName: "crm_lead",
    sequence: 10,
  }),
  menu({
    key: "crm_reporting_folder",
    kind: "folder",
    label: "Reporting",
    icon: "BarChart3",
    sequence: 20,
  }),
  menu({
    key: "crm_pipeline_overview_menu",
    parentKey: "crm_reporting_folder",
    kind: "dashboard",
    label: "Pipeline Overview",
    icon: "LayoutDashboard",
    dashboardName: "crm_pipeline_overview",
    sequence: 10,
  }),
  menu({
    key: "crm_configuration_folder",
    kind: "folder",
    label: "Configuration",
    icon: "Settings",
    sequence: 30,
  }),
  menu({
    key: "crm_stages_menu",
    parentKey: "crm_configuration_folder",
    kind: "model",
    label: "Stages",
    icon: "ListOrdered",
    modelApiName: "crm_stage",
    sequence: 10,
  }),
  menu({
    key: "crm_lost_reasons_menu",
    parentKey: "crm_configuration_folder",
    kind: "model",
    label: "Lost Reasons",
    icon: "XCircle",
    modelApiName: "crm_lost_reason",
    sequence: 20,
  }),
  menu({
    key: "crm_tags_menu",
    parentKey: "crm_configuration_folder",
    kind: "model",
    label: "Tags",
    icon: "Tag",
    modelApiName: "crm_tag",
    sequence: 30,
  }),
  menu({
    key: "crm_sources_menu",
    parentKey: "crm_configuration_folder",
    kind: "model",
    label: "Sources",
    icon: "Megaphone",
    modelApiName: "crm_source",
    sequence: 40,
  }),
];

export const savedViews = [
  savedView({
    modelApiName: "crm_lead",
    name: "crm_pipeline_kanban",
    label: "Pipeline Board",
    isDefault: true,
    config: {
      groupBy: "stage_key",
      sort: [
        {
          field: "expected_closing",
          direction: "asc",
        },
      ],
      viewMode: "kanban",
    },
  }),
];
