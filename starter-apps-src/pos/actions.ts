import { action } from "@silvermoon/sdk";

export const actions = [
  action({
    modelApiName: "pos_order",
    scriptName: "complete_pos_order",
    name: "complete_pos_order",
    label: "Complete Order",
    placement: "form",
    variant: "default",
    requiredPermission: "update",
    allowedRoles: [],
    visibilityExpr: "status == 'draft'",
    confirmTitle: null,
    confirmMessage: null,
    position: 0,
    enabled: true,
  }),
  action({
    modelApiName: "pos_session",
    scriptName: "close_pos_session",
    name: "close_pos_session",
    label: "Close & Post Session",
    placement: "form",
    variant: "destructive",
    requiredPermission: "update",
    allowedRoles: [],
    visibilityExpr: "status == 'open'",
    confirmTitle: "Close POS Session",
    confirmMessage:
      "Close this session, calculate expected cash & variance, and post the closing journal entry if accounting is configured?",
    position: 0,
    enabled: true,
  }),
];
