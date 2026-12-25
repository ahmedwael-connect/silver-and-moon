import { sequence, rule, wizard, permission, savedView } from "@silvermoon/sdk";

export const sequences = [
  sequence({
    name: "stock_move_seq",
    label: "Stock Move Sequence",
    prefix: "MOV-{YYYY}-",
    suffix: "",
    padding: 4,
    step: 1,
    startValue: 1,
    resetPeriod: "yearly",
    enabled: true,
  }),
];

export const rules = [
  rule({
    modelApiName: "stock_move",
    name: "valid_move_quantity",
    label: "Positive Move Quantity",
    kind: "validation",
    targetField: null,
    watchField: null,
    expression: "quantity > 0",
    conditionExpr: null,
    message: "Quantity must be greater than zero",
    uiEffect: null,
    enabled: true,
  }),
];

export const wizards = [
  wizard({
    scriptName: "submit_stock_adjustment_wizard",
    name: "stock_adjustment_wizard",
    title: "Adjust Stock",
    description: "Adjust stock on hand to a new physical count with a reason.",
    submitLabel: "Apply Adjustment",
    fields: [
      {
        apiName: "new_qty",
        label: "New Quantity on Hand",
        type: "number",
        required: true,
        config: {},
      },
      {
        apiName: "reason",
        label: "Adjustment Reason",
        type: "text",
        required: true,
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
    modelApiName: "warehouse",
    canRead: true,
    canCreate: true,
    canUpdate: true,
    canDelete: false,
  }),
  permission({
    role: "viewer",
    modelApiName: "warehouse",
    canRead: true,
    canCreate: false,
    canUpdate: false,
    canDelete: false,
  }),
  permission({
    role: "user",
    modelApiName: "stock_level",
    canRead: true,
    canCreate: true,
    canUpdate: true,
    canDelete: false,
  }),
  permission({
    role: "viewer",
    modelApiName: "stock_level",
    canRead: true,
    canCreate: false,
    canUpdate: false,
    canDelete: false,
  }),
  permission({
    role: "user",
    modelApiName: "stock_move",
    canRead: true,
    canCreate: true,
    canUpdate: true,
    canDelete: false,
  }),
  permission({
    role: "viewer",
    modelApiName: "stock_move",
    canRead: true,
    canCreate: false,
    canUpdate: false,
    canDelete: false,
  }),
];

export const savedViews = [
  savedView({
    modelApiName: "stock_move",
    name: "moves_board",
    label: "Stock Moves Board",
    isDefault: true,
    config: {
      sort: [
        {
          field: "move_date",
          direction: "desc",
        },
      ],
      viewMode: "kanban",
      groupBy: "status",
    },
  }),
  savedView({
    modelApiName: "stock_level",
    name: "stock_overview",
    label: "Stock Overview",
    isDefault: true,
    config: {
      sort: [
        {
          field: "qty_on_hand",
          direction: "asc",
        },
      ],
      viewMode: "table",
    },
  }),
];
