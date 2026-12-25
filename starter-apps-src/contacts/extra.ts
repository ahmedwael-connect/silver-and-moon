import { wizard, permission, savedView } from "@silvermoon/sdk";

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
];
