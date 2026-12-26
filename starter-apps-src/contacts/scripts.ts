import { script } from "@silvermoon/sdk";

export const scripts = [
  script({
    name: "open_quick_order_wizard",
    label: "Open Quick Order Wizard",
    trigger: "action",
    modelApiName: "contact",
    watchFields: null,
    sourceTs: `const contactName = String(ctx.record.full_name ?? "");
ui.openWizard("quick_order_wizard", {
  title: contactName ? "Order for " + contactName : "New Sales Order",
  quantity: 1,
  unit_price: "100.00",
  order_date: new Date().toISOString().slice(0, 10),
});
return {};
`,
    enabled: true,
  }),
  script({
    name: "submit_quick_order_wizard",
    label: "Submit Quick Order Wizard",
    trigger: "action",
    modelApiName: null,
    watchFields: null,
    sourceTs: `const customerId = (ctx as unknown as { recordId?: string }).recordId;
if (!customerId) {
  abort("VALIDATION_ERROR", "Contact ID is required to create a sales order");
}
const wiz = (ctx as unknown as { wizard?: Record<string, unknown> }).wizard ?? {};
const title = String(wiz.title ?? "").trim();
if (!title) {
  abort("VALIDATION_ERROR", "Order title is required");
}
let created: Record<string, unknown>;
try {
  created = db.create("sales", "sales_order", {
    title,
    customer_id: String(customerId),
    quantity: Number(wiz.quantity ?? 1),
    unit_price: String(wiz.unit_price ?? "0.00"),
    order_date: String(wiz.order_date ?? new Date().toISOString().slice(0, 10)),
    ...(wiz.notes ? { notes: String(wiz.notes) } : {}),
  });
} catch (err) {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes("MODEL_NOT_FOUND")) {
    abort("SALES_APP_NOT_INSTALLED", "Sales app is not installed. Install Sales to create quick orders.");
  }
  throw err;
}
ui.toast("Created sales order " + String(created.order_number ?? created.title), "success");
ui.refresh();
return { createdOrderId: created.id };
`,
    enabled: true,
  }),
  script({
    name: "partner_normalize_and_guard_create",
    label: "Normalize & Guard Partner (Create)",
    trigger: "before_create",
    modelApiName: "partner",
    watchFields: null,
    sourceTs: `const rec = ctx.record;
const patch: Record<string, unknown> = {};
if (typeof rec.email === "string") {
  const normalized = rec.email.trim().toLowerCase();
  if (normalized !== rec.email) {
    patch.email = normalized;
  }
}
if (rec.parent_id && rec.id && String(rec.parent_id) === String(rec.id)) {
  abort("CIRCULAR_PARENT", "A partner cannot be its own parent company.");
}
return patch;
`,
    enabled: true,
  }),
  script({
    name: "partner_normalize_and_guard_update",
    label: "Normalize & Guard Partner (Update)",
    trigger: "before_update",
    modelApiName: "partner",
    watchFields: null,
    sourceTs: `const rec = ctx.record;
const currentId = ctx.recordId ?? (rec.id ? String(rec.id) : null);
const patch: Record<string, unknown> = {};
if (typeof rec.email === "string") {
  const normalized = rec.email.trim().toLowerCase();
  if (normalized !== rec.email) {
    patch.email = normalized;
  }
}
if (rec.parent_id && currentId && String(rec.parent_id) === String(currentId)) {
  abort("CIRCULAR_PARENT", "A partner cannot be its own parent company.");
}
return patch;
`,
    enabled: true,
  }),
  script({
    name: "seed_contact_defaults",
    label: "Seed Contact Defaults",
    trigger: "action",
    modelApiName: "partner",
    watchFields: null,
    sourceTs: `const defaultTitles: Array<{ name: string; shortcut: string }> = [
  { name: "Mr.", shortcut: "Mr" },
  { name: "Mrs.", shortcut: "Mrs" },
  { name: "Ms.", shortcut: "Ms" },
  { name: "Dr.", shortcut: "Dr" },
  { name: "Eng.", shortcut: "Eng" },
];
const defaultTags: Array<{ name: string; color: string }> = [
  { name: "VIP", color: "success" },
  { name: "Wholesale", color: "info" },
  { name: "Retail", color: "secondary" },
  { name: "Export", color: "warning" },
  { name: "Supplier", color: "default" },
];

let createdTitles = 0;
for (const t of defaultTitles) {
  const existing = db.query("contacts", "contact_title", {
    filter: { field: "name", op: "eq", value: t.name },
    limit: 1,
  });
  if (existing.data.length === 0) {
    db.create("contacts", "contact_title", { name: t.name, shortcut: t.shortcut });
    createdTitles += 1;
  }
}

let createdTags = 0;
for (const tag of defaultTags) {
  const existing = db.query("contacts", "partner_tag", {
    filter: { field: "name", op: "eq", value: tag.name },
    limit: 1,
  });
  if (existing.data.length === 0) {
    db.create("contacts", "partner_tag", { name: tag.name, color: tag.color });
    createdTags += 1;
  }
}

ui.toast(
  "Seeded " + String(createdTitles) + " titles and " + String(createdTags) + " tags.",
  "success",
);
ui.refresh();
return { createdTitles, createdTags };
`,
    enabled: true,
  }),
];
