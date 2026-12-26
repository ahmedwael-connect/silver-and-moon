import { menu, permission, savedView, sequence } from "@silvermoon/sdk";

export const sequences = [
  sequence({
    name: "mrp_production_seq",
    label: "Manufacturing Order Sequence",
    prefix: "MO-{YYYY}-",
    suffix: "",
    padding: 4,
    step: 1,
    startValue: 1,
    resetPeriod: "yearly",
    enabled: true,
  }),
];

const MODEL_NAMES = [
  "mrp_bom",
  "mrp_bom_line",
  "mrp_bom_byproduct",
  "mrp_workcenter",
  "mrp_routing_operation",
  "mrp_production",
  "mrp_workorder",
];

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
    key: "mrp_operations_folder",
    kind: "folder",
    label: "Operations",
    icon: "Factory",
    sequence: 10,
  }),
  menu({
    key: "mrp_shop_floor_menu",
    parentKey: "mrp_operations_folder",
    kind: "link",
    label: "Shop Floor",
    icon: "Hammer",
    targetUrl: "/apps/manufacturing/views/shop_floor",
    sequence: 5,
  }),
  menu({
    key: "mrp_productions_menu",
    parentKey: "mrp_operations_folder",
    kind: "model",
    label: "Manufacturing Orders",
    icon: "Wrench",
    modelApiName: "mrp_production",
    sequence: 10,
  }),
  menu({
    key: "mrp_workorders_menu",
    parentKey: "mrp_operations_folder",
    kind: "model",
    label: "Work Orders",
    icon: "ClipboardList",
    modelApiName: "mrp_workorder",
    sequence: 20,
  }),
  menu({
    key: "mrp_products_folder",
    kind: "folder",
    label: "Products",
    icon: "Layers",
    sequence: 20,
  }),
  menu({
    key: "mrp_boms_menu",
    parentKey: "mrp_products_folder",
    kind: "model",
    label: "Bills of Materials",
    icon: "GitBranch",
    modelApiName: "mrp_bom",
    sequence: 10,
  }),
  menu({
    key: "mrp_workcenters_menu",
    parentKey: "mrp_products_folder",
    kind: "model",
    label: "Work Centers",
    icon: "Cpu",
    modelApiName: "mrp_workcenter",
    sequence: 20,
  }),
  menu({
    key: "mrp_reporting_folder",
    kind: "folder",
    label: "Reporting",
    icon: "BarChart3",
    sequence: 30,
  }),
  menu({
    key: "mrp_overview_menu",
    parentKey: "mrp_reporting_folder",
    kind: "dashboard",
    label: "MRP Overview",
    icon: "LayoutDashboard",
    dashboardName: "mrp_overview",
    sequence: 10,
  }),
];

export const savedViews = [
  savedView({
    modelApiName: "mrp_production",
    name: "mrp_productions_list",
    label: "Manufacturing Orders",
    isDefault: true,
    config: {
      sort: [
        {
          field: "date_planned_start",
          direction: "desc",
        },
      ],
      viewMode: "table",
    },
  }),
];
