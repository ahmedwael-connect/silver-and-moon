import { script } from "@silvermoon/sdk";

export const scripts = [
  script({
    name: "purchase_pricing_lib",
    label: "Purchase Pricing & 3-Way Match Library",
    trigger: "library",
    modelApiName: null,
    watchFields: null,
    sourceTs: `export interface LineAmountInput {
  qty: string | number;
  unit_price: string | number;
  discount_pct?: string | number | null;
  tax_amount_type?: "percent" | "fixed" | string | null;
  tax_amount?: string | number | null;
  tax_price_include?: boolean | null;
}

export interface LineAmountResult {
  subtotal: string;
  tax_amount: string;
  line_total: string;
}

export interface VendorPricelistCandidate {
  id?: string;
  vendor_id?: string | null;
  min_qty?: string | number | null;
  price: string | number;
  lead_time_days?: number | null;
  sequence?: number | null;
  date_start?: string | null;
  date_end?: string | null;
  is_active?: boolean | null;
}

export interface ThreeWayMatchLine {
  qty_ordered: string | number;
  qty_received: string | number;
  qty_billed: string | number;
  control_policy?: "ordered" | "received" | string | null;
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

export function computeLineAmounts(input: LineAmountInput): LineAmountResult {
  const qty4 = toFixedScaled(input.qty, 4);
  const price4 = toFixedScaled(input.unit_price, 4);
  const disc2 = toFixedScaled(input.discount_pct ?? "0", 2);
  // gross at scale 8 = qty4 * price4; net factor at scale 4 = 10000 - disc2
  const gross8 = qty4 * price4;
  const netFactor4 = 10000n - disc2;
  const net2 = divRoundHalfUp(gross8 * netFactor4, 10000000000n);

  const taxType = String(input.tax_amount_type ?? "percent");
  const taxVal4 = toFixedScaled(input.tax_amount ?? "0", 4);
  const priceInclude = Boolean(input.tax_price_include);

  let subtotal2 = net2;
  let tax2 = 0n;
  let total2 = net2;

  if (taxVal4 !== 0n) {
    if (taxType === "fixed") {
      tax2 = divRoundHalfUp(qty4 * taxVal4, 1000000n);
      if (priceInclude) {
        subtotal2 = net2 - tax2;
        total2 = net2;
      } else {
        total2 = net2 + tax2;
      }
    } else {
      // percent: taxVal4 is rate * 10^4 (e.g. 14% -> 140000)
      if (priceInclude) {
        const denom = 1000000n + taxVal4;
        subtotal2 = divRoundHalfUp(net2 * 1000000n, denom);
        tax2 = net2 - subtotal2;
        total2 = net2;
      } else {
        tax2 = divRoundHalfUp(net2 * taxVal4, 1000000n);
        total2 = net2 + tax2;
      }
    }
  }

  return {
    subtotal: formatFixed(subtotal2, 2),
    tax_amount: formatFixed(tax2, 2),
    line_total: formatFixed(total2, 2),
  };
}

export function selectBestVendorPrice(
  candidates: VendorPricelistCandidate[],
  qty: string | number,
  orderDate: string,
  vendorId?: string | null,
): VendorPricelistCandidate | null {
  const qty4 = toFixedScaled(qty, 4);
  const eligible = candidates.filter((c) => {
    if (c.is_active === false) return false;
    if (vendorId && c.vendor_id && c.vendor_id !== vendorId) return false;
    const minQty4 = toFixedScaled(c.min_qty ?? "0", 4);
    if (qty4 < minQty4) return false;
    if (c.date_start && orderDate < c.date_start) return false;
    if (c.date_end && orderDate > c.date_end) return false;
    return true;
  });
  if (eligible.length === 0) return null;
  eligible.sort((a, b) => {
    const seqDiff = Number(a.sequence ?? 10) - Number(b.sequence ?? 10);
    if (seqDiff !== 0) return seqDiff;
    const priceA = toFixedScaled(a.price, 4);
    const priceB = toFixedScaled(b.price, 4);
    if (priceA < priceB) return -1;
    if (priceA > priceB) return 1;
    return 0;
  });
  return eligible[0] ?? null;
}

export function evaluateThreeWayMatch(lines: ThreeWayMatchLine[]): "pending" | "ok" | "exception" {
  if (lines.length === 0) return "pending";
  let anyActivity = false;
  let allMatched = true;
  for (const line of lines) {
    const ordered = toFixedScaled(line.qty_ordered, 4);
    const received = toFixedScaled(line.qty_received, 4);
    const billed = toFixedScaled(line.qty_billed, 4);
    const policy = String(line.control_policy ?? "received");
    if (received > 0n || billed > 0n) anyActivity = true;
    if (policy === "received" && billed > received) return "exception";
    if (billed > ordered) return "exception";
    const expected = policy === "ordered" ? ordered : received;
    if (received < ordered || billed !== expected) {
      allMatched = false;
    }
  }
  if (!anyActivity) return "pending";
  return allMatched ? "ok" : "pending";
}
`,
    enabled: true,
  }),
  script({
    name: "po_before_create",
    label: "Purchase Order Before Create",
    trigger: "before_create",
    modelApiName: "purchase_order",
    watchFields: null,
    sourceTs: `const rec = ctx.record;
const patch: Record<string, unknown> = {};
if (!rec.name || String(rec.name).trim() === "") {
  patch.name = seq.next("purchase_order_seq");
}
return patch;
`,
    enabled: true,
  }),
  script({
    name: "po_line_before_create",
    label: "Purchase Order Line Before Create",
    trigger: "before_create",
    modelApiName: "purchase_order_line",
    watchFields: null,
    sourceTs: `const rec = ctx.record;
const qty = new Decimal(String(rec.qty_ordered ?? "1.0000"));
const price = new Decimal(String(rec.unit_price ?? "0.0000"));
const disc = new Decimal(String(rec.discount_pct ?? "0.00"));
const gross = qty.mul(price);
const factor = new Decimal("1").sub(disc.div("100", 6, "HALF_UP"));
const net = gross.mul(factor).round(2, "HALF_UP");

let subtotal = net;
let taxAmount = new Decimal("0.00");
let lineTotal = net;

if (rec.tax_id) {
  const taxRec = db.get("accounting", "tax", String(rec.tax_id));
  if (taxRec) {
    const taxType = String(taxRec.amount_type ?? "percent");
    const taxVal = new Decimal(String(taxRec.amount ?? "0"));
    const priceInclude = Boolean(taxRec.price_include);
    if (!taxVal.eq("0")) {
      if (taxType === "fixed") {
        taxAmount = qty.mul(taxVal).round(2, "HALF_UP");
        if (priceInclude) {
          subtotal = net.sub(taxAmount).round(2, "HALF_UP");
          lineTotal = net;
        } else {
          lineTotal = net.add(taxAmount).round(2, "HALF_UP");
        }
      } else {
        if (priceInclude) {
          const denom = new Decimal("1").add(taxVal.div("100", 6, "HALF_UP"));
          subtotal = net.div(denom, 6, "HALF_UP").round(2, "HALF_UP");
          taxAmount = net.sub(subtotal).round(2, "HALF_UP");
          lineTotal = net;
        } else {
          taxAmount = net.mul(taxVal).div("100", 6, "HALF_UP").round(2, "HALF_UP");
          lineTotal = net.add(taxAmount).round(2, "HALF_UP");
        }
      }
    }
  }
}

return {
  subtotal: subtotal.toFixed(2),
  tax_amount: taxAmount.toFixed(2),
  line_total: lineTotal.toFixed(2),
};
`,
    enabled: true,
  }),
  script({
    name: "po_line_before_update",
    label: "Purchase Order Line Before Update",
    trigger: "before_update",
    modelApiName: "purchase_order_line",
    watchFields: null,
    sourceTs: `const rec = ctx.record;
const prev = ctx.previous ?? {};
const qty = new Decimal(String(rec.qty_ordered ?? prev.qty_ordered ?? "1.0000"));
const price = new Decimal(String(rec.unit_price ?? prev.unit_price ?? "0.0000"));
const disc = new Decimal(String(rec.discount_pct ?? prev.discount_pct ?? "0.00"));
const gross = qty.mul(price);
const factor = new Decimal("1").sub(disc.div("100", 6, "HALF_UP"));
const net = gross.mul(factor).round(2, "HALF_UP");

let subtotal = net;
let taxAmount = new Decimal("0.00");
let lineTotal = net;

const taxId = rec.tax_id !== undefined ? rec.tax_id : prev.tax_id;
if (taxId) {
  const taxRec = db.get("accounting", "tax", String(taxId));
  if (taxRec) {
    const taxType = String(taxRec.amount_type ?? "percent");
    const taxVal = new Decimal(String(taxRec.amount ?? "0"));
    const priceInclude = Boolean(taxRec.price_include);
    if (!taxVal.eq("0")) {
      if (taxType === "fixed") {
        taxAmount = qty.mul(taxVal).round(2, "HALF_UP");
        if (priceInclude) {
          subtotal = net.sub(taxAmount).round(2, "HALF_UP");
          lineTotal = net;
        } else {
          lineTotal = net.add(taxAmount).round(2, "HALF_UP");
        }
      } else {
        if (priceInclude) {
          const denom = new Decimal("1").add(taxVal.div("100", 6, "HALF_UP"));
          subtotal = net.div(denom, 6, "HALF_UP").round(2, "HALF_UP");
          taxAmount = net.sub(subtotal).round(2, "HALF_UP");
          lineTotal = net;
        } else {
          taxAmount = net.mul(taxVal).div("100", 6, "HALF_UP").round(2, "HALF_UP");
          lineTotal = net.add(taxAmount).round(2, "HALF_UP");
        }
      }
    }
  }
}

return {
  subtotal: subtotal.toFixed(2),
  tax_amount: taxAmount.toFixed(2),
  line_total: lineTotal.toFixed(2),
};
`,
    enabled: true,
  }),
  script({
    name: "po_line_after_create",
    label: "Recalculate PO Totals After Line Create",
    trigger: "after_create",
    modelApiName: "purchase_order_line",
    watchFields: null,
    sourceTs: `const rec = ctx.record;
const orderId = rec && rec.order_id ? String(rec.order_id) : "";
if (!orderId) return {};
const lines = db.query("purchase", "purchase_order_line", {
  filter: { field: "order_id", op: "eq", value: orderId },
  limit: 200,
}).data;
let untaxed = new Decimal("0.00");
let tax = new Decimal("0.00");
for (const line of lines) {
  untaxed = untaxed.add(new Decimal(String(line.subtotal ?? "0.00")));
  tax = tax.add(new Decimal(String(line.tax_amount ?? "0.00")));
}
const total = untaxed.add(tax).round(2, "HALF_UP");
db.update("purchase", "purchase_order", orderId, {
  amount_untaxed: untaxed.round(2, "HALF_UP").toFixed(2),
  amount_tax: tax.round(2, "HALF_UP").toFixed(2),
  amount_total: total.toFixed(2),
});
return {};
`,
    enabled: true,
  }),
  script({
    name: "po_line_after_update",
    label: "Recalculate PO Totals After Line Update",
    trigger: "after_update",
    modelApiName: "purchase_order_line",
    watchFields: null,
    sourceTs: `const orderIds: string[] = [];
const rec = ctx.record;
const prev = ctx.previous;
const currId = rec && rec.order_id ? String(rec.order_id) : "";
const prevId = prev && prev.order_id ? String(prev.order_id) : "";
if (currId) orderIds.push(currId);
if (prevId && prevId !== currId) orderIds.push(prevId);
for (const orderId of orderIds) {
  const lines = db.query("purchase", "purchase_order_line", {
    filter: { field: "order_id", op: "eq", value: orderId },
    limit: 200,
  }).data;
  let untaxed = new Decimal("0.00");
  let tax = new Decimal("0.00");
  for (const line of lines) {
    untaxed = untaxed.add(new Decimal(String(line.subtotal ?? "0.00")));
    tax = tax.add(new Decimal(String(line.tax_amount ?? "0.00")));
  }
  const total = untaxed.add(tax).round(2, "HALF_UP");
  db.update("purchase", "purchase_order", orderId, {
    amount_untaxed: untaxed.round(2, "HALF_UP").toFixed(2),
    amount_tax: tax.round(2, "HALF_UP").toFixed(2),
    amount_total: total.toFixed(2),
  });
}
return {};
`,
    enabled: true,
  }),
  script({
    name: "po_line_after_delete",
    label: "Recalculate PO Totals After Line Delete",
    trigger: "after_delete",
    modelApiName: "purchase_order_line",
    watchFields: null,
    sourceTs: `const prev = ctx.previous ?? ctx.record;
const orderId = prev && prev.order_id ? String(prev.order_id) : "";
if (!orderId) return {};
const lines = db.query("purchase", "purchase_order_line", {
  filter: { field: "order_id", op: "eq", value: orderId },
  limit: 200,
}).data;
let untaxed = new Decimal("0.00");
let tax = new Decimal("0.00");
for (const line of lines) {
  untaxed = untaxed.add(new Decimal(String(line.subtotal ?? "0.00")));
  tax = tax.add(new Decimal(String(line.tax_amount ?? "0.00")));
}
const total = untaxed.add(tax).round(2, "HALF_UP");
db.update("purchase", "purchase_order", orderId, {
  amount_untaxed: untaxed.round(2, "HALF_UP").toFixed(2),
  amount_tax: tax.round(2, "HALF_UP").toFixed(2),
  amount_total: total.toFixed(2),
});
return {};
`,
    enabled: true,
  }),
  script({
    name: "agreement_before_create",
    label: "Purchase Agreement Before Create",
    trigger: "before_create",
    modelApiName: "purchase_agreement",
    watchFields: null,
    sourceTs: `const rec = ctx.record;
const patch: Record<string, unknown> = {};
if (!rec.name || String(rec.name).trim() === "") {
  patch.name = seq.next("purchase_agreement_seq");
}
return patch;
`,
    enabled: true,
  }),
  script({
    name: "confirm_purchase_order",
    label: "Confirm Purchase Order",
    trigger: "action",
    modelApiName: "purchase_order",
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

const po = ctx.record;
const poId = String(po.id ?? "");
const currentStatus = String(po.status ?? "draft");
if (currentStatus === "purchase" || currentStatus === "done" || currentStatus === "cancel") {
  abort("INVALID_STATE", "Purchase order cannot be confirmed in status: " + currentStatus);
}

const linesRes = db.query("purchase", "purchase_order_line", {
  filter: { field: "order_id", op: "eq", value: poId },
  limit: 200,
});
const lines = linesRes.data;
if (lines.length === 0) {
  abort("VALIDATION_ERROR", "Cannot confirm a purchase order with no lines.");
}

let totalUntaxed2 = 0n;
let totalTax2 = 0n;

for (const line of lines) {
  const qty4 = toFixedScaled(String(line.qty_ordered ?? "0"), 4);
  const price4 = toFixedScaled(String(line.unit_price ?? "0"), 4);
  const disc2 = toFixedScaled(String(line.discount_pct ?? "0"), 2);
  const gross8 = qty4 * price4;
  const netFactor4 = 10000n - disc2;
  const net2 = divRoundHalfUp(gross8 * netFactor4, 10000000000n);

  let subtotal2 = net2;
  let tax2 = 0n;
  const taxId = line.tax_id ? String(line.tax_id) : "";
  if (taxId) {
    const taxRec = db.get("accounting", "tax", taxId);
    if (taxRec) {
      const taxType = String(taxRec.amount_type ?? "percent");
      const taxVal4 = toFixedScaled(String(taxRec.amount ?? "0"), 4);
      const priceInclude = Boolean(taxRec.price_include);
      if (taxVal4 !== 0n) {
        if (taxType === "fixed") {
          tax2 = divRoundHalfUp(qty4 * taxVal4, 1000000n);
          if (priceInclude) subtotal2 = net2 - tax2;
        } else if (priceInclude) {
          subtotal2 = divRoundHalfUp(net2 * 1000000n, 1000000n + taxVal4);
          tax2 = net2 - subtotal2;
        } else {
          tax2 = divRoundHalfUp(net2 * taxVal4, 1000000n);
        }
      }
    }
  }
  const lineTotal2 = subtotal2 + tax2;
  totalUntaxed2 += subtotal2;
  totalTax2 += tax2;

  db.update("purchase", "purchase_order_line", String(line.id), {
    subtotal: formatFixed(subtotal2, 2),
    tax_amount: formatFixed(tax2, 2),
    line_total: formatFixed(lineTotal2, 2),
  });
}

const amountTotal2 = totalUntaxed2 + totalTax2;
const threshold2 = toFixedScaled(String(po.approval_threshold ?? "0"), 2);
const inputObj =
  (ctx as unknown as { payload?: Record<string, unknown>; input?: Record<string, unknown> })
    .payload ??
  (ctx as unknown as { input?: Record<string, unknown> }).input ??
  {};
const forceApprove = inputObj.forceApprove === true;

if (threshold2 > 0n && amountTotal2 > threshold2 && currentStatus !== "to_approve" && !forceApprove) {
  db.update("purchase", "purchase_order", poId, {
    amount_untaxed: formatFixed(totalUntaxed2, 2),
    amount_tax: formatFixed(totalTax2, 2),
    status: "to_approve",
  });
  notify.send({
    role: "admin",
    title: "Purchase Order Approval Required",
    body: "PO " + String(po.name ?? poId) + " total " + formatFixed(amountTotal2, 2) + " exceeds approval threshold.",
    variant: "warning",
  });
  ui.toast("Order routed for approval (exceeds threshold).", "info");
  ui.refresh();
  return { status: "to_approve", amount_total: formatFixed(amountTotal2, 2) };
}

db.update("purchase", "purchase_order", poId, {
  amount_untaxed: formatFixed(totalUntaxed2, 2),
  amount_tax: formatFixed(totalTax2, 2),
  status: "purchase",
  receipt_status: "pending",
  billing_status: "to_bill",
  three_way_match: "pending",
});

// Resolve inventory operation type and locations for Incoming Receipt
let opTypeId = po.operation_type_id ? String(po.operation_type_id) : "";
let warehouseId = po.warehouse_id ? String(po.warehouse_id) : "";
let opTypeRec: Record<string, unknown> | null = opTypeId
  ? (db.get("inventory", "operation_type", opTypeId) as Record<string, unknown> | null)
  : null;

if (!opTypeRec) {
  const opFilters = warehouseId
    ? {
        and: [
          { field: "code", op: "eq", value: "incoming" },
          { field: "warehouse_id", op: "eq", value: warehouseId },
        ],
      }
    : { field: "code", op: "eq", value: "incoming" };
  const opRes = db.query("inventory", "operation_type", { filter: opFilters, limit: 1 });
  opTypeRec = (opRes.data[0] as Record<string, unknown> | undefined) ?? null;
  if (!opTypeRec && warehouseId) {
    const fallbackOp = db.query("inventory", "operation_type", {
      filter: { field: "code", op: "eq", value: "incoming" },
      limit: 1,
    });
    opTypeRec = (fallbackOp.data[0] as Record<string, unknown> | undefined) ?? null;
  }
}

if (!opTypeRec) {
  abort("VALIDATION_ERROR", "No incoming operation type found in Inventory app.");
}
opTypeId = String(opTypeRec.id);
if (!warehouseId && opTypeRec.warehouse_id) {
  warehouseId = String(opTypeRec.warehouse_id);
}

let srcLocationId = opTypeRec.default_src_location_id ? String(opTypeRec.default_src_location_id) : "";
if (!srcLocationId) {
  const vendorLocRes = db.query("inventory", "stock_location", {
    filter: { field: "usage", op: "eq", value: "vendor" },
    limit: 1,
  });
  if (vendorLocRes.data[0]) srcLocationId = String(vendorLocRes.data[0].id);
}

let dstLocationId = opTypeRec.default_dst_location_id ? String(opTypeRec.default_dst_location_id) : "";
if (!dstLocationId && warehouseId) {
  const wh = db.get("inventory", "warehouse", warehouseId);
  if (wh && wh.input_location_id) dstLocationId = String(wh.input_location_id);
  else if (wh && wh.lot_stock_location_id) dstLocationId = String(wh.lot_stock_location_id);
}
if (!dstLocationId) {
  const internalLocRes = db.query("inventory", "stock_location", {
    filter: { field: "usage", op: "eq", value: "internal" },
    limit: 1,
  });
  if (internalLocRes.data[0]) dstLocationId = String(internalLocRes.data[0].id);
}

if (!srcLocationId || !dstLocationId) {
  abort("VALIDATION_ERROR", "Vendor and internal stock locations are required to create a receipt.");
}

const scheduledDate = String(po.date_planned ?? po.order_date ?? new Date().toISOString().slice(0, 10));
const poOrigin = String(po.name ?? poId);

const pickingPayload: Record<string, unknown> = {
  operation_type_id: opTypeId,
  partner_id: String(po.vendor_id ?? ""),
  src_location_id: srcLocationId,
  dst_location_id: dstLocationId,
  scheduled_date: scheduledDate,
  origin: poOrigin,
  status: "ready",
  priority: "normal",
};
if (warehouseId) pickingPayload.warehouse_id = warehouseId;

const picking = db.create("inventory", "stock_picking", pickingPayload);
const pickingId = String(picking.id);

for (const line of lines) {
  const qtyOrderedStr = formatFixed(toFixedScaled(String(line.qty_ordered ?? "0"), 4), 4);
  const qtyInt = Math.max(1, Math.round(Number(qtyOrderedStr)));
  const movePayload: Record<string, unknown> = {
    picking_id: pickingId,
    move_type: "receipt",
    quantity: qtyInt,
    move_date: scheduledDate,
    status: "ready",
    reference: poOrigin,
    catalog_product_id: String(line.product_id),
    src_location_id: srcLocationId,
    dst_location_id: dstLocationId,
    qty_demand: qtyOrderedStr,
    qty_done: "0.0000",
    unit_cost: formatFixed(toFixedScaled(String(line.unit_price ?? "0"), 4), 4),
  };
  if (warehouseId) movePayload.warehouse_id = warehouseId;
  if (line.variant_id) movePayload.variant_id = String(line.variant_id);
  if (line.uom_id) movePayload.uom_id = String(line.uom_id);
  db.create("inventory", "stock_move", movePayload);
}

ui.toast("Purchase order confirmed and incoming receipt created.", "success");
ui.refresh();
return {
  status: "purchase",
  picking_id: pickingId,
  amount_untaxed: formatFixed(totalUntaxed2, 2),
  amount_tax: formatFixed(totalTax2, 2),
  amount_total: formatFixed(amountTotal2, 2),
};
`,
    enabled: true,
  }),
  script({
    name: "sync_po_receipts",
    label: "Sync PO Receipts",
    trigger: "action",
    modelApiName: "purchase_order",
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

const po = ctx.record;
const poId = String(po.id ?? "");
const poOrigin = String(po.name ?? poId);

const pickingsRes = db.query("inventory", "stock_picking", {
  filter: { field: "origin", op: "eq", value: poOrigin },
  limit: 100,
});

const receivedByKey = new Map<string, bigint>();
for (const picking of pickingsRes.data) {
  const movesRes = db.query("inventory", "stock_move", {
    filter: {
      and: [
        { field: "picking_id", op: "eq", value: String(picking.id) },
        { field: "status", op: "eq", value: "done" },
      ],
    },
    limit: 200,
  });
  for (const move of movesRes.data) {
    const prodId = String(move.catalog_product_id ?? "");
    if (!prodId) continue;
    const varId = move.variant_id ? String(move.variant_id) : "";
    const key = prodId + "::" + varId;
    const rawDone = move.qty_done !== undefined && move.qty_done !== null && String(move.qty_done) !== "0.0000"
      ? String(move.qty_done)
      : String(move.quantity ?? "0");
    const done4 = toFixedScaled(rawDone, 4);
    receivedByKey.set(key, (receivedByKey.get(key) ?? 0n) + done4);
  }
}

const linesRes = db.query("purchase", "purchase_order_line", {
  filter: { field: "order_id", op: "eq", value: poId },
  limit: 200,
});
const lines = linesRes.data;

let totalReceived4 = 0n;
let allFull = lines.length > 0;
let anyException = false;
let anyActivity = false;
let allMatched = lines.length > 0;

for (const line of lines) {
  const prodId = String(line.product_id ?? "");
  const varId = line.variant_id ? String(line.variant_id) : "";
  const key = prodId + "::" + varId;
  const fallbackKey = prodId + "::";
  const rec4 = receivedByKey.get(key) ?? (varId ? 0n : (receivedByKey.get(fallbackKey) ?? 0n));
  const ord4 = toFixedScaled(String(line.qty_ordered ?? "0"), 4);
  const bill4 = toFixedScaled(String(line.qty_billed ?? "0"), 4);

  totalReceived4 += rec4;
  if (rec4 < ord4) allFull = false;
  if (rec4 > 0n || bill4 > 0n) anyActivity = true;

  const prod = prodId ? db.get("products", "product", prodId) : null;
  const policy = String((prod as Record<string, unknown> | null)?.purchase_control_policy ?? "received");
  if (policy === "received" && bill4 > rec4) anyException = true;
  if (bill4 > ord4) anyException = true;
  const expected = policy === "ordered" ? ord4 : rec4;
  if (rec4 < ord4 || bill4 !== expected) allMatched = false;

  db.update("purchase", "purchase_order_line", String(line.id), {
    qty_received: formatFixed(rec4, 4),
  });
}

const receiptStatus = totalReceived4 === 0n ? "pending" : (allFull ? "full" : "partial");
const threeWayMatch = anyException ? "exception" : (!anyActivity ? "pending" : (allMatched ? "ok" : "pending"));

db.update("purchase", "purchase_order", poId, {
  receipt_status: receiptStatus,
  three_way_match: threeWayMatch,
});

ui.toast("Receipts synced (" + receiptStatus + ").", "success");
ui.refresh();
return { receipt_status: receiptStatus, three_way_match: threeWayMatch };
`,
    enabled: true,
  }),
  script({
    name: "create_vendor_bill",
    label: "Create Vendor Bill",
    trigger: "action",
    modelApiName: "purchase_order",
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

const po = ctx.record;
const poId = String(po.id ?? "");
const inputObj =
  (ctx as unknown as { payload?: Record<string, unknown>; input?: Record<string, unknown> })
    .payload ??
  (ctx as unknown as { input?: Record<string, unknown> }).input ??
  {};
const forceException = inputObj.forceException === true;

const linesRes = db.query("purchase", "purchase_order_line", {
  filter: { field: "order_id", op: "eq", value: poId },
  limit: 200,
});
const lines = linesRes.data;
if (lines.length === 0) {
  abort("VALIDATION_ERROR", "Cannot create a vendor bill with no order lines.");
}

interface BillCandidate {
  line: Record<string, unknown>;
  qty4: bigint;
  policy: string;
  isException: boolean;
}
const candidates: BillCandidate[] = [];
for (const line of lines) {
  const prodId = String(line.product_id ?? "");
  const prod = prodId ? (db.get("products", "product", prodId) as Record<string, unknown> | null) : null;
  const policy = String(prod?.purchase_control_policy ?? "received");
  const ord4 = toFixedScaled(String(line.qty_ordered ?? "0"), 4);
  const rec4 = toFixedScaled(String(line.qty_received ?? "0"), 4);
  const bill4 = toFixedScaled(String(line.qty_billed ?? "0"), 4);
  const cap4 = policy === "ordered" ? ord4 : rec4;
  let billable4 = cap4 - bill4;
  let isException = false;
  if (billable4 <= 0n && forceException) {
    billable4 = ord4 - bill4;
    isException = billable4 > 0n;
  }
  if (billable4 > 0n) {
    candidates.push({ line, qty4: billable4, policy, isException });
  }
}

if (candidates.length === 0) {
  abort("THREE_WAY_MATCH_BLOCKED", "No billable quantity available under product control policy (receive items first or pass forceException).");
}

// Resolve required contacts.contact ID for accounting.invoice.customer_id
let contactId = "";
const vendorRec = po.vendor_id ? (db.get("contacts", "partner", String(po.vendor_id)) as Record<string, unknown> | null) : null;
if (vendorRec && vendorRec.email) {
  const matchedContact = db.query("contacts", "contact", {
    filter: { field: "email", op: "eq", value: String(vendorRec.email) },
    limit: 1,
  });
  if (matchedContact.data[0]) contactId = String(matchedContact.data[0].id);
}
if (!contactId) {
  const anyContact = db.query("contacts", "contact", { limit: 1 });
  if (anyContact.data[0]) contactId = String(anyContact.data[0].id);
}
if (!contactId) {
  abort("VALIDATION_ERROR", "At least one contact record is required in Contacts to create a vendor bill.");
}

let totalSubtotal2 = 0n;
let totalTax2 = 0n;
const preparedLines: Array<{
  line: Record<string, unknown>;
  qty4: bigint;
  unitPrice2: bigint;
  discountPct2: bigint;
  subtotal2: bigint;
}> = [];

for (const cand of candidates) {
  const line = cand.line;
  const price4 = toFixedScaled(String(line.unit_price ?? "0"), 4);
  const disc2 = toFixedScaled(String(line.discount_pct ?? "0"), 2);
  const net2 = divRoundHalfUp(cand.qty4 * price4 * (10000n - disc2), 10000000000n);
  const unitPrice2 = divRoundHalfUp(price4, 100n);
  totalSubtotal2 += net2;

  const taxId = line.tax_id ? String(line.tax_id) : "";
  if (taxId) {
    const taxRec = db.get("accounting", "tax", taxId) as Record<string, unknown> | null;
    if (taxRec) {
      const taxType = String(taxRec.amount_type ?? "percent");
      const taxVal4 = toFixedScaled(String(taxRec.amount ?? "0"), 4);
      if (taxType === "fixed") {
        totalTax2 += divRoundHalfUp(cand.qty4 * taxVal4, 1000000n);
      } else {
        totalTax2 += divRoundHalfUp(net2 * taxVal4, 1000000n);
      }
    }
  }
  preparedLines.push({ line, qty4: cand.qty4, unitPrice2, discountPct2: disc2, subtotal2: net2 });
}

const effectiveTaxRate2 = totalSubtotal2 > 0n ? divRoundHalfUp(totalTax2 * 10000n, totalSubtotal2) : 0n;
const today = new Date().toISOString().slice(0, 10);
const dueDate = String(po.date_planned ?? today);

const invoicePayload: Record<string, unknown> = {
  customer_id: contactId,
  partner_id: String(po.vendor_id ?? ""),
  invoice_type: "in_invoice",
  invoice_date: today,
  due_date: dueDate,
  status: "draft",
  subtotal: formatFixed(totalSubtotal2, 2),
  tax_rate: formatFixed(effectiveTaxRate2, 2),
  amount_paid: "0.00",
  notes: "Vendor Bill for " + String(po.name ?? poId),
};
if (po.payment_term_id) invoicePayload.payment_term_id = String(po.payment_term_id);
if (po.fiscal_position_id) invoicePayload.fiscal_position_id = String(po.fiscal_position_id);

const bill = db.create("accounting", "invoice", invoicePayload);
const billId = String(bill.id);

for (const pl of preparedLines) {
  const linePayload: Record<string, unknown> = {
    invoice_id: billId,
    product_id: String(pl.line.product_id),
    description: String(pl.line.description || po.name || "Purchase Order Line"),
    quantity: formatFixed(pl.qty4, 4),
    unit_price: formatFixed(pl.unitPrice2, 2),
    discount_pct: formatFixed(pl.discountPct2, 2),
    subtotal: formatFixed(pl.subtotal2, 2),
  };
  if (pl.line.tax_id) linePayload.tax_id = String(pl.line.tax_id);
  db.create("accounting", "invoice_line", linePayload);

  const prevBilled4 = toFixedScaled(String(pl.line.qty_billed ?? "0"), 4);
  db.update("purchase", "purchase_order_line", String(pl.line.id), {
    qty_billed: formatFixed(prevBilled4 + pl.qty4, 4),
  });
}

// Recompute billing_status and three_way_match
const refreshedLines = db.query("purchase", "purchase_order_line", {
  filter: { field: "order_id", op: "eq", value: poId },
  limit: 200,
}).data;

let allBilled = refreshedLines.length > 0;
let anyException = candidates.some((c) => c.isException);
let allMatched = refreshedLines.length > 0;

for (const l of refreshedLines) {
  const prodId = String(l.product_id ?? "");
  const prod = prodId ? (db.get("products", "product", prodId) as Record<string, unknown> | null) : null;
  const policy = String(prod?.purchase_control_policy ?? "received");
  const ord4 = toFixedScaled(String(l.qty_ordered ?? "0"), 4);
  const rec4 = toFixedScaled(String(l.qty_received ?? "0"), 4);
  const bill4 = toFixedScaled(String(l.qty_billed ?? "0"), 4);
  if (bill4 < ord4) allBilled = false;
  if (policy === "received" && bill4 > rec4) anyException = true;
  if (bill4 > ord4) anyException = true;
  const expected = policy === "ordered" ? ord4 : rec4;
  if (rec4 < ord4 || bill4 !== expected) allMatched = false;
}

const billingStatus = allBilled ? "billed" : "to_bill";
const threeWayMatch = anyException ? "exception" : (allMatched ? "ok" : "pending");

db.update("purchase", "purchase_order", poId, {
  billing_status: billingStatus,
  three_way_match: threeWayMatch,
});

ui.toast("Draft vendor bill created.", "success");
ui.refresh();
return {
  invoice_id: billId,
  billing_status: billingStatus,
  three_way_match: threeWayMatch,
  subtotal: formatFixed(totalSubtotal2, 2),
};
`,
    enabled: true,
  }),
  script({
    name: "create_rfq_from_agreement",
    label: "Create RFQ from Agreement",
    trigger: "action",
    modelApiName: "purchase_agreement",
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

const agreement = ctx.record;
const agreementId = String(agreement.id ?? "");
if (String(agreement.status ?? "") !== "ongoing") {
  abort("INVALID_STATE", "Only ongoing purchase agreements can generate RFQs.");
}

const inputObj =
  (ctx as unknown as { payload?: Record<string, unknown>; input?: Record<string, unknown> })
    .payload ??
  (ctx as unknown as { input?: Record<string, unknown> }).input ??
  {};
const vendorId = String(inputObj.vendorId ?? agreement.vendor_id ?? "");
if (!vendorId) {
  abort("VALIDATION_ERROR", "A vendor is required to create an RFQ from this agreement.");
}

const agLines = db.query("purchase", "purchase_agreement_line", {
  filter: { field: "agreement_id", op: "eq", value: agreementId },
  limit: 200,
}).data;
if (agLines.length === 0) {
  abort("VALIDATION_ERROR", "Purchase agreement has no lines.");
}

const today = new Date().toISOString().slice(0, 10);
const po = db.create("purchase", "purchase_order", {
  vendor_id: vendorId,
  agreement_id: agreementId,
  order_date: today,
  currency_code: String(agreement.currency_code ?? "EGP"),
  status: "draft",
  receipt_status: "pending",
  billing_status: "nothing",
  three_way_match: "pending",
  notes: "Generated from agreement " + String(agreement.name ?? agreementId),
});
const poId = String(po.id);

let createdLines = 0;
for (const agLine of agLines) {
  const target4 = toFixedScaled(String(agLine.qty_target ?? "0"), 4);
  const ordered4 = toFixedScaled(String(agLine.qty_ordered ?? "0"), 4);
  const remaining4 = target4 - ordered4;
  if (remaining4 <= 0n) continue;

  const linePayload: Record<string, unknown> = {
    order_id: poId,
    product_id: String(agLine.product_id),
    qty_ordered: formatFixed(remaining4, 4),
    qty_received: "0.0000",
    qty_billed: "0.0000",
    unit_price: formatFixed(toFixedScaled(String(agLine.unit_price ?? "0"), 4), 4),
    discount_pct: "0.00",
  };
  if (agLine.variant_id) linePayload.variant_id = String(agLine.variant_id);
  if (agLine.uom_id) linePayload.uom_id = String(agLine.uom_id);
  db.create("purchase", "purchase_order_line", linePayload);

  db.update("purchase", "purchase_agreement_line", String(agLine.id), {
    qty_ordered: formatFixed(ordered4 + remaining4, 4),
  });
  createdLines += 1;
}

ui.toast("Draft RFQ created with " + String(createdLines) + " line(s).", "success");
ui.refresh();
return { purchase_order_id: poId, line_count: createdLines };
`,
    enabled: true,
  }),
];
