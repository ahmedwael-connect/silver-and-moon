import { wizard, permission, savedView, menu } from "@silvermoon/sdk";

export const wizards = [
  wizard({
    scriptName: "submit_quick_order_wizard",
    name: "quick_order_wizard",
    title: "Quick Create Sales Order",
    description: "Create a linked draft sales order for this contact.",
    submitLabel: "Create Sales Order",
    fields: [
      {
        apiName: "title",
        label: "Order Title",
        type: "text",
        required: true,
        config: {},
      },
      {
        apiName: "quantity",
        label: "Quantity",
        type: "number",
        required: true,
        config: {
          defaultValue: 1,
        },
      },
      {
        apiName: "unit_price",
        label: "Unit Price",
        type: "decimal",
        required: true,
        config: {
          defaultValue: "100.00",
          precision: 12,
          scale: 2,
        },
      },
      {
        apiName: "order_date",
        label: "Order Date",
        type: "date",
        required: true,
        config: {},
      },
      {
        apiName: "notes",
        label: "Notes",
        type: "text",
        required: false,
        config: {},
      },
    ],
    allowedRoles: [],
    enabled: true,
  }),
];

export const permissions = [
  permission({
    role: "user",
    modelApiName: "company_account",
    canRead: true,
    canCreate: true,
    canUpdate: true,
    canDelete: false,
  }),
  permission({
    role: "viewer",
    modelApiName: "company_account",
    canRead: true,
    canCreate: false,
    canUpdate: false,
    canDelete: false,
  }),
  permission({
    role: "user",
    modelApiName: "contact",
    canRead: true,
    canCreate: true,
    canUpdate: true,
    canDelete: false,
  }),
  permission({
    role: "viewer",
    modelApiName: "contact",
    canRead: true,
    canCreate: false,
    canUpdate: false,
    canDelete: false,
  }),
  permission({
    role: "user",
    modelApiName: "contact_title",
    canRead: true,
    canCreate: true,
    canUpdate: true,
    canDelete: false,
  }),
  permission({
    role: "viewer",
    modelApiName: "contact_title",
    canRead: true,
    canCreate: false,
    canUpdate: false,
    canDelete: false,
  }),
  permission({
    role: "user",
    modelApiName: "partner_tag",
    canRead: true,
    canCreate: true,
    canUpdate: true,
    canDelete: false,
  }),
  permission({
    role: "viewer",
    modelApiName: "partner_tag",
    canRead: true,
    canCreate: false,
    canUpdate: false,
    canDelete: false,
  }),
  permission({
    role: "user",
    modelApiName: "partner",
    canRead: true,
    canCreate: true,
    canUpdate: true,
    canDelete: false,
  }),
  permission({
    role: "viewer",
    modelApiName: "partner",
    canRead: true,
    canCreate: false,
    canUpdate: false,
    canDelete: false,
  }),
  permission({
    role: "user",
    modelApiName: "partner_bank",
    canRead: true,
    canCreate: true,
    canUpdate: true,
    canDelete: false,
  }),
  permission({
    role: "viewer",
    modelApiName: "partner_bank",
    canRead: true,
    canCreate: false,
    canUpdate: false,
    canDelete: false,
  }),
];

export const savedViews = [
  savedView({
    modelApiName: "company_account",
    name: "vip_accounts",
    label: "VIP Accounts",
    isDefault: false,
    config: {
      filter: {
        match: "all",
        conditions: [
          {
            field: "is_vip",
            op: "eq",
            value: true,
          },
        ],
      },
      sort: [
        {
          field: "name",
          direction: "asc",
        },
      ],
      viewMode: "table",
    },
  }),
  savedView({
    modelApiName: "contact",
    name: "all_contacts",
    label: "All Contacts",
    isDefault: true,
    config: {
      sort: [
        {
          field: "full_name",
          direction: "asc",
        },
      ],
      viewMode: "table",
    },
  }),
  savedView({
    modelApiName: "partner",
    name: "all_partners",
    label: "All Partners",
    isDefault: true,
    config: {
      sort: [
        {
          field: "name",
          direction: "asc",
        },
      ],
      viewMode: "table",
    },
  }),
  savedView({
    modelApiName: "partner",
    name: "customers",
    label: "Customers",
    isDefault: false,
    config: {
      filter: {
        match: "all",
        conditions: [
          {
            field: "is_customer",
            op: "eq",
            value: true,
          },
        ],
      },
      sort: [
        {
          field: "name",
          direction: "asc",
        },
      ],
      viewMode: "table",
    },
  }),
  savedView({
    modelApiName: "partner",
    name: "vendors",
    label: "Vendors",
    isDefault: false,
    config: {
      filter: {
        match: "all",
        conditions: [
          {
            field: "is_vendor",
            op: "eq",
            value: true,
          },
        ],
      },
      sort: [
        {
          field: "name",
          direction: "asc",
        },
      ],
      viewMode: "table",
    },
  }),
];

export const menus = [
  menu({
    key: "contacts_partners",
    kind: "model",
    label: "Partners",
    labelAr: "الشركاء",
    icon: "Users",
    modelApiName: "partner",
    sequence: 10,
  }),
  menu({
    key: "contacts_legacy",
    kind: "folder",
    label: "Legacy CRM",
    labelAr: "جهات الاتصال السابقة",
    icon: "Archive",
    sequence: 20,
  }),
  menu({
    key: "contacts_accounts",
    parentKey: "contacts_legacy",
    kind: "model",
    label: "Accounts",
    labelAr: "الحسابات",
    icon: "Building2",
    modelApiName: "company_account",
    sequence: 10,
  }),
  menu({
    key: "contacts_contacts",
    parentKey: "contacts_legacy",
    kind: "model",
    label: "Contacts",
    labelAr: "جهات الاتصال",
    icon: "Contact",
    modelApiName: "contact",
    sequence: 20,
  }),
  menu({
    key: "contacts_configuration",
    kind: "folder",
    label: "Configuration",
    labelAr: "الإعدادات",
    icon: "Settings",
    sequence: 90,
  }),
  menu({
    key: "contacts_titles",
    parentKey: "contacts_configuration",
    kind: "model",
    label: "Titles",
    labelAr: "الألقاب",
    icon: "Award",
    modelApiName: "contact_title",
    sequence: 10,
  }),
  menu({
    key: "contacts_tags",
    parentKey: "contacts_configuration",
    kind: "model",
    label: "Tags",
    labelAr: "الوسوم",
    icon: "Tags",
    modelApiName: "partner_tag",
    sequence: 20,
  }),
  menu({
    key: "contacts_bank_accounts",
    parentKey: "contacts_configuration",
    kind: "model",
    label: "Bank Accounts",
    labelAr: "الحسابات البنكية",
    icon: "Landmark",
    modelApiName: "partner_bank",
    sequence: 30,
  }),
];
