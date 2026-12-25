import { script } from "@silvermoon/sdk";

export const scripts = [
  script({
    name: "invoice_before_create",
    label: "Invoice Before Create",
    trigger: "before_create",
    modelApiName: "invoice",
    watchFields: null,
    sourceTs: `const rec = ctx.record;
const patch: Record<string, unknown> = {};
if (!rec.invoice_number || String(rec.invoice_number).trim() === "") {
  patch.invoice_number = seq.next("invoice_seq");
}
if (rec.customer_id && !rec.account_id) {
  const contact = db.get("contacts", "contact", String(rec.customer_id));
  if (contact && contact.account_id) {
    patch.account_id = contact.account_id;
  }
}
const subtotal = new Decimal(String(rec.subtotal ?? "0.00")).round(2, "HALF_UP");
const rate = new Decimal(String(rec.tax_rate ?? "14.00"));
const taxAmount = subtotal.mul(rate).div("100", 6, "HALF_UP").round(2, "HALF_UP");
const total = subtotal.add(taxAmount).round(2, "HALF_UP");
const paid = new Decimal(String(rec.amount_paid ?? "0.00")).round(2, "HALF_UP");
const balanceDue = total.sub(paid).round(2, "HALF_UP");
patch.subtotal = subtotal.toFixed(2);
patch.tax_amount = taxAmount.toFixed(2);
patch.total = total.toFixed(2);
patch.amount_paid = paid.toFixed(2);
patch.balance_due = balanceDue.toFixed(2);
return patch;
`,
    enabled: true,
  }),
  script({
    name: "invoice_before_update",
    label: "Invoice Before Update",
    trigger: "before_update",
    modelApiName: "invoice",
    watchFields: null,
    sourceTs: `const rec = ctx.record;
const prev = ctx.previous ?? {};
const subtotal = new Decimal(String(rec.subtotal ?? prev.subtotal ?? "0.00")).round(2, "HALF_UP");
const rate = new Decimal(String(rec.tax_rate ?? prev.tax_rate ?? "14.00"));
const taxAmount = subtotal.mul(rate).div("100", 6, "HALF_UP").round(2, "HALF_UP");
const total = subtotal.add(taxAmount).round(2, "HALF_UP");
const paid = new Decimal(String(rec.amount_paid ?? prev.amount_paid ?? "0.00")).round(2, "HALF_UP");
const balanceDue = total.sub(paid).round(2, "HALF_UP");
return {
  subtotal: subtotal.toFixed(2),
  tax_amount: taxAmount.toFixed(2),
  total: total.toFixed(2),
  amount_paid: paid.toFixed(2),
  balance_due: balanceDue.toFixed(2),
};
`,
    enabled: true,
  }),
  script({
    name: "invoice_field_change",
    label: "Invoice Field Change",
    trigger: "field_change",
    modelApiName: "invoice",
    watchFields: ["customer_id", "sales_order_id", "subtotal", "tax_rate", "amount_paid"],
    sourceTs: `const changed = (ctx as unknown as { field?: string }).field ?? ctx.changedField;
const rec = ctx.record;
const patch: Record<string, unknown> = {};
let subtotalStr = String(rec.subtotal ?? "0.00");
let taxRateStr = String(rec.tax_rate ?? "14.00");
if (changed === "sales_order_id" && rec.sales_order_id) {
  const so = db.get("sales", "sales_order", String(rec.sales_order_id));
  if (so) {
    if (so.customer_id) patch.customer_id = so.customer_id;
    if (so.account_id) patch.account_id = so.account_id;
    if (so.subtotal !== undefined && so.subtotal !== null) {
      subtotalStr = String(so.subtotal);
      patch.subtotal = subtotalStr;
    }
    if (so.tax_rate !== undefined && so.tax_rate !== null) {
      taxRateStr = String(so.tax_rate);
      patch.tax_rate = taxRateStr;
    }
  }
}
if (changed === "customer_id" && rec.customer_id) {
  const contact = db.get("contacts", "contact", String(rec.customer_id));
  if (contact && contact.account_id) {
    patch.account_id = contact.account_id;
  }
}
const subtotal = new Decimal(subtotalStr).round(2, "HALF_UP");
const rate = new Decimal(taxRateStr);
const taxAmount = subtotal.mul(rate).div("100", 6, "HALF_UP").round(2, "HALF_UP");
const total = subtotal.add(taxAmount).round(2, "HALF_UP");
const paid = new Decimal(String(rec.amount_paid ?? "0.00")).round(2, "HALF_UP");
const balanceDue = total.sub(paid).round(2, "HALF_UP");
patch.tax_amount = taxAmount.toFixed(2);
patch.total = total.toFixed(2);
patch.balance_due = balanceDue.toFixed(2);
return patch;
`,
    enabled: true,
  }),
  script({
    name: "journal_entry_before_create",
    label: "Journal Entry Before Create",
    trigger: "before_create",
    modelApiName: "journal_entry",
    watchFields: null,
    sourceTs: `const rec = ctx.record;
const patch: Record<string, unknown> = {};
if (!rec.entry_number || String(rec.entry_number).trim() === "") {
  patch.entry_number = seq.next("journal_entry_seq");
}
return patch;
`,
    enabled: true,
  }),
  script({
    name: "open_record_payment_wizard",
    label: "Open Record Payment Wizard",
    trigger: "action",
    modelApiName: "invoice",
    watchFields: null,
    sourceTs: `const today = new Date().toISOString().slice(0, 10);
ui.openWizard("record_payment_wizard", {
  amount: String(ctx.record.balance_due ?? "0.00"),
  method: "bank_transfer",
  payment_date: today,
});
return {};
`,
    enabled: true,
  }),
  script({
    name: "payment_before_create",
    label: "Payment Before Create",
    trigger: "before_create",
    modelApiName: "payment",
    watchFields: null,
    sourceTs: `const rec = ctx.record;
const patch: Record<string, unknown> = {};
if (!rec.payment_number || String(rec.payment_number).trim() === "") {
  patch.payment_number = seq.next("payment_seq");
}
return patch;
`,
    enabled: true,
  }),
  script({
    name: "post_journal_entry",
    label: "Post Journal Entry",
    trigger: "action",
    modelApiName: "journal_entry",
    watchFields: null,
    sourceTs: `const rec = ctx.record;
const res = db.query("accounting", "journal_line", {
  filter: { field: "entry_id", op: "eq", value: String(rec.id) },
  limit: 100,
});
const lines = res.data;
if (lines.length < 2) {
  abort("VALIDATION_ERROR", "Journal entry must have at least 2 lines before posting");
}
let totalDebit = new Decimal("0.00");
let totalCredit = new Decimal("0.00");
for (const line of lines) {
  totalDebit = totalDebit.add(new Decimal(String(line.debit ?? "0.00")));
  totalCredit = totalCredit.add(new Decimal(String(line.credit ?? "0.00")));
}
totalDebit = totalDebit.round(2, "HALF_UP");
totalCredit = totalCredit.round(2, "HALF_UP");
if (totalDebit.isZero()) {
  abort("VALIDATION_ERROR", "Journal entry total debit must be greater than zero");
}
if (!totalDebit.eq(totalCredit)) {
  abort("UNBALANCED_JOURNAL", "Unbalanced journal entry: debit " + totalDebit.toFixed(2) + " != credit " + totalCredit.toFixed(2));
}
db.update("accounting", "journal_entry", String(rec.id), {
  total_debit: totalDebit.toFixed(2),
  total_credit: totalCredit.toFixed(2),
});
ui.toast("Posted journal entry (" + totalDebit.toFixed(2) + ")", "success");
ui.refresh();
return { totalDebit: totalDebit.toFixed(2), totalCredit: totalCredit.toFixed(2) };
`,
    enabled: true,
  }),
  script({
    name: "submit_record_payment_wizard",
    label: "Submit Record Payment Wizard",
    trigger: "action",
    modelApiName: null,
    watchFields: null,
    sourceTs: `const recordId = (ctx as unknown as { recordId?: string }).recordId;
if (!recordId) {
  abort("VALIDATION_ERROR", "Invoice ID is required");
}
const wiz = (ctx as unknown as { wizard?: Record<string, unknown> }).wizard ?? {};
const amount = new Decimal(String(wiz.amount ?? "0.00")).round(2, "HALF_UP");
if (amount.lte("0.00")) {
  abort("VALIDATION_ERROR", "Payment amount must be greater than zero");
}
const inv = db.get("accounting", "invoice", String(recordId));
if (!inv) {
  abort("NOT_FOUND", "Invoice not found");
}
if (String(inv.status ?? "") !== "posted") {
  abort("INVALID_STATE", "Payments can only be recorded on posted invoices");
}
const currentBalance = new Decimal(String(inv.balance_due ?? "0.00")).round(2, "HALF_UP");
if (amount.gt(currentBalance)) {
  abort("OVERPAYMENT", "Payment amount (" + amount.toFixed(2) + ") exceeds balance due (" + currentBalance.toFixed(2) + ")");
}
const paymentDate = String(wiz.payment_date ?? new Date().toISOString().slice(0, 10));
const method = String(wiz.method ?? "bank_transfer");
const reference = wiz.reference ? String(wiz.reference) : "";
const payment = db.create("accounting", "payment", {
  invoice_id: String(recordId),
  payment_date: paymentDate,
  amount: amount.toFixed(2),
  method,
  ...(reference ? { reference } : {}),
});
const newAmountPaid = new Decimal(String(inv.amount_paid ?? "0.00")).add(amount).round(2, "HALF_UP");
const newBalanceDue = currentBalance.sub(amount).round(2, "HALF_UP");
db.update("accounting", "invoice", String(recordId), {
  amount_paid: newAmountPaid.toFixed(2),
  balance_due: newBalanceDue.toFixed(2),
});
ui.toast("Recorded payment " + String(payment.payment_number ?? "") + ". Balance due: " + newBalanceDue.toFixed(2), "success");
ui.refresh();
return {
  paymentId: payment.id,
  paymentNumber: payment.payment_number,
  amountPaid: newAmountPaid.toFixed(2),
  balanceDue: newBalanceDue.toFixed(2),
};
`,
    enabled: true,
  }),
  script({
    name: "post_invoice_v4",
    label: "Post Invoice (LunarScript v4)",
    trigger: "action",
    modelApiName: "invoice",
    sourceTs: `const balance = calc.round(record.balance_due ?? 0, 2);
workflow.go("post_invoice");
chatter.note(\`Invoice posted with balance \${calc.money(balance)}\`);
ui.toast(\`Invoice posted (\${calc.money(balance)})\`, "success").refresh();`,
    enabled: true,
  }),
];
