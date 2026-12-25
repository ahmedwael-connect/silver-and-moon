import { action } from "@silvermoon/sdk";

export const actions = [
  action({
    modelApiName: "stock_level",
    scriptName: "open_stock_adjustment_wizard",
    name: "adjust_stock",
    label: "Adjust Stock",
    placement: "form",
    variant: "default",
    requiredPermission: "update",
    allowedRoles: [],
    visibilityExpr: null,
    confirmTitle: null,
    confirmMessage: null,
    position: 0,
    enabled: true,
  }),
];
