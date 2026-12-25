import { action } from "@silvermoon/sdk";

export const actions = [
  action({
    modelApiName: "contact",
    scriptName: "open_quick_order_wizard",
    name: "quick_create_order",
    label: "Quick Create Order",
    placement: "form",
    variant: "default",
    requiredPermission: "read",
    allowedRoles: [],
    visibilityExpr: null,
    confirmTitle: null,
    confirmMessage: null,
    position: 0,
    enabled: true,
  }),
];
