import { sequence, rule, wizard, permission, savedView, customView } from "@silvermoon/sdk";

export const sequences = [
  sequence({
    name: "sales_order_seq",
    label: "Sales Order Sequence",
    prefix: "SO-{YYYY}-",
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
    modelApiName: "sales_order",
    name: "valid_discount_pct",
    label: "Max Discount 50%",
    kind: "validation",
    targetField: null,
    watchField: null,
    expression: "discount_pct == null || discount_pct <= 50",
    conditionExpr: null,
    message: "Discount percentage cannot exceed 50%",
    uiEffect: null,
    enabled: true,
  }),
  rule({
    modelApiName: "sales_order",
    name: "valid_quantity",
    label: "Minimum Quantity 1",
    kind: "validation",
    targetField: null,
    watchField: null,
    expression: "quantity >= 1",
    conditionExpr: null,
    message: "Quantity must be at least 1",
    uiEffect: null,
    enabled: true,
  }),
  rule({
    modelApiName: "sales_order",
    name: "valid_tax_rate",
    label: "Valid Tax Rate Range",
    kind: "validation",
    targetField: null,
    watchField: null,
    expression: "tax_rate == null || (tax_rate >= 0 && tax_rate <= 100)",
    conditionExpr: null,
    message: "Tax rate must be between 0 and 100",
    uiEffect: null,
    enabled: true,
  }),
];

export const wizards = [
  wizard({
    scriptName: "submit_apply_discount_wizard",
    name: "apply_discount_wizard",
    title: "Apply Discount",
    description: "Apply a percentage discount with an approval reason.",
    submitLabel: "Apply Discount",
    fields: [
      {
        apiName: "discount_pct",
        label: "Discount (%)",
        type: "decimal",
        required: true,
        config: {
          precision: 5,
          scale: 2,
        },
      },
      {
        apiName: "reason",
        label: "Approval Reason",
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
    modelApiName: "product",
    canRead: true,
    canCreate: true,
    canUpdate: true,
    canDelete: false,
  }),
  permission({
    role: "viewer",
    modelApiName: "product",
    canRead: true,
    canCreate: false,
    canUpdate: false,
    canDelete: false,
  }),
  permission({
    role: "user",
    modelApiName: "sales_order",
    canRead: true,
    canCreate: true,
    canUpdate: true,
    canDelete: false,
  }),
  permission({
    role: "viewer",
    modelApiName: "sales_order",
    canRead: true,
    canCreate: false,
    canUpdate: false,
    canDelete: false,
  }),
  permission({
    role: "user",
    modelApiName: "sales_order_line",
    canRead: true,
    canCreate: true,
    canUpdate: true,
    canDelete: false,
  }),
  permission({
    role: "viewer",
    modelApiName: "sales_order_line",
    canRead: true,
    canCreate: false,
    canUpdate: false,
    canDelete: false,
  }),
  permission({
    role: "user",
    modelApiName: "sales_team",
    canRead: true,
    canCreate: true,
    canUpdate: true,
    canDelete: false,
  }),
  permission({
    role: "viewer",
    modelApiName: "sales_team",
    canRead: true,
    canCreate: false,
    canUpdate: false,
    canDelete: false,
  }),
  permission({
    role: "user",
    modelApiName: "pricelist",
    canRead: true,
    canCreate: true,
    canUpdate: true,
    canDelete: false,
  }),
  permission({
    role: "viewer",
    modelApiName: "pricelist",
    canRead: true,
    canCreate: false,
    canUpdate: false,
    canDelete: false,
  }),
  permission({
    role: "user",
    modelApiName: "pricelist_item",
    canRead: true,
    canCreate: true,
    canUpdate: true,
    canDelete: false,
  }),
  permission({
    role: "viewer",
    modelApiName: "pricelist_item",
    canRead: true,
    canCreate: false,
    canUpdate: false,
    canDelete: false,
  }),
];

export const savedViews = [
  savedView({
    modelApiName: "sales_order",
    name: "orders_pipeline",
    label: "Orders Pipeline",
    isDefault: true,
    config: {
      sort: [
        {
          field: "order_date",
          direction: "desc",
        },
      ],
      viewMode: "kanban",
      groupBy: "status",
    },
  }),
  savedView({
    modelApiName: "sales_order",
    name: "orders_calendar",
    label: "Orders Calendar",
    isDefault: false,
    config: {
      viewMode: "calendar",
      dateField: "order_date",
    },
  }),
];

export const customViews = [
  customView({
    apiName: "pos_terminal",
    label: "POS Terminal",
    description: "Live sandboxed Point of Sale custom view powered by window.sm bridge.",
    icon: "ShoppingBag",
    sourceHtml:
      '<div class="pos-shell">\n  <header class="pos-header">\n    <h1>Silver &amp; Moon POS</h1>\n    <span id="pos-status" class="pos-badge">Ready</span>\n  </header>\n  <main id="pos-products" class="pos-grid"></main>\n</div>',
    sourceCss:
      ".pos-shell { font-family: system-ui, sans-serif; padding: 1.5rem; }\n.pos-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem; }\n.pos-badge { background: #10b981; color: #fff; padding: 0.25rem 0.75rem; border-radius: 9999px; font-size: 0.75rem; }\n.pos-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 1rem; }\n.pos-card { border: 1px solid var(--sm-border); border-radius: 0.75rem; padding: 1rem; background: var(--sm-card); }\n.pos-empty { grid-column: 1 / -1; border: 1px dashed var(--sm-border); border-radius: 0.75rem; padding: 2rem; text-align: center; color: var(--sm-muted-fg); background: var(--sm-card); }",
    sourceTs:
      'async function loadProducts(): Promise<void> {\n  const grid = document.getElementById("pos-products");\n  const status = document.getElementById("pos-status");\n  if (!grid || !window.sm) return;\n  const res = await window.sm.data.list("product", { limit: 24 });\n  const rows = Array.isArray(res.data) ? res.data : [];\n  if (status) {\n    status.textContent = rows.length + " products";\n  }\n  grid.innerHTML = "";\n  if (rows.length === 0) {\n    const empty = document.createElement("div");\n    empty.className = "pos-empty";\n    empty.textContent = "No products yet — create a Product in Sales to see it here.";\n    grid.appendChild(empty);\n    return;\n  }\n  for (const row of rows) {\n    const card = document.createElement("div");\n    card.className = "pos-card";\n    const title = document.createElement("strong");\n    title.textContent = String(row.name ?? row.sku ?? "Product");\n    const price = document.createElement("div");\n    price.textContent = String(row.unit_price ?? "0.00") + " EGP";\n    card.appendChild(title);\n    card.appendChild(price);\n    grid.appendChild(card);\n  }\n}\nvoid loadProducts();',
    allowedRoles: [],
    fullScreen: true,
    enabled: true,
  }),
];
