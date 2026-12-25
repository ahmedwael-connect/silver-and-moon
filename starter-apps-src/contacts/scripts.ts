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
];
