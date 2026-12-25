import { action } from "@silvermoon/sdk";

export const actions = [
  action({
    modelApiName: "sales_order",
    scriptName: "open_apply_discount_wizard",
    name: "apply_discount",
    label: "Apply Discount",
    placement: "form",
    variant: "default",
    requiredPermission: "update",
    allowedRoles: [],
    visibilityExpr: "status != 'invoiced' && status != 'cancelled'",
    confirmTitle: null,
    confirmMessage: null,
    position: 0,
    enabled: true,
  }),
  action({
    modelApiName: "sales_order",
    scriptName: "duplicate_sales_order",
    name: "duplicate_order",
    label: "Duplicate Order",
    placement: "form",
    variant: "secondary",
    requiredPermission: "create",
    allowedRoles: [],
    visibilityExpr: null,
    confirmTitle: null,
    confirmMessage: null,
    position: 1,
    enabled: true,
  }),
];
