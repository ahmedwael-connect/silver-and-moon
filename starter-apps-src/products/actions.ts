import { action } from "@silvermoon/sdk";

export const actions = [
  action({
    modelApiName: "product",
    scriptName: "generate_variants",
    name: "generate_variants",
    label: "Generate Variants",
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
  action({
    modelApiName: "product",
    scriptName: "seed_product_defaults",
    name: "seed_product_defaults",
    label: "Seed Default UoMs & Categories",
    placement: "list",
    variant: "secondary",
    requiredPermission: "create",
    allowedRoles: [],
    visibilityExpr: null,
    confirmTitle: "Seed Product Defaults?",
    confirmMessage:
      "Idempotently creates standard UoM categories, units of measure, and base product categories.",
    position: 1,
    enabled: true,
  }),
];
