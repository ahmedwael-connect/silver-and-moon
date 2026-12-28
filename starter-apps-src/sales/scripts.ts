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
const qty = new Decimal(rec.quantity !== null && rec.quantity !== undefined && String(rec.quantity) !== "" ? String(rec.quantity) : "1");
const price = new Decimal(rec.unit_price !== null && rec.unit_price !== undefined && String(rec.unit_price) !== "" ? String(rec.unit_price) : "0.00");
const disc = new Decimal(rec.discount_pct !== null && rec.discount_pct !== undefined && String(rec.discount_pct) !== "" ? String(rec.discount_pct) : "0.00");
const rate = new Decimal(rec.tax_rate !== null && rec.tax_rate !== undefined && String(rec.tax_rate) !== "" ? String(rec.tax_rate) : "14.00");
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
const rate = new Decimal(String(rec.tax_rate ?? prev.tax_rate ?? "14.00"));
const orderId = rec.id ? String(rec.id) : "";
let subtotal: Decimal;
if (orderId) {
  const lines = db.query("sales", "sales_order_line", {
    filter: { field: "order_id", op: "eq", value: orderId },
    limit: 200,
  }).data;
  if (lines.length > 0) {
    subtotal = new Decimal("0.00");
    for (const line of lines) {
      subtotal = subtotal.add(new Decimal(String(line.line_total ?? "0.00")));
    }
    subtotal = subtotal.round(2, "HALF_UP");
  } else {
    const qty = new Decimal(String(rec.quantity ?? prev.quantity ?? 1));
    const price = new Decimal(String(rec.unit_price ?? prev.unit_price ?? "0.00"));
    const disc = new Decimal(String(rec.discount_pct ?? prev.discount_pct ?? "0.00"));
    const gross = qty.mul(price);
    const factor = new Decimal("1").sub(disc.div("100", 6, "HALF_UP"));
    subtotal = gross.mul(factor).round(2, "HALF_UP");
  }
} else {
  const qty = new Decimal(String(rec.quantity ?? prev.quantity ?? 1));
  const price = new Decimal(String(rec.unit_price ?? prev.unit_price ?? "0.00"));
  const disc = new Decimal(String(rec.discount_pct ?? prev.discount_pct ?? "0.00"));
  const gross = qty.mul(price);
  const factor = new Decimal("1").sub(disc.div("100", 6, "HALF_UP"));
  subtotal = gross.mul(factor).round(2, "HALF_UP");
}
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
    name: "sales_order_line_before_create",
    label: "Sales Order Line Before Create",
    trigger: "before_create",
    modelApiName: "sales_order_line",
    watchFields: null,
    sourceTs: `const rec = ctx.record;
const qty = new Decimal(String(rec.quantity ?? "1"));
const price = new Decimal(String(rec.unit_price ?? "0.00"));
const disc = new Decimal(String(rec.discount_pct ?? "0.00"));
const gross = qty.mul(price);
const factor = new Decimal("1").sub(disc.div("100", 6, "HALF_UP"));
return {
  line_total: gross.mul(factor).round(2, "HALF_UP").toFixed(2),
};
`,
    enabled: true,
  }),
  script({
    name: "sales_order_line_before_update",
    label: "Sales Order Line Before Update",
    trigger: "before_update",
    modelApiName: "sales_order_line",
    watchFields: null,
    sourceTs: `const rec = ctx.record;
const prev = ctx.previous ?? {};
const qty = new Decimal(String(rec.quantity ?? prev.quantity ?? "1"));
const price = new Decimal(String(rec.unit_price ?? prev.unit_price ?? "0.00"));
const disc = new Decimal(String(rec.discount_pct ?? prev.discount_pct ?? "0.00"));
const gross = qty.mul(price);
const factor = new Decimal("1").sub(disc.div("100", 6, "HALF_UP"));
return {
  line_total: gross.mul(factor).round(2, "HALF_UP").toFixed(2),
};
`,
    enabled: true,
  }),
  script({
    name: "sales_order_line_after_create",
    label: "Recalculate SO Totals After Line Create",
    trigger: "after_create",
    modelApiName: "sales_order_line",
    watchFields: null,
    sourceTs: `const rec = ctx.record;
const orderId = rec && rec.order_id ? String(rec.order_id) : "";
if (!orderId) return {};
const order = db.get("sales", "sales_order", orderId);
if (!order) return {};
const lines = db.query("sales", "sales_order_line", {
  filter: { field: "order_id", op: "eq", value: orderId },
  limit: 200,
}).data;
let subtotal = new Decimal("0.00");
for (const line of lines) {
  subtotal = subtotal.add(new Decimal(String(line.line_total ?? "0.00")));
}
subtotal = subtotal.round(2, "HALF_UP");
const rate = new Decimal(String(order.tax_rate ?? "14.00"));
const taxAmount = subtotal.mul(rate).div("100", 6, "HALF_UP").round(2, "HALF_UP");
const total = subtotal.add(taxAmount).round(2, "HALF_UP");
db.update("sales", "sales_order", orderId, {
  subtotal: subtotal.toFixed(2),
  tax_amount: taxAmount.toFixed(2),
  total: total.toFixed(2),
});
return {};
`,
    enabled: true,
  }),
  script({
    name: "sales_order_line_after_update",
    label: "Recalculate SO Totals After Line Update",
    trigger: "after_update",
    modelApiName: "sales_order_line",
    watchFields: null,
    sourceTs: `const orderIds: string[] = [];
const rec = ctx.record;
const prev = ctx.previous;
const currId = rec && rec.order_id ? String(rec.order_id) : "";
const prevId = prev && prev.order_id ? String(prev.order_id) : "";
if (currId) orderIds.push(currId);
if (prevId && prevId !== currId) orderIds.push(prevId);
for (const orderId of orderIds) {
  const order = db.get("sales", "sales_order", orderId);
  if (!order) continue;
  const lines = db.query("sales", "sales_order_line", {
    filter: { field: "order_id", op: "eq", value: orderId },
    limit: 200,
  }).data;
  let subtotal = new Decimal("0.00");
  for (const line of lines) {
    subtotal = subtotal.add(new Decimal(String(line.line_total ?? "0.00")));
  }
  subtotal = subtotal.round(2, "HALF_UP");
  const rate = new Decimal(String(order.tax_rate ?? "14.00"));
  const taxAmount = subtotal.mul(rate).div("100", 6, "HALF_UP").round(2, "HALF_UP");
  const total = subtotal.add(taxAmount).round(2, "HALF_UP");
  db.update("sales", "sales_order", orderId, {
    subtotal: subtotal.toFixed(2),
    tax_amount: taxAmount.toFixed(2),
    total: total.toFixed(2),
  });
}
return {};
`,
    enabled: true,
  }),
  script({
    name: "sales_order_line_after_delete",
    label: "Recalculate SO Totals After Line Delete",
    trigger: "after_delete",
    modelApiName: "sales_order_line",
    watchFields: null,
    sourceTs: `const prev = ctx.previous ?? ctx.record;
const orderId = prev && prev.order_id ? String(prev.order_id) : "";
if (!orderId) return {};
const order = db.get("sales", "sales_order", orderId);
if (!order) return {};
const lines = db.query("sales", "sales_order_line", {
  filter: { field: "order_id", op: "eq", value: orderId },
  limit: 200,
}).data;
let subtotal = new Decimal("0.00");
for (const line of lines) {
  subtotal = subtotal.add(new Decimal(String(line.line_total ?? "0.00")));
}
subtotal = subtotal.round(2, "HALF_UP");
const rate = new Decimal(String(order.tax_rate ?? "14.00"));
const taxAmount = subtotal.mul(rate).div("100", 6, "HALF_UP").round(2, "HALF_UP");
const total = subtotal.add(taxAmount).round(2, "HALF_UP");
db.update("sales", "sales_order", orderId, {
  subtotal: subtotal.toFixed(2),
  tax_amount: taxAmount.toFixed(2),
  total: total.toFixed(2),
});
return {};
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
let unitPrice = rec.unit_price !== null && rec.unit_price !== undefined && String(rec.unit_price) !== "" ? rec.unit_price : "0.00";
let taxRate = rec.tax_rate !== null && rec.tax_rate !== undefined && String(rec.tax_rate) !== "" ? rec.tax_rate : "14.00";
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
let subtotal: Decimal | null = null;
if (Array.isArray(rec.order_lines) && rec.order_lines.length > 0) {
  let sum = new Decimal("0.00");
  for (const line of rec.order_lines) {
    const row = line as Record<string, unknown>;
    sum = sum.add(new Decimal(String(row.line_total ?? "0.00")));
  }
  subtotal = sum.round(2, "HALF_UP");
} else if (rec.id) {
  const lines = db.query("sales", "sales_order_line", {
    filter: { field: "order_id", op: "eq", value: String(rec.id) },
    limit: 200,
  }).data;
  if (lines.length > 0) {
    let sum = new Decimal("0.00");
    for (const line of lines) {
      sum = sum.add(new Decimal(String(line.line_total ?? "0.00")));
    }
    subtotal = sum.round(2, "HALF_UP");
  }
}
if (subtotal === null) {
  const qty = new Decimal(rec.quantity !== null && rec.quantity !== undefined && String(rec.quantity) !== "" ? String(rec.quantity) : "1");
  const price = new Decimal(String(unitPrice));
  const disc = new Decimal(rec.discount_pct !== null && rec.discount_pct !== undefined && String(rec.discount_pct) !== "" ? String(rec.discount_pct) : "0.00");
  const gross = qty.mul(price);
  const factor = new Decimal("1").sub(disc.div("100", 6, "HALF_UP"));
  subtotal = gross.mul(factor).round(2, "HALF_UP");
}
const rate = new Decimal(String(taxRate));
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
  script({
    name: "sales_pricelist_lib",
    label: "Sales Pricelist & Invoicing Library",
    trigger: "library",
    modelApiName: null,
    watchFields: null,
    sourceTs: `export interface PricelistRuleCandidate {
  id?: string;
  applied_on?: "global" | "category" | "product" | "variant" | string | null;
  category_id?: string | null;
  product_id?: string | null;
  variant_id?: string | null;
  min_qty?: string | number | null;
  compute_price?: "fixed" | "percentage" | "formula" | string | null;
  fixed_price?: string | number | null;
  percent_discount?: string | number | null;
  price_surcharge?: string | number | null;
  date_start?: string | null;
  date_end?: string | null;
  sequence?: number | null;
}

export interface ComputePricelistPriceInput {
  basePrice: string | number;
  qty: string | number;
  orderDate?: string | null;
  categoryId?: string | null;
  productId?: string | null;
  variantId?: string | null;
  rules: PricelistRuleCandidate[];
}

export interface ComputePricelistPriceResult {
  ruleMatched: boolean;
  matchedRuleId: string | null;
  appliedOn: string | null;
  computePrice: string | null;
  unitPrice: string;
  discountPct: string;
}

export interface ComputeSalesInvoicingQtyInput {
  policy?: "ordered" | "delivered" | string | null;
  qtyOrdered: string | number;
  qtyDelivered: string | number;
  qtyInvoiced: string | number;
}

export interface ComputeSalesInvoicingQtyResult {
  policy: "ordered" | "delivered";
  qtyOrdered: string;
  qtyDelivered: string;
  qtyInvoiced: string;
  billableQty: string;
  fullyInvoiced: boolean;
}

function parseScaled(value: string | number | undefined | null): { scaled: bigint; scale: number } {
  const raw = String(value ?? "0").trim();
  if (!raw || !/^-?\\d+(\\.\\d+)?$/.test(raw)) {
    return { scaled: 0n, scale: 0 };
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

function toFixedScaled(value: string | number | undefined | null, targetScale: number): bigint {
  const p = parseScaled(value);
  if (p.scale === targetScale) return p.scaled;
  if (p.scale < targetScale) return p.scaled * pow10(targetScale - p.scale);
  return divRoundHalfUp(p.scaled, pow10(p.scale - targetScale));
}

function formatFixed(val: bigint, scale: number): string {
  const negative = val < 0n;
  const abs = negative ? -val : val;
  const factor = pow10(scale);
  const intPart = abs / factor;
  const fracPart = String(abs % factor).padStart(scale, "0");
  return (negative ? "-" : "") + String(intPart) + (scale > 0 ? "." + fracPart : "");
}

function specificityRank(
  rule: PricelistRuleCandidate,
  categoryId: string | null,
  productId: string | null,
  variantId: string | null,
): number {
  const scope = String(rule.applied_on ?? "global");
  if (scope === "variant") {
    return variantId && rule.variant_id && String(rule.variant_id) === variantId ? 4 : 0;
  }
  if (scope === "product") {
    return productId && rule.product_id && String(rule.product_id) === productId ? 3 : 0;
  }
  if (scope === "category") {
    return categoryId && rule.category_id && String(rule.category_id) === categoryId ? 2 : 0;
  }
  if (scope === "global") {
    return 1;
  }
  return 0;
}

function isDateValid(
  orderDate: string | null,
  dateStart: string | null | undefined,
  dateEnd: string | null | undefined,
): boolean {
  if (!orderDate) return true;
  if (dateStart && orderDate < String(dateStart).slice(0, 10)) return false;
  if (dateEnd && orderDate > String(dateEnd).slice(0, 10)) return false;
  return true;
}

export function computePricelistPrice(
  input: ComputePricelistPriceInput,
): ComputePricelistPriceResult {
  const base4 = toFixedScaled(input.basePrice, 4);
  const qty4 = toFixedScaled(input.qty, 4);
  const orderDate = input.orderDate ? String(input.orderDate).slice(0, 10) : null;
  const categoryId = input.categoryId ? String(input.categoryId) : null;
  const productId = input.productId ? String(input.productId) : null;
  const variantId = input.variantId ? String(input.variantId) : null;

  let bestRule: PricelistRuleCandidate | null = null;
  let bestRank = 0;
  let bestMinQty4 = -1n;
  let bestSeq = Number.MAX_SAFE_INTEGER;

  for (const rule of input.rules) {
    const rank = specificityRank(rule, categoryId, productId, variantId);
    if (rank === 0) continue;
    if (!isDateValid(orderDate, rule.date_start, rule.date_end)) continue;
    const minQty4 = toFixedScaled(rule.min_qty ?? "0", 4);
    if (qty4 < minQty4) continue;
    const seq = typeof rule.sequence === "number" ? rule.sequence : 10;

    const better =
      rank > bestRank ||
      (rank === bestRank && minQty4 > bestMinQty4) ||
      (rank === bestRank && minQty4 === bestMinQty4 && seq < bestSeq);
    if (better) {
      bestRule = rule;
      bestRank = rank;
      bestMinQty4 = minQty4;
      bestSeq = seq;
    }
  }

  if (!bestRule) {
    return {
      ruleMatched: false,
      matchedRuleId: null,
      appliedOn: null,
      computePrice: null,
      unitPrice: formatFixed(base4, 4),
      discountPct: "0.00",
    };
  }

  const mode = String(bestRule.compute_price ?? "fixed");
  let unitPrice4 = base4;
  let discountPct2 = 0n;

  if (mode === "fixed") {
    unitPrice4 = toFixedScaled(bestRule.fixed_price ?? "0", 4);
  } else if (mode === "percentage") {
    discountPct2 = toFixedScaled(bestRule.percent_discount ?? "0", 2);
    const factor4 = 10000n - discountPct2;
    unitPrice4 = divRoundHalfUp(base4 * factor4, 10000n);
  } else if (mode === "formula") {
    discountPct2 = toFixedScaled(bestRule.percent_discount ?? "0", 2);
    const surcharge4 = toFixedScaled(bestRule.price_surcharge ?? "0", 4);
    const factor4 = 10000n - discountPct2;
    unitPrice4 = divRoundHalfUp(base4 * factor4, 10000n) + surcharge4;
  }

  if (unitPrice4 < 0n) {
    unitPrice4 = 0n;
  }

  return {
    ruleMatched: true,
    matchedRuleId: bestRule.id ? String(bestRule.id) : null,
    appliedOn: bestRule.applied_on ? String(bestRule.applied_on) : "global",
    computePrice: mode,
    unitPrice: formatFixed(unitPrice4, 4),
    discountPct: formatFixed(discountPct2, 2),
  };
}

export function computeSalesInvoicingQty(
  input: ComputeSalesInvoicingQtyInput,
): ComputeSalesInvoicingQtyResult {
  const policy: "ordered" | "delivered" =
    String(input.policy ?? "ordered") === "delivered" ? "delivered" : "ordered";
  const ordered4 = toFixedScaled(input.qtyOrdered, 4);
  const delivered4 = toFixedScaled(input.qtyDelivered, 4);
  const invoiced4 = toFixedScaled(input.qtyInvoiced, 4);
  const basis4 = policy === "delivered" ? delivered4 : ordered4;
  const rawBillable4 = basis4 - invoiced4;
  const billable4 = rawBillable4 > 0n ? rawBillable4 : 0n;

  return {
    policy,
    qtyOrdered: formatFixed(ordered4, 4),
    qtyDelivered: formatFixed(delivered4, 4),
    qtyInvoiced: formatFixed(invoiced4, 4),
    billableQty: formatFixed(billable4, 4),
    fullyInvoiced: invoiced4 >= ordered4,
  };
}
`,
    enabled: true,
  }),
  script({
    name: "confirm_sales_order",
    label: "Confirm Sales Order",
    trigger: "action",
    modelApiName: "sales_order",
    watchFields: null,
    sourceTs: `function parseScaled(value: string | number | undefined | null): { scaled: bigint; scale: number } {
  const raw = String(value ?? "0").trim();
  if (!raw || !/^-?\\d+(\\.\\d+)?$/.test(raw)) return { scaled: 0n, scale: 0 };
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
  for (let i = 0; i < n; i += 1) out *= 10n;
  return out;
}
function divRoundHalfUp(num: bigint, den: bigint): bigint {
  const negative = num < 0n;
  const absNum = negative ? -num : num;
  const q = (absNum + den / 2n) / den;
  return negative ? -q : q;
}
function toFixedScaled(value: string | number | undefined | null, targetScale: number): bigint {
  const p = parseScaled(value);
  if (p.scale === targetScale) return p.scaled;
  if (p.scale < targetScale) return p.scaled * pow10(targetScale - p.scale);
  return divRoundHalfUp(p.scaled, pow10(p.scale - targetScale));
}
function formatFixed(val: bigint, scale: number): string {
  const negative = val < 0n;
  const abs = negative ? -val : val;
  const factor = pow10(scale);
  const intPart = abs / factor;
  const fracPart = String(abs % factor).padStart(scale, "0");
  return (negative ? "-" : "") + String(intPart) + (scale > 0 ? "." + fracPart : "");
}

const order = ctx.record;
const orderId = String(order.id ?? "");
const currentStatus = String(order.status ?? "draft");
if (
  currentStatus === "confirmed" ||
  currentStatus === "invoiced" ||
  currentStatus === "cancelled"
) {
  abort("ALREADY_CONFIRMED", "Sales order is already " + currentStatus + ".");
}

db.update("sales", "sales_order", orderId, {
  status: "confirmed",
  delivery_status: "pending",
  invoice_status: "to_invoice",
});

const inputObj =
  (ctx as unknown as { payload?: Record<string, unknown>; input?: Record<string, unknown> })
    .payload ??
  (ctx as unknown as { input?: Record<string, unknown> }).input ??
  {};
const shouldCreateDelivery = inputObj.createDelivery !== false;
let pickingId: string | null = null;
let deliverySkippedReason: string | null = null;

if (shouldCreateDelivery) {
  try {
    const warehouseId = order.warehouse_ref_id ? String(order.warehouse_ref_id) : "";
    const opFilter = warehouseId
      ? {
          and: [
            { field: "code", op: "eq", value: "outgoing" },
            { field: "warehouse_id", op: "eq", value: warehouseId },
          ],
        }
      : { field: "code", op: "eq", value: "outgoing" };
    let opRes = db.query("inventory", "operation_type", { filter: opFilter, limit: 1 });
    let opTypeRec = (opRes.data[0] as Record<string, unknown> | undefined) ?? null;
    if (!opTypeRec && warehouseId) {
      opRes = db.query("inventory", "operation_type", {
        filter: { field: "code", op: "eq", value: "outgoing" },
        limit: 1,
      });
      opTypeRec = (opRes.data[0] as Record<string, unknown> | undefined) ?? null;
    }

    if (opTypeRec) {
      const opTypeId = String(opTypeRec.id);
      const resolvedWhId =
        warehouseId || (opTypeRec.warehouse_id ? String(opTypeRec.warehouse_id) : "");

      let srcLocationId = opTypeRec.default_src_location_id
        ? String(opTypeRec.default_src_location_id)
        : "";
      if (!srcLocationId && resolvedWhId) {
        const wh = db.get("inventory", "warehouse", resolvedWhId);
        if (wh && wh.lot_stock_location_id) srcLocationId = String(wh.lot_stock_location_id);
      }
      if (!srcLocationId) {
        const intLoc = db.query("inventory", "stock_location", {
          filter: { field: "usage", op: "eq", value: "internal" },
          limit: 1,
        });
        if (intLoc.data[0]) srcLocationId = String(intLoc.data[0].id);
      }

      let dstLocationId = opTypeRec.default_dst_location_id
        ? String(opTypeRec.default_dst_location_id)
        : "";
      if (!dstLocationId) {
        const custLoc = db.query("inventory", "stock_location", {
          filter: { field: "usage", op: "eq", value: "customer" },
          limit: 1,
        });
        if (custLoc.data[0]) dstLocationId = String(custLoc.data[0].id);
      }

      if (srcLocationId && dstLocationId) {
        const scheduledDate = String(
          order.order_date ?? new Date().toISOString().slice(0, 10),
        );
        const originRef = String(order.order_number ?? orderId);
        const pickingPayload: Record<string, unknown> = {
          operation_type_id: opTypeId,
          src_location_id: srcLocationId,
          dst_location_id: dstLocationId,
          scheduled_date: scheduledDate,
          origin: originRef,
          status: "ready",
          priority: "normal",
        };
        if (resolvedWhId) pickingPayload.warehouse_id = resolvedWhId;
        if (order.partner_id) pickingPayload.partner_id = String(order.partner_id);

        const picking = db.create("inventory", "stock_picking", pickingPayload);
        pickingId = String(picking.id);

        const linesRes = db.query("sales", "sales_order_line", {
          filter: { field: "order_id", op: "eq", value: orderId },
          limit: 200,
        });
        const orderLines = linesRes.data;

        if (orderLines.length > 0) {
          for (const line of orderLines) {
            const qtyStr = formatFixed(toFixedScaled(String(line.quantity ?? "1"), 4), 4);
            const qtyNum = Math.max(1, Math.round(Number(qtyStr)));
            let moveUnitCostStr = "0.0000";
            if (line.catalog_product_id) {
              try {
                const catalogProd = db.get("products", "product", String(line.catalog_product_id));
                if (catalogProd && catalogProd.standard_cost !== null && catalogProd.standard_cost !== undefined) {
                  moveUnitCostStr = formatFixed(toFixedScaled(String(catalogProd.standard_cost), 4), 4);
                }
              } catch (_prodErr) {
                moveUnitCostStr = "0.0000";
              }
            }
            const movePayload: Record<string, unknown> = {
              picking_id: pickingId,
              move_type: "delivery",
              quantity: qtyNum,
              move_date: scheduledDate,
              status: "ready",
              reference: originRef,
              notes: "so_line:" + String(line.id),
              src_location_id: srcLocationId,
              dst_location_id: dstLocationId,
              qty_demand: qtyStr,
              qty_done: "0.0000",
              unit_cost: moveUnitCostStr,
            };
            if (resolvedWhId) movePayload.warehouse_id = resolvedWhId;
            if (line.catalog_product_id) {
              movePayload.catalog_product_id = String(line.catalog_product_id);
            }
            if (line.variant_id) movePayload.variant_id = String(line.variant_id);
            if (line.uom_id) movePayload.uom_id = String(line.uom_id);
            if (order.product_id) movePayload.product_id = String(order.product_id);
            db.create("inventory", "stock_move", movePayload);
          }
        } else {
          const qtyStr = formatFixed(toFixedScaled(String(order.quantity ?? "1"), 4), 4);
          const qtyNum = Math.max(1, Math.round(Number(qtyStr)));
          const movePayload: Record<string, unknown> = {
            picking_id: pickingId,
            move_type: "delivery",
            quantity: qtyNum,
            move_date: scheduledDate,
            status: "ready",
            reference: originRef,
            src_location_id: srcLocationId,
            dst_location_id: dstLocationId,
            qty_demand: qtyStr,
            qty_done: "0.0000",
            unit_cost: "0.0000",
          };
          if (resolvedWhId) movePayload.warehouse_id = resolvedWhId;
          if (order.product_id) movePayload.product_id = String(order.product_id);
          db.create("inventory", "stock_move", movePayload);
        }
      } else {
        deliverySkippedReason = "missing_locations";
      }
    } else {
      deliverySkippedReason = "missing_outgoing_operation_type";
    }
  } catch (_err) {
    deliverySkippedReason = "inventory_unavailable";
  }
}

ui.toast(
  pickingId
    ? "Sales order confirmed and outgoing delivery created."
    : "Sales order confirmed.",
  "success",
);
ui.refresh();
return {
  status: "confirmed",
  delivery_status: "pending",
  invoice_status: "to_invoice",
  picking_id: pickingId,
  delivery_skipped_reason: deliverySkippedReason,
};
`,
    enabled: true,
  }),
  script({
    name: "create_customer_invoice",
    label: "Create Customer Invoice",
    trigger: "action",
    modelApiName: "sales_order",
    watchFields: null,
    sourceTs: `function parseScaled(value: string | number | undefined | null): { scaled: bigint; scale: number } {
  const raw = String(value ?? "0").trim();
  if (!raw || !/^-?\\d+(\\.\\d+)?$/.test(raw)) return { scaled: 0n, scale: 0 };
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
  for (let i = 0; i < n; i += 1) out *= 10n;
  return out;
}
function divRoundHalfUp(num: bigint, den: bigint): bigint {
  const negative = num < 0n;
  const absNum = negative ? -num : num;
  const q = (absNum + den / 2n) / den;
  return negative ? -q : q;
}
function toFixedScaled(value: string | number | undefined | null, targetScale: number): bigint {
  const p = parseScaled(value);
  if (p.scale === targetScale) return p.scaled;
  if (p.scale < targetScale) return p.scaled * pow10(targetScale - p.scale);
  return divRoundHalfUp(p.scaled, pow10(p.scale - targetScale));
}
function formatFixed(val: bigint, scale: number): string {
  const negative = val < 0n;
  const abs = negative ? -val : val;
  const factor = pow10(scale);
  const intPart = abs / factor;
  const fracPart = String(abs % factor).padStart(scale, "0");
  return (negative ? "-" : "") + String(intPart) + (scale > 0 ? "." + fracPart : "");
}

const order = ctx.record;
const orderId = String(order.id ?? "");
const policy =
  String(order.invoicing_policy ?? "ordered") === "delivered" ? "delivered" : "ordered";

const linesRes = db.query("sales", "sales_order_line", {
  filter: { field: "order_id", op: "eq", value: orderId },
  limit: 200,
});
const orderLines = linesRes.data;

interface BillableItem {
  lineId: string | null;
  productId: string | null;
  description: string;
  billableQty4: bigint;
  newInvoicedQty4: bigint;
  unitPrice2: bigint;
  discountPct2: bigint;
  subtotal2: bigint;
  fullyInvoiced: boolean;
}

const billableItems: BillableItem[] = [];
let totalSubtotal2 = 0n;
let totalBillableQty4 = 0n;
let allLinesFullyInvoiced = true;

if (orderLines.length > 0) {
  for (const line of orderLines) {
    const ordered4 = toFixedScaled(String(line.quantity ?? "0"), 4);
    const delivered4 = toFixedScaled(String(line.qty_delivered ?? "0"), 4);
    const invoiced4 = toFixedScaled(String(line.qty_invoiced ?? "0"), 4);
    const basis4 = policy === "delivered" ? delivered4 : ordered4;
    const rawBillable4 = basis4 - invoiced4;
    const billable4 = rawBillable4 > 0n ? rawBillable4 : 0n;
    const newInvoiced4 = invoiced4 + billable4;
    if (newInvoiced4 < ordered4) {
      allLinesFullyInvoiced = false;
    }
    if (billable4 <= 0n) {
      continue;
    }

    const unitPrice2 = toFixedScaled(String(line.unit_price ?? "0"), 2);
    const discountPct2 = toFixedScaled(String(line.discount_pct ?? "0"), 2);
    const netFactor4 = 10000n - discountPct2;
    // scale: qty(4) + price(2) + factor(4) = 10 -> divide by 10^8 for scale 2
    const subtotal2 = divRoundHalfUp(billable4 * unitPrice2 * netFactor4, 100000000n);
    totalSubtotal2 += subtotal2;
    totalBillableQty4 += billable4;
    billableItems.push({
      lineId: String(line.id),
      productId: line.catalog_product_id ? String(line.catalog_product_id) : null,
      description: String(line.description ?? order.title ?? "Order Line"),
      billableQty4: billable4,
      newInvoicedQty4: newInvoiced4,
      unitPrice2,
      discountPct2,
      subtotal2,
      fullyInvoiced: newInvoiced4 >= ordered4,
    });
  }
} else {
  const ordered4 = toFixedScaled(String(order.quantity ?? "0"), 4);
  if (ordered4 > 0n && String(order.invoice_status ?? "nothing") !== "invoiced") {
    const unitPrice2 = toFixedScaled(String(order.unit_price ?? "0"), 2);
    const discountPct2 = toFixedScaled(String(order.discount_pct ?? "0"), 2);
    const netFactor4 = 10000n - discountPct2;
    const subtotal2 = divRoundHalfUp(ordered4 * unitPrice2 * netFactor4, 100000000n);
    totalSubtotal2 += subtotal2;
    totalBillableQty4 += ordered4;
    billableItems.push({
      lineId: null,
      productId: null,
      description: String(order.title ?? order.order_number ?? "Sales Order"),
      billableQty4: ordered4,
      newInvoicedQty4: ordered4,
      unitPrice2,
      discountPct2,
      subtotal2,
      fullyInvoiced: true,
    });
  }
}

if (billableItems.length === 0 || totalBillableQty4 <= 0n) {
  abort(
    "NOTHING_TO_INVOICE",
    "No billable quantity available under invoicing policy: " + policy + ".",
  );
}

const taxRate2 = toFixedScaled(String(order.tax_rate ?? "14.00"), 2);
const taxAmount2 = divRoundHalfUp(totalSubtotal2 * taxRate2, 10000n);
const total2 = totalSubtotal2 + taxAmount2;

const today = new Date().toISOString().slice(0, 10);
const invoiceDate = String(order.order_date ?? today);
const dueDate = String(order.validity_date ?? invoiceDate);

const invoicePayload: Record<string, unknown> = {
  invoice_type: "out_invoice",
  customer_id: String(order.customer_id),
  sales_order_id: orderId,
  invoice_date: invoiceDate,
  due_date: dueDate,
  status: "draft",
  subtotal: formatFixed(totalSubtotal2, 2),
  tax_rate: formatFixed(taxRate2, 2),
  tax_amount: formatFixed(taxAmount2, 2),
  total: formatFixed(total2, 2),
  amount_paid: "0.00",
  balance_due: formatFixed(total2, 2),
};
if (order.partner_id) invoicePayload.partner_id = String(order.partner_id);
if (order.account_id) invoicePayload.account_id = String(order.account_id);
if (order.payment_term_ref_id) {
  invoicePayload.payment_term_id = String(order.payment_term_ref_id);
}
if (order.fiscal_position_ref_id) {
  invoicePayload.fiscal_position_id = String(order.fiscal_position_ref_id);
}

const invoice = db.create("accounting", "invoice", invoicePayload);
const invoiceId = String(invoice.id);

for (const item of billableItems) {
  const linePayload: Record<string, unknown> = {
    invoice_id: invoiceId,
    description: item.description,
    quantity: formatFixed(item.billableQty4, 4),
    unit_price: formatFixed(item.unitPrice2, 2),
    discount_pct: formatFixed(item.discountPct2, 2),
    subtotal: formatFixed(item.subtotal2, 2),
  };
  if (item.productId) linePayload.product_id = item.productId;
  db.create("accounting", "invoice_line", linePayload);

  if (item.lineId) {
    db.update("sales", "sales_order_line", item.lineId, {
      qty_invoiced: formatFixed(item.newInvoicedQty4, 4),
    });
  }
}

const nextInvoiceStatus = allLinesFullyInvoiced ? "invoiced" : "to_invoice";
db.update("sales", "sales_order", orderId, {
  invoice_status: nextInvoiceStatus,
});

ui.toast("Draft customer invoice created.", "success");
ui.refresh();
return {
  invoice_id: invoiceId,
  invoice_status: nextInvoiceStatus,
  subtotal: formatFixed(totalSubtotal2, 2),
  tax_amount: formatFixed(taxAmount2, 2),
  total: formatFixed(total2, 2),
};
`,
    enabled: true,
  }),
];
