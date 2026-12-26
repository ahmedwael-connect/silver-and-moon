import { menu, permission, savedView, sequence } from "@silvermoon/sdk";

export const sequences = [
  sequence({
    name: "purchase_order_seq",
    label: "Purchase Order Sequence",
    prefix: "PO-{YYYY}-",
    suffix: "",
    padding: 4,
    step: 1,
    startValue: 1,
    resetPeriod: "yearly",
    enabled: true,
  }),
  sequence({
    name: "purchase_agreement_seq",
    label: "Purchase Agreement Sequence",
    prefix: "PA-{YYYY}-",
    suffix: "",
    padding: 4,
    step: 1,
    startValue: 1,
    resetPeriod: "yearly",
    enabled: true,
  }),
];

const MODEL_NAMES = [
  "vendor_pricelist",
  "purchase_order",
  "purchase_order_line",
  "purchase_agreement",
  "purchase_agreement_line",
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
    key: "purchase_orders_folder",
    kind: "folder",
    label: "Orders",
    icon: "ShoppingCart",
    sequence: 10,
  }),
  menu({
    key: "purchase_orders_menu",
    parentKey: "purchase_orders_folder",
    kind: "model",
    label: "Purchase Orders & RFQs",
    icon: "FileText",
    modelApiName: "purchase_order",
    sequence: 10,
  }),
  menu({
    key: "purchase_agreements_menu",
    parentKey: "purchase_orders_folder",
    kind: "model",
    label: "Purchase Agreements",
    icon: "Handshake",
    modelApiName: "purchase_agreement",
    sequence: 20,
  }),
  menu({
    key: "purchase_vendor_pricelists_menu",
    parentKey: "purchase_orders_folder",
    kind: "model",
    label: "Vendor Pricelists",
    icon: "Tags",
    modelApiName: "vendor_pricelist",
    sequence: 30,
  }),
  menu({
    key: "purchase_reporting_folder",
    kind: "folder",
    label: "Reporting",
    icon: "BarChart3",
    sequence: 20,
  }),
  menu({
    key: "purchase_overview_menu",
    parentKey: "purchase_reporting_folder",
    kind: "dashboard",
    label: "Purchase Overview",
    icon: "LayoutDashboard",
    dashboardName: "purchase_overview",
    sequence: 10,
  }),
];

export const savedViews = [
  savedView({
    modelApiName: "purchase_order",
    name: "purchase_orders_list",
    label: "Purchase Orders",
    isDefault: true,
    config: {
      sort: [
        {
          field: "order_date",
          direction: "desc",
        },
      ],
      viewMode: "table",
    },
  }),
];
