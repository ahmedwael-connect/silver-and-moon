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
  script({
    name: "accounting_tax_lib",
    label: "Accounting Tax & Fiscal Mapping Library",
    trigger: "library",
    modelApiName: null,
    watchFields: null,
    sourceTs: `export interface TaxSpec {
  amount_type?: "percent" | "fixed" | string;
  amount: string | number;
  price_include?: boolean;
}

export interface FiscalTaxMapSpec {
  tax_src_id: string;
  tax_dest_id?: string | null;
}

export interface TaxAmountsResult {
  base: string;
  tax: string;
  total: string;
}

function parseScaled(value: string | number | undefined | null): { scaled: bigint; scale: number } {
  const raw = String(value ?? "0").trim();
  if (!/^-?\\d+(\\.\\d+)?$/.test(raw)) {
    throw new Error("Invalid decimal value: " + raw);
  }
  const negative = raw.startsWith("-");
  const abs = negative ? raw.slice(1) : raw;
  const dotIdx = abs.indexOf(".");
  if (dotIdx === -1) {
    const v = BigInt(abs);
    return { scaled: negative ? -v : v, scale: 0 };
  }
  const intPart = abs.slice(0, dotIdx);
  const fracPart = abs.slice(dotIdx + 1);
  const v = BigInt((intPart || "0") + fracPart);
  return { scaled: negative ? -v : v, scale: fracPart.length };
}

function pow10(n: number): bigint {
  let out = 1n;
  for (let i = 0; i < n; i += 1) {
    out *= 10n;
  }
  return out;
}

function divRoundHalfUp(num: bigint, den: bigint): bigint {
  if (den <= 0n) {
    throw new Error("Division by zero");
  }
  const negative = num < 0n;
  const absNum = negative ? -num : num;
  const q = (absNum + den / 2n) / den;
  return negative ? -q : q;
}

function formatCents(cents: bigint): string {
  const negative = cents < 0n;
  const abs = negative ? -cents : cents;
  const intPart = abs / 100n;
  const fracPart = (abs % 100n).toString().padStart(2, "0");
  return (negative ? "-" : "") + intPart.toString() + "." + fracPart;
}

/**
 * Exact BigInt scaled-decimal tax calculation.
 * Never uses IEEE-754 floating-point arithmetic.
 */
export function computeTaxAmounts(
  unitPrice: string | number,
  qty: string | number,
  discountPct: string | number,
  tax: TaxSpec | null | undefined,
): TaxAmountsResult {
  const p = parseScaled(unitPrice);
  const q = parseScaled(qty);
  const d = parseScaled(discountPct ?? "0");

  // gross = unitPrice * qty * (100 - discountPct) / 100, rounded to 2dp cents
  const hundredScaled = 100n * pow10(d.scale);
  const discountFactorNum = hundredScaled - d.scaled;
  const grossNum = p.scaled * q.scaled * discountFactorNum * 100n;
  const grossDen = pow10(p.scale + q.scale + d.scale) * 100n;
  const grossCents = divRoundHalfUp(grossNum, grossDen);

  if (!tax) {
    const s = formatCents(grossCents);
    return { base: s, tax: "0.00", total: s };
  }

  const rate = parseScaled(tax.amount);
  const amountType = String(tax.amount_type ?? "percent");
  const priceInclude = Boolean(tax.price_include);

  if (amountType === "fixed") {
    // Fixed tax amount applies per unit quantity
    const taxCents = divRoundHalfUp(rate.scaled * q.scaled * 100n, pow10(rate.scale + q.scale));
    if (priceInclude) {
      const baseCents = grossCents - taxCents;
      return { base: formatCents(baseCents), tax: formatCents(taxCents), total: formatCents(grossCents) };
    }
    const totalCents = grossCents + taxCents;
    return { base: formatCents(grossCents), tax: formatCents(taxCents), total: formatCents(totalCents) };
  }

  // Percentage tax
  const rateDen = 100n * pow10(rate.scale);
  if (priceInclude) {
    const totalCents = grossCents;
    const baseCents = divRoundHalfUp(totalCents * rateDen, rateDen + rate.scaled);
    const taxCents = totalCents - baseCents;
    return { base: formatCents(baseCents), tax: formatCents(taxCents), total: formatCents(totalCents) };
  }

  const baseCents = grossCents;
  const taxCents = divRoundHalfUp(baseCents * rate.scaled, rateDen);
  const totalCents = baseCents + taxCents;
  return { base: formatCents(baseCents), tax: formatCents(taxCents), total: formatCents(totalCents) };
}

export function mapTaxForFiscalPosition(
  taxId: string | null | undefined,
  taxMaps: FiscalTaxMapSpec[] | null | undefined,
): string | null {
  if (!taxId) {
    return null;
  }
  if (!Array.isArray(taxMaps) || taxMaps.length === 0) {
    return taxId;
  }
  for (const m of taxMaps) {
    if (m.tax_src_id === taxId) {
      return m.tax_dest_id ?? null;
    }
  }
  return taxId;
}
`,
    enabled: true,
  }),
  script({
    name: "initialize_accounting",
    label: "Initialize Accounting Setup",
    trigger: "action",
    modelApiName: "gl_account",
    watchFields: null,
    sourceTs: `const params = ((ctx as unknown as { params?: Record<string, unknown> }).params ?? {});
const preset = String(params.preset ?? "ifrs").toLowerCase();
const currencyCode = preset === "us_gaap" ? "USD" : preset === "eg_vat" ? "EGP" : "EGP";
const countryCode = preset === "us_gaap" ? "US" : preset === "eg_vat" ? "EG" : "EG";

function findOne(model: string, field: string, value: string): Record<string, unknown> | null {
  const res = db.query("accounting", model, {
    filter: { field, op: "eq", value },
    limit: 1,
  });
  return res.data.length > 0 ? (res.data[0] as Record<string, unknown>) : null;
}

const accountSeeds: Array<{
  code: string;
  name: string;
  account_type: string;
  account_subtype: string;
  parentCode?: string;
  reconcilable?: boolean;
}> = [
  { code: "1000", name: "Assets", account_type: "asset", account_subtype: "asset_current" },
  { code: "1100", name: "Current Assets", account_type: "asset", account_subtype: "asset_current", parentCode: "1000" },
  { code: "1110", name: "Cash on Hand", account_type: "asset", account_subtype: "asset_cash", parentCode: "1100" },
  { code: "1120", name: "Bank Account", account_type: "asset", account_subtype: "asset_cash", parentCode: "1100" },
  { code: "1125", name: "Bank Suspense Account", account_type: "asset", account_subtype: "asset_current", parentCode: "1100", reconcilable: true },
  { code: "1130", name: "Accounts Receivable", account_type: "asset", account_subtype: "asset_receivable", parentCode: "1100", reconcilable: true },
  { code: "1140", name: "Inventory / Stock Valuation", account_type: "asset", account_subtype: "asset_current", parentCode: "1100" },
  { code: "1150", name: "Input VAT Receivable", account_type: "asset", account_subtype: "asset_current", parentCode: "1100" },
  { code: "1500", name: "Fixed Assets", account_type: "asset", account_subtype: "asset_fixed", parentCode: "1000" },
  { code: "2000", name: "Liabilities", account_type: "liability", account_subtype: "liability_current" },
  { code: "2100", name: "Current Liabilities", account_type: "liability", account_subtype: "liability_current", parentCode: "2000" },
  { code: "2110", name: "Accounts Payable", account_type: "liability", account_subtype: "liability_payable", parentCode: "2100", reconcilable: true },
  { code: "2120", name: "Output VAT Payable", account_type: "liability", account_subtype: "liability_current", parentCode: "2100" },
  { code: "2130", name: "Stock Interim (Received)", account_type: "liability", account_subtype: "liability_current", parentCode: "2100" },
  { code: "3000", name: "Equity", account_type: "equity", account_subtype: "equity" },
  { code: "3100", name: "Share Capital", account_type: "equity", account_subtype: "equity", parentCode: "3000" },
  { code: "3200", name: "Retained Earnings", account_type: "equity", account_subtype: "equity", parentCode: "3000" },
  { code: "4000", name: "Income", account_type: "revenue", account_subtype: "income" },
  { code: "4100", name: "Sales Revenue", account_type: "revenue", account_subtype: "income", parentCode: "4000" },
  { code: "4200", name: "Other Income", account_type: "revenue", account_subtype: "income_other", parentCode: "4000" },
  { code: "5000", name: "Cost of Goods Sold", account_type: "expense", account_subtype: "expense_cogs" },
  { code: "6000", name: "Operating Expenses", account_type: "expense", account_subtype: "expense" },
  { code: "6100", name: "Salaries & Wages", account_type: "expense", account_subtype: "expense", parentCode: "6000" },
  { code: "6200", name: "Rent & Utilities", account_type: "expense", account_subtype: "expense", parentCode: "6000" },
  { code: "6300", name: "Bank Fees & Charges", account_type: "expense", account_subtype: "expense", parentCode: "6000" },
  { code: "6400", name: "Depreciation Expense", account_type: "expense", account_subtype: "expense_depreciation", parentCode: "6000" },
];

const accountIds: Record<string, string> = {};
let accountsCreated = 0;

for (const seed of accountSeeds) {
  const existing = findOne("gl_account", "code", seed.code);
  if (existing && existing.id) {
    accountIds[seed.code] = String(existing.id);
    continue;
  }
  const parentId = seed.parentCode ? accountIds[seed.parentCode] : undefined;
  const created = db.create("accounting", "gl_account", {
    code: seed.code,
    name: seed.name,
    account_type: seed.account_type,
    account_subtype: seed.account_subtype,
    reconcilable: Boolean(seed.reconcilable),
    currency_code: currencyCode,
    is_active: true,
    deprecated: false,
    ...(parentId ? { parent_account_id: parentId } : {}),
  });
  accountIds[seed.code] = String(created.id);
  accountsCreated += 1;
}

const journalSeeds = [
  { code: "SAL", name: "Sales Journal", journal_type: "sales", defaultCode: "4100", prefix: "INV-" },
  { code: "PUR", name: "Purchase Journal", journal_type: "purchase", defaultCode: "5000", prefix: "BILL-" },
  { code: "BNK", name: "Bank Journal", journal_type: "bank", defaultCode: "1120", suspenseCode: "1125", prefix: "BNK-" },
  { code: "CSH", name: "Cash Journal", journal_type: "cash", defaultCode: "1110", suspenseCode: "1125", prefix: "CSH-" },
  { code: "MISC", name: "Miscellaneous Operations", journal_type: "misc", defaultCode: "6000", prefix: "MISC-" },
];

let journalsCreated = 0;
for (const j of journalSeeds) {
  if (findOne("journal", "code", j.code)) {
    continue;
  }
  db.create("accounting", "journal", {
    code: j.code,
    name: j.name,
    journal_type: j.journal_type,
    default_account_id: accountIds[j.defaultCode],
    ...(j.suspenseCode ? { suspense_account_id: accountIds[j.suspenseCode] } : {}),
    sequence_prefix: j.prefix,
    currency_code: currencyCode,
    active: true,
  });
  journalsCreated += 1;
}

const groupName = preset === "us_gaap" ? "US Sales Tax" : preset === "eg_vat" ? "EG VAT 14%" : "Standard VAT";
let taxGroup = findOne("tax_group", "name", groupName);
if (!taxGroup) {
  taxGroup = db.create("accounting", "tax_group", {
    name: groupName,
    country_code: countryCode,
    sequence: 10,
  });
}
const taxGroupId = String(taxGroup.id);

const taxSeeds =
  preset === "eg_vat"
    ? [
        { name: "VAT 14% (Sales)", tax_type: "sales", amount: "14.0000", accountCode: "2120" },
        { name: "VAT 14% (Purchase)", tax_type: "purchase", amount: "14.0000", accountCode: "1150" },
        { name: "Export 0% VAT", tax_type: "sales", amount: "0.0000", accountCode: "2120" },
      ]
    : preset === "us_gaap"
      ? [
          { name: "Sales Tax 8%", tax_type: "sales", amount: "8.0000", accountCode: "2120" },
          { name: "Purchase Tax 8%", tax_type: "purchase", amount: "8.0000", accountCode: "1150" },
          { name: "Tax Exempt 0%", tax_type: "sales", amount: "0.0000", accountCode: "2120" },
        ]
      : [
          { name: "Standard VAT 15% (Sales)", tax_type: "sales", amount: "15.0000", accountCode: "2120" },
          { name: "Standard VAT 15% (Purchase)", tax_type: "purchase", amount: "15.0000", accountCode: "1150" },
          { name: "Export 0% Tax", tax_type: "sales", amount: "0.0000", accountCode: "2120" },
        ];

let standardSalesTaxId: string | null = null;
let zeroExportTaxId: string | null = null;
let taxesCreated = 0;

for (const t of taxSeeds) {
  let taxRec = findOne("tax", "name", t.name);
  if (!taxRec) {
    taxRec = db.create("accounting", "tax", {
      name: t.name,
      tax_type: t.tax_type,
      amount_type: "percent",
      amount: t.amount,
      price_include: false,
      tax_group_id: taxGroupId,
      tax_account_id: accountIds[t.accountCode],
      refund_account_id: accountIds[t.accountCode],
      cash_basis: false,
      active: true,
    });
    taxesCreated += 1;
  }
  if (t.tax_type === "sales" && t.amount !== "0.0000" && !standardSalesTaxId) {
    standardSalesTaxId = String(taxRec.id);
  }
  if (t.amount === "0.0000" && !zeroExportTaxId) {
    zeroExportTaxId = String(taxRec.id);
  }
}

const termSeeds = [
  {
    name: "Immediate Payment",
    note: "Payment due immediately upon receipt.",
    lines: [{ value_type: "balance", value_amount: "0.00", nb_days: 0 }],
  },
  {
    name: "Net 15",
    note: "Payment due within 15 days.",
    lines: [{ value_type: "balance", value_amount: "0.00", nb_days: 15 }],
  },
  {
    name: "Net 30",
    note: "Payment due within 30 days.",
    lines: [{ value_type: "balance", value_amount: "0.00", nb_days: 30 }],
  },
  {
    name: "30/70 Split",
    note: "30% upfront, remaining 70% due in 30 days.",
    lines: [
      { value_type: "percent", value_amount: "30.00", nb_days: 0 },
      { value_type: "balance", value_amount: "0.00", nb_days: 30 },
    ],
  },
];

let termsCreated = 0;
for (const term of termSeeds) {
  if (findOne("payment_term", "name", term.name)) {
    continue;
  }
  const createdTerm = db.create("accounting", "payment_term", {
    name: term.name,
    note: term.note,
    active: true,
  });
  for (const line of term.lines) {
    db.create("accounting", "payment_term_line", {
      payment_term_id: String(createdTerm.id),
      value_type: line.value_type,
      value_amount: line.value_amount,
      nb_days: line.nb_days,
    });
  }
  termsCreated += 1;
}

const fpName = "Export — 0% Tax";
let fp = findOne("fiscal_position", "name", fpName);
if (!fp) {
  fp = db.create("accounting", "fiscal_position", {
    name: fpName,
    auto_apply: false,
    active: true,
  });
  if (standardSalesTaxId && zeroExportTaxId) {
    db.create("accounting", "fiscal_position_tax_map", {
      fiscal_position_id: String(fp.id),
      tax_src_id: standardSalesTaxId,
      tax_dest_id: zeroExportTaxId,
    });
  }
}

const reconModelName = "Bank Fees";
if (!findOne("reconciliation_model", "name", reconModelName)) {
  db.create("accounting", "reconciliation_model", {
    name: reconModelName,
    rule_type: "writeoff_button",
    match_label_contains: "fee",
    account_id: accountIds["6300"],
    active: true,
  });
}

ui.toast(
  "Accounting initialized (" + preset + "): " + accountsCreated + " accounts, " + journalsCreated + " journals, " + taxesCreated + " taxes, " + termsCreated + " terms.",
  "success",
);
ui.refresh();
return {
  preset,
  accountsCreated,
  journalsCreated,
  taxesCreated,
  termsCreated,
};
`,
    enabled: true,
  }),
  script({
    name: "reconcile_statement_line",
    label: "Reconcile Bank Statement Line",
    trigger: "action",
    modelApiName: "bank_statement_line",
    watchFields: null,
    sourceTs: `const rec = ctx.record;
if (Boolean(rec.is_reconciled)) {
  ui.toast("Statement line is already reconciled", "info");
  return { alreadyReconciled: true, journalEntryId: rec.matched_journal_entry_id ?? null };
}

const params = ((ctx as unknown as { params?: Record<string, unknown> }).params ?? {});
const invoiceId = params.invoiceId ? String(params.invoiceId) : "";
const reconModelId = params.reconciliationModelId ? String(params.reconciliationModelId) : "";

if (!invoiceId && !reconModelId) {
  abort("VALIDATION_ERROR", "Provide either invoiceId or reconciliationModelId to reconcile this bank line");
}

function toCents(value: unknown): bigint {
  const raw = String(value ?? "0.00").trim();
  if (!/^-?\\d+(\\.\\d+)?$/.test(raw)) {
    abort("VALIDATION_ERROR", "Invalid decimal amount: " + raw);
  }
  const neg = raw.startsWith("-");
  const abs = neg ? raw.slice(1) : raw;
  const parts = abs.split(".");
  const intPart = parts[0] ?? "0";
  const fracPart = (parts[1] ?? "").padEnd(2, "0").slice(0, 2);
  const cents = BigInt(intPart + fracPart);
  return neg ? -cents : cents;
}

function formatCents(cents: bigint): string {
  const neg = cents < 0n;
  const abs = neg ? -cents : cents;
  return (neg ? "-" : "") + (abs / 100n).toString() + "." + (abs % 100n).toString().padStart(2, "0");
}

const amountCents = toCents(rec.amount);
if (amountCents === 0n) {
  abort("VALIDATION_ERROR", "Cannot reconcile a zero-amount bank statement line");
}
const isInbound = amountCents > 0n;
const absCents = isInbound ? amountCents : -amountCents;
const absStr = formatCents(absCents);

let bankJournalId: string | null = null;
let bankAccountId: string | null = null;
if (rec.statement_id) {
  const stmt = db.get("accounting", "bank_statement", String(rec.statement_id));
  if (stmt && stmt.journal_id) {
    bankJournalId = String(stmt.journal_id);
    const jrn = db.get("accounting", "journal", bankJournalId);
    if (jrn && jrn.default_account_id) {
      bankAccountId = String(jrn.default_account_id);
    }
  }
}

if (!bankAccountId) {
  const cashRes = db.query("accounting", "gl_account", {
    filter: { field: "code", op: "eq", value: "1120" },
    limit: 1,
  });
  if (cashRes.data.length > 0) {
    bankAccountId = String((cashRes.data[0] as Record<string, unknown>).id);
  }
}
if (!bankAccountId) {
  abort("MISSING_ACCOUNT", "Bank journal default GL account (or code 1120) not found");
}

let counterpartAccountId: string | null = null;
let matchedInvoiceId: string | null = null;
let labelSuffix = String(rec.payment_ref ?? "Bank Reconciliation");

if (invoiceId) {
  const inv = db.get("accounting", "invoice", invoiceId);
  if (!inv) {
    abort("NOT_FOUND", "Invoice not found: " + invoiceId);
  }
  matchedInvoiceId = String(inv.id);
  labelSuffix = "Reconcile Invoice " + String(inv.invoice_number ?? matchedInvoiceId);
  const targetCode = isInbound ? "1130" : "2110";
  const arRes = db.query("accounting", "gl_account", {
    filter: { field: "code", op: "eq", value: targetCode },
    limit: 1,
  });
  if (arRes.data.length > 0) {
    counterpartAccountId = String((arRes.data[0] as Record<string, unknown>).id);
  }
} else {
  const recon = db.get("accounting", "reconciliation_model", reconModelId);
  if (!recon) {
    abort("NOT_FOUND", "Reconciliation model not found: " + reconModelId);
  }
  counterpartAccountId = recon.account_id ? String(recon.account_id) : null;
  labelSuffix = "Write-off: " + String(recon.name ?? "Adjustment");
}

if (!counterpartAccountId) {
  abort("MISSING_ACCOUNT", "Counterpart GL account not found");
}

const entryDate = String(rec.date ?? new Date().toISOString().slice(0, 10));
const je = db.create("accounting", "journal_entry", {
  entry_date: entryDate,
  reference: String(rec.payment_ref ?? labelSuffix),
  status: "posted",
  entry_type: "entry",
  ...(bankJournalId ? { journal_id: bankJournalId } : {}),
  total_debit: absStr,
  total_credit: absStr,
  notes: labelSuffix,
});

const jeId = String(je.id);

// Inbound bank line: Debit Bank, Credit Counterpart
// Outbound bank line: Debit Counterpart, Credit Bank
db.create("accounting", "journal_line", {
  entry_id: jeId,
  account_id: bankAccountId,
  description: labelSuffix,
  debit: isInbound ? absStr : "0.00",
  credit: isInbound ? "0.00" : absStr,
});

db.create("accounting", "journal_line", {
  entry_id: jeId,
  account_id: counterpartAccountId,
  description: labelSuffix,
  debit: isInbound ? "0.00" : absStr,
  credit: isInbound ? absStr : "0.00",
});

db.update("accounting", "bank_statement_line", String(rec.id), {
  is_reconciled: true,
  matched_journal_entry_id: jeId,
  ...(matchedInvoiceId ? { matched_invoice_id: matchedInvoiceId } : {}),
});

ui.toast("Reconciled bank line (" + absStr + ")", "success");
ui.refresh();
return {
  reconciled: true,
  journalEntryId: jeId,
  matchedInvoiceId,
  amount: absStr,
};
`,
    enabled: true,
  }),
];
