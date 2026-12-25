import { action } from "@silvermoon/sdk";

export const actions = [
  action({
    modelApiName: "invoice",
    scriptName: "open_record_payment_wizard",
    name: "record_payment",
    label: "Record Payment",
    placement: "form",
    variant: "default",
    requiredPermission: "update",
    allowedRoles: [],
    visibilityExpr: "status == 'posted' && balance_due > 0",
    confirmTitle: null,
    confirmMessage: null,
    position: 0,
    enabled: true,
  }),
];
