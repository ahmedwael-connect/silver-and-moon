import { script } from "@silvermoon/sdk";

export const scripts = [
  script({
    name: "duplicate_sales_order",
    label: "Duplicate Sales Order",
    trigger: "action",
    modelApiName: "sales_order",
    watchFields: null,
    sourceTs: `const src = ctx.record;
const created = db.create("sales", "sales_order", {
  title: "Copy of " + String(src.title ?? "Order"),
  customer_id: src.customer_id,
  ...(src.account_id ? { account_id: src.account_id } : {}),
  ...(src.product_id ? { product_id: src.product_id } : {}),
  status: "draft",
  priority: src.priority ?? "medium",
  order_date: src.order_date,
  quantity: src.quantity ?? 1,
  unit_price: src.unit_price ?? "0.00",
  discount_pct: src.discount_pct ?? "0.00",
  tax_rate: src.tax_rate ?? "14.00",
  ...(src.notes ? { notes: src.notes } : {}),
});
ui.toast("Duplicated order as " + String(created.order_number ?? created.title), "success");
ui.refresh();
return { duplicatedOrderId: created.id, orderNumber: created.order_number };
`,
    enabled: true,
  }),
  script({
    name: "open_apply_discount_wizard",
    label: "Open Apply Discount Wizard",
    trigger: "action",
    modelApiName: "sales_order",
    watchFields: null,
    sourceTs: `ui.openWizard("apply_discount_wizard", {
  discount_pct: String(ctx.record.discount_pct ?? "0.00"),
});
return {};
`,
    enabled: true,
  }),
  script({
    name: "sales_order_before_create",
    label: "Sales Order Before Create",
    trigger: "before_create",
    modelApiName: "sales_order",
    watchFields: null,
    sourceTs: `const rec = ctx.record;
const patch: Record<string, unknown> = {};
if (!rec.order_number || String(rec.order_number).trim() === "") {
  patch.order_number = seq.next("sales_order_seq");
}
if (rec.customer_id && !rec.account_id) {
  const contact = db.get("contacts", "contact", String(rec.customer_id));
  if (contact && contact.account_id) {
    patch.account_id = contact.account_id;
  }
}
const qty = new Decimal(String(rec.quantity ?? 1));
const price = new Decimal(String(rec.unit_price ?? "0.00"));
const disc = new Decimal(String(rec.discount_pct ?? "0.00"));
const rate = new Decimal(String(rec.tax_rate ?? "14.00"));
const gross = qty.mul(price);
const factor = new Decimal("1").sub(disc.div("100", 6, "HALF_UP"));
const subtotal = gross.mul(factor).round(2, "HALF_UP");
const taxAmount = subtotal.mul(rate).div("100", 6, "HALF_UP").round(2, "HALF_UP");
const total = subtotal.add(taxAmount).round(2, "HALF_UP");
patch.subtotal = subtotal.toFixed(2);
patch.tax_amount = taxAmount.toFixed(2);
patch.total = total.toFixed(2);
return patch;
`,
    enabled: true,
  }),
  script({
    name: "sales_order_before_update",
    label: "Sales Order Before Update",
    trigger: "before_update",
    modelApiName: "sales_order",
    watchFields: null,
    sourceTs: `const rec = ctx.record;
const prev = ctx.previous ?? {};
const qty = new Decimal(String(rec.quantity ?? prev.quantity ?? 1));
const price = new Decimal(String(rec.unit_price ?? prev.unit_price ?? "0.00"));
const disc = new Decimal(String(rec.discount_pct ?? prev.discount_pct ?? "0.00"));
const rate = new Decimal(String(rec.tax_rate ?? prev.tax_rate ?? "14.00"));
const gross = qty.mul(price);
const factor = new Decimal("1").sub(disc.div("100", 6, "HALF_UP"));
const subtotal = gross.mul(factor).round(2, "HALF_UP");
const taxAmount = subtotal.mul(rate).div("100", 6, "HALF_UP").round(2, "HALF_UP");
const total = subtotal.add(taxAmount).round(2, "HALF_UP");
return {
  subtotal: subtotal.toFixed(2),
  tax_amount: taxAmount.toFixed(2),
  total: total.toFixed(2),
};
`,
    enabled: true,
  }),
  script({
    name: "sales_order_field_change",
    label: "Sales Order Field Change",
    trigger: "field_change",
    modelApiName: "sales_order",
    watchFields: [
      "product_id",
      "customer_id",
      "quantity",
      "unit_price",
      "discount_pct",
      "tax_rate",
    ],
    sourceTs: `const changed = (ctx as unknown as { field?: string }).field ?? ctx.changedField;
const rec = ctx.record;
const patch: Record<string, unknown> = {};
let unitPrice = rec.unit_price ?? "0.00";
let taxRate = rec.tax_rate ?? "14.00";
if (changed === "product_id" && rec.product_id) {
  const product = db.get("sales", "product", String(rec.product_id));
  if (product) {
    unitPrice = product.unit_price ?? unitPrice;
    taxRate = product.tax_rate ?? taxRate;
    patch.unit_price = unitPrice;
    patch.tax_rate = taxRate;
  }
}
if (changed === "customer_id" && rec.customer_id) {
  const contact = db.get("contacts", "contact", String(rec.customer_id));
  if (contact && contact.account_id) {
    patch.account_id = contact.account_id;
  }
}
const qty = new Decimal(String(rec.quantity ?? 1));
const price = new Decimal(String(unitPrice));
const disc = new Decimal(String(rec.discount_pct ?? "0.00"));
const rate = new Decimal(String(taxRate));
const gross = qty.mul(price);
const factor = new Decimal("1").sub(disc.div("100", 6, "HALF_UP"));
const subtotal = gross.mul(factor).round(2, "HALF_UP");
const taxAmount = subtotal.mul(rate).div("100", 6, "HALF_UP").round(2, "HALF_UP");
const total = subtotal.add(taxAmount).round(2, "HALF_UP");
patch.subtotal = subtotal.toFixed(2);
patch.tax_amount = taxAmount.toFixed(2);
patch.total = total.toFixed(2);
return patch;
`,
    enabled: true,
  }),
  script({
    name: "submit_apply_discount_wizard",
    label: "Submit Apply Discount Wizard",
    trigger: "action",
    modelApiName: null,
    watchFields: null,
    sourceTs: `const recordId = (ctx as unknown as { recordId?: string }).recordId;
if (!recordId) {
  abort("VALIDATION_ERROR", "Sales order ID is required");
}
const wiz = (ctx as unknown as { wizard?: Record<string, unknown> }).wizard ?? {};
const discountPct = String(wiz.discount_pct ?? "0.00");
const reason = String(wiz.reason ?? "").trim();
const order = db.get("sales", "sales_order", String(recordId));
if (!order) {
  abort("NOT_FOUND", "Sales order not found");
}
const prevNotes = order.notes ? String(order.notes) + "\\n" : "";
const nextNotes = prevNotes + "Discount " + discountPct + "%: " + reason;
const updated = db.update("sales", "sales_order", String(recordId), {
  discount_pct: discountPct,
  notes: nextNotes,
});
ui.toast("Applied " + discountPct + "% discount", "success");
ui.refresh();
return { orderId: updated.id, total: updated.total };
`,
    enabled: true,
  }),
  script({
    name: "summarize_order_v4",
    label: "Summarize Order (LunarScript v4)",
    trigger: "action",
    modelApiName: "sales_order",
    sourceTs: `const rows = lines("order_lines");
const computedTotal = rows.length > 0 ? calc.sum(rows, "total") : calc.round(record.total ?? 0, 2);
const customer = rel("customer_id");
const customerName = customer && typeof customer.full_name === "string" ? customer.full_name : "Customer";
chatter.note(\`Order summary for \${customerName}: \${calc.money(computedTotal)}\`);
ui.toast(\`Total: \${calc.money(computedTotal)}\`, "success").refresh();`,
    enabled: true,
  }),
];
