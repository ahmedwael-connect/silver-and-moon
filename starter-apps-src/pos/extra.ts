import { customView, menu, permission, sequence, setting } from "@silvermoon/sdk";
import { posRegisterCss, posRegisterHtml, posRegisterTsx } from "./views/pos_register_source.js";
import {
  sessionSummaryCss,
  sessionSummaryHtml,
  sessionSummaryTsx,
} from "./views/session_summary_source.js";

export const sequences = [
  sequence({
    name: "pos_order_seq",
    label: "POS Order Sequence",
    prefix: "POS-{YYYY}-",
    suffix: "",
    padding: 4,
    step: 1,
    startValue: 1,
    resetPeriod: "yearly",
    enabled: true,
  }),
];

export const settingDefinitions = [
  setting({
    key: "default_tax_rate",
    label: "Default VAT Rate (%)",
    description: "Applied automatically to POS register orders.",
    fieldType: "number",
    options: [],
    defaultValue: 14,
    groupName: "Register",
    sequence: 1,
  }),
  setting({
    key: "receipt_footer",
    label: "Receipt Footer Text",
    description: "Printed at the bottom of thermal receipts.",
    fieldType: "text",
    options: [],
    defaultValue: "Thank you for your business!",
    groupName: "Receipts",
    sequence: 2,
  }),
];

export const permissions = [
  permission({
    role: "user",
    modelApiName: "pos_session",
    canRead: true,
    canCreate: true,
    canUpdate: true,
    canDelete: false,
  }),
  permission({
    role: "viewer",
    modelApiName: "pos_session",
    canRead: true,
    canCreate: false,
    canUpdate: false,
    canDelete: false,
  }),
  permission({
    role: "user",
    modelApiName: "pos_order",
    canRead: true,
    canCreate: true,
    canUpdate: true,
    canDelete: false,
  }),
  permission({
    role: "viewer",
    modelApiName: "pos_order",
    canRead: true,
    canCreate: false,
    canUpdate: false,
    canDelete: false,
  }),
  permission({
    role: "user",
    modelApiName: "pos_order_line",
    canRead: true,
    canCreate: true,
    canUpdate: true,
    canDelete: true,
  }),
  permission({
    role: "viewer",
    modelApiName: "pos_order_line",
    canRead: true,
    canCreate: false,
    canUpdate: false,
    canDelete: false,
  }),
];

export const menus = [
  menu({
    key: "pos_orders_menu",
    label: "Orders",
    kind: "model",
    modelApiName: "pos_order",
    icon: "Receipt",
    position: 1,
  }),
  menu({
    key: "pos_sessions_menu",
    label: "Sessions",
    kind: "model",
    modelApiName: "pos_session",
    icon: "Clock",
    position: 2,
  }),
];

export const customViews = [
  customView({
    apiName: "pos_register",
    label: "POS Register",
    description:
      "Full-screen TSX Point of Sale register with barcode search, cart discounts, cash/card checkout, and thermal receipt preview.",
    icon: "ShoppingBag",
    sourceHtml: posRegisterHtml,
    sourceCss: posRegisterCss,
    sourceTs: posRegisterTsx,
    allowedRoles: [],
    fullScreen: true,
    mountMode: "page",
    enabled: true,
  }),
  customView({
    apiName: "session_summary",
    label: "Session Summary",
    description: "Live shift totals and cash/card breakdown widget embedded on POS Sessions.",
    icon: "BarChart3",
    sourceHtml: sessionSummaryHtml,
    sourceCss: sessionSummaryCss,
    sourceTs: sessionSummaryTsx,
    allowedRoles: [],
    fullScreen: false,
    mountMode: "form_widget",
    targetModelApiName: "pos_session",
    enabled: true,
  }),
];
