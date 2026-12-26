import { script } from "@silvermoon/sdk";

export const scripts = [
  script({
    name: "pos_math_lib",
    label: "POS Math Library",
    trigger: "library",
    modelApiName: null,
    watchFields: null,
    sourceTs: `export interface PosLineInput {
  quantity: string | number;
  unitPrice: string | number;
  discountPct?: string | number;
}

export interface PosOrderTotalsResult {
  subtotal: string;
  discountAmount: string;
  taxAmount: string;
  total: string;
}

export interface PosPaymentEntryInput {
  paymentType: string;
  amount: string | number;
  paymentMethodId?: string | null;
  reference?: string | null;
}

export interface PosSplitPaymentResult {
  payments: Array<{
    paymentType: string;
    amount: string;
    paymentMethodId: string | null;
    reference: string | null;
  }>;
  totalPaid: string;
  changeDue: string;
  isShort: boolean;
  shortfall: string;
  isSplit: boolean;
}

export interface PosSessionCashSummaryResult {
  openingCash: string;
  cashInTotal: string;
  cashOutTotal: string;
  cashSales: string;
  cardSales: string;
  totalSales: string;
  totalTax: string;
  expectedCash: string;
  closingCash: string;
  cashDifference: string;
}

export function pow10(n: number): bigint {
  let out = 1n;
  for (let i = 0; i < n; i += 1) {
    out *= 10n;
  }
  return out;
}

export function divRoundHalfUp(num: bigint, den: bigint): bigint {
  if (den <= 0n) {
    throw new Error("Division by zero");
  }
  const negative = num < 0n;
  const absNum = negative ? -num : num;
  const q = (absNum + den / 2n) / den;
  return negative ? -q : q;
}

export function toScaled(value: string | number | null | undefined, scale: number): bigint {
  if (value === null || value === undefined || value === "") {
    return 0n;
  }
  const raw = String(value).trim();
  if (!raw) {
    return 0n;
  }
  const negative = raw.startsWith("-");
  const cleaned = raw.replace(/^[+-]/, "");
  const parts = cleaned.split(".");
  const intPart = parts[0] || "0";
  const fracPart = parts[1] || "";
  if (!/^\\d+$/.test(intPart) || (fracPart !== "" && !/^\\d+$/.test(fracPart))) {
    return 0n;
  }
  const padded = (fracPart + "0".repeat(scale + 1)).slice(0, scale + 1);
  const baseFrac = padded.slice(0, scale);
  const roundDigit = Number(padded.slice(scale, scale + 1));
  let mag = BigInt(intPart) * pow10(scale) + (baseFrac ? BigInt(baseFrac) : 0n);
  if (roundDigit >= 5) {
    mag += 1n;
  }
  return negative ? -mag : mag;
}

export function fromScaled(value: bigint, scale: number): string {
  const negative = value < 0n;
  const absVal = negative ? -value : value;
  const factor = pow10(scale);
  const intPart = absVal / factor;
  const fracPart = (absVal % factor).toString().padStart(scale, "0");
  return (negative ? "-" : "") + intPart.toString() + "." + fracPart;
}

export function computePosOrderTotals(
  lines: PosLineInput[],
  taxRatePct: string | number = 0,
  taxIncluded: boolean = false,
): PosOrderTotalsResult {
  let grossCents = 0n;
  let discountCents = 0n;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const qtyScaled = toScaled(line.quantity, 4);
    const priceCents = toScaled(line.unitPrice, 2);
    const discBps = toScaled(line.discountPct ?? 0, 2);
    const lineGrossCents = divRoundHalfUp(qtyScaled * priceCents, 10000n);
    const lineDiscCents = divRoundHalfUp(lineGrossCents * discBps, 10000n);
    grossCents += lineGrossCents;
    discountCents += lineDiscCents;
  }
  const netAfterDisc = grossCents - discountCents;
  const rateBps = toScaled(taxRatePct, 2);
  let subtotalCents = netAfterDisc;
  let taxCents = 0n;
  let totalCents = netAfterDisc;
  if (rateBps > 0n) {
    if (taxIncluded) {
      totalCents = netAfterDisc;
      subtotalCents = divRoundHalfUp(netAfterDisc * 10000n, 10000n + rateBps);
      taxCents = totalCents - subtotalCents;
    } else {
      subtotalCents = netAfterDisc;
      taxCents = divRoundHalfUp(netAfterDisc * rateBps, 10000n);
      totalCents = subtotalCents + taxCents;
    }
  }
  return {
    subtotal: fromScaled(subtotalCents, 2),
    discountAmount: fromScaled(discountCents, 2),
    taxAmount: fromScaled(taxCents, 2),
    total: fromScaled(totalCents, 2),
  };
}

export function computeSplitPayments(
  orderTotal: string | number,
  entries: PosPaymentEntryInput[],
): PosSplitPaymentResult {
  const totalCents = toScaled(orderTotal, 2);
  let paidCents = 0n;
  const normalized: Array<{
    paymentType: string;
    amount: string;
    paymentMethodId: string | null;
    reference: string | null;
  }> = [];
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    const amtCents = toScaled(entry.amount, 2);
    if (amtCents <= 0n) {
      continue;
    }
    paidCents += amtCents;
    normalized.push({
      paymentType: String(entry.paymentType || "cash"),
      amount: fromScaled(amtCents, 2),
      paymentMethodId: entry.paymentMethodId ? String(entry.paymentMethodId) : null,
      reference: entry.reference ? String(entry.reference) : null,
    });
  }
  const diffCents = paidCents - totalCents;
  const isShort = diffCents < 0n;
  const changeCents = diffCents > 0n ? diffCents : 0n;
  const shortfallCents = isShort ? -diffCents : 0n;
  return {
    payments: normalized,
    totalPaid: fromScaled(paidCents, 2),
    changeDue: fromScaled(changeCents, 2),
    isShort,
    shortfall: fromScaled(shortfallCents, 2),
    isSplit: normalized.length > 1,
  };
}

export function computeSessionCashSummary(params: {
  openingCash: string | number;
  cashInTotal?: string | number;
  cashOutTotal?: string | number;
  cashSales: string | number;
  cardSales: string | number;
  totalSales: string | number;
  totalTax?: string | number;
  closingCash?: string | number | null;
}): PosSessionCashSummaryResult {
  const openingCents = toScaled(params.openingCash, 2);
  const cashInCents = toScaled(params.cashInTotal ?? 0, 2);
  const cashOutCents = toScaled(params.cashOutTotal ?? 0, 2);
  const cashSalesCents = toScaled(params.cashSales, 2);
  const cardSalesCents = toScaled(params.cardSales, 2);
  const totalSalesCents = toScaled(params.totalSales, 2);
  const totalTaxCents = toScaled(params.totalTax ?? 0, 2);
  const expectedCents = openingCents + cashInCents - cashOutCents + cashSalesCents;
  const closingCents =
    params.closingCash === null || params.closingCash === undefined || params.closingCash === ""
      ? expectedCents
      : toScaled(params.closingCash, 2);
  const diffCents = closingCents - expectedCents;
  return {
    openingCash: fromScaled(openingCents, 2),
    cashInTotal: fromScaled(cashInCents, 2),
    cashOutTotal: fromScaled(cashOutCents, 2),
    cashSales: fromScaled(cashSalesCents, 2),
    cardSales: fromScaled(cardSalesCents, 2),
    totalSales: fromScaled(totalSalesCents, 2),
    totalTax: fromScaled(totalTaxCents, 2),
    expectedCash: fromScaled(expectedCents, 2),
    closingCash: fromScaled(closingCents, 2),
    cashDifference: fromScaled(diffCents, 2),
  };
}
`,
    enabled: true,
  }),
  script({
    name: "complete_pos_order",
    label: "Complete POS Order",
    trigger: "action",
    modelApiName: "pos_order",
    watchFields: null,
    sourceTs: `function pow10(n: number): bigint {
  let out = 1n;
  for (let i = 0; i < n; i += 1) {
    out *= 10n;
  }
  return out;
}

function toScaled(value: unknown, scale: number): bigint {
  if (value === null || value === undefined || value === "") {
    return 0n;
  }
  const raw = String(value).trim();
  if (!raw) {
    return 0n;
  }
  const negative = raw.startsWith("-");
  const cleaned = raw.replace(/^[+-]/, "");
  const parts = cleaned.split(".");
  const intPart = parts[0] || "0";
  const fracPart = parts[1] || "";
  if (!/^\\d+$/.test(intPart) || (fracPart !== "" && !/^\\d+$/.test(fracPart))) {
    return 0n;
  }
  const padded = (fracPart + "0".repeat(scale + 1)).slice(0, scale + 1);
  const baseFrac = padded.slice(0, scale);
  const roundDigit = Number(padded.slice(scale, scale + 1));
  let mag = BigInt(intPart) * pow10(scale) + (baseFrac ? BigInt(baseFrac) : 0n);
  if (roundDigit >= 5) {
    mag += 1n;
  }
  return negative ? -mag : mag;
}

function fromScaled(value: bigint, scale: number): string {
  const negative = value < 0n;
  const absVal = negative ? -value : value;
  const factor = pow10(scale);
  const intPart = absVal / factor;
  const fracPart = (absVal % factor).toString().padStart(scale, "0");
  return (negative ? "-" : "") + intPart.toString() + "." + fracPart;
}

const rec = ctx.record as Record<string, unknown>;
const orderId = String(rec.id ?? "");
if (!orderId) {
  abort("VALIDATION_ERROR", "POS order ID is required");
}

const status = String(rec.status ?? "draft");
if (status === "paid" || status === "refunded") {
  abort("ALREADY_PAID", "POS order is already " + status);
}

const input = ((ctx as unknown as { payload?: Record<string, unknown>; input?: Record<string, unknown> }).payload ??
  (ctx as unknown as { input?: Record<string, unknown> }).input ??
  {}) as Record<string, unknown>;
const totalCents = toScaled(rec.total ?? "0.00", 2);

const rawPayments = Array.isArray(input.payments) ? input.payments : null;
const normalizedPayments: Array<{
  paymentType: string;
  amountCents: bigint;
  paymentMethodId: string | null;
  reference: string | null;
}> = [];

if (rawPayments && rawPayments.length > 0) {
  for (let i = 0; i < rawPayments.length; i += 1) {
    const entry = rawPayments[i] as Record<string, unknown>;
    const amtCents = toScaled(entry.amount ?? "0.00", 2);
    if (amtCents <= 0n) {
      continue;
    }
    const pType = String(entry.paymentType ?? entry.payment_type ?? "cash");
    const pmIdRaw = entry.paymentMethodId ?? entry.payment_method_id;
    const refRaw = entry.reference;
    normalizedPayments.push({
      paymentType: pType,
      amountCents: amtCents,
      paymentMethodId: pmIdRaw ? String(pmIdRaw) : null,
      reference: refRaw ? String(refRaw) : null,
    });
  }
} else {
  const fallbackMethod = String(rec.payment_method ?? "cash");
  const tenderedRaw = rec.amount_tendered;
  const fallbackAmt =
    tenderedRaw !== null && tenderedRaw !== undefined && toScaled(tenderedRaw, 2) > 0n
      ? toScaled(tenderedRaw, 2)
      : totalCents;
  normalizedPayments.push({
    paymentType: fallbackMethod === "split" ? "cash" : fallbackMethod,
    amountCents: fallbackAmt,
    paymentMethodId: null,
    reference: null,
  });
}

let paidCents = 0n;
for (let i = 0; i < normalizedPayments.length; i += 1) {
  paidCents += normalizedPayments[i].amountCents;
}

if (paidCents < totalCents) {
  abort(
    "INSUFFICIENT_PAYMENT",
    "Total paid (" + fromScaled(paidCents, 2) + ") is less than order total (" + fromScaled(totalCents, 2) + ")",
  );
}

const changeCents = paidCents - totalCents;
const isSplit = normalizedPayments.length > 1;
const finalPaymentMethod = isSplit
  ? "split"
  : normalizedPayments[0].paymentType === "card"
    ? "card"
    : "cash";

const nowIso = new Date().toISOString();
const sessionId = rec.session_id ? String(rec.session_id) : null;

const createdPaymentIds: string[] = [];
for (let i = 0; i < normalizedPayments.length; i += 1) {
  const p = normalizedPayments[i];
  const created = db.create("pos", "pos_payment", {
    order_id: orderId,
    session_id: sessionId,
    payment_method_id: p.paymentMethodId,
    payment_type: p.paymentType,
    amount: fromScaled(p.amountCents, 2),
    payment_date: nowIso,
    reference: p.reference,
  });
  createdPaymentIds.push(String(created.id ?? ""));
}

let operationTypeId = input.operationTypeId
  ? String(input.operationTypeId)
  : input.operation_type_id
    ? String(input.operation_type_id)
    : "";
let srcLocationId = input.srcLocationId
  ? String(input.srcLocationId)
  : input.src_location_id
    ? String(input.src_location_id)
    : "";
let dstLocationId = input.dstLocationId
  ? String(input.dstLocationId)
  : input.dst_location_id
    ? String(input.dst_location_id)
    : "";
let warehouseId = input.warehouseId
  ? String(input.warehouseId)
  : input.warehouse_id
    ? String(input.warehouse_id)
    : "";

const configId = rec.config_id ? String(rec.config_id) : "";
if (configId && (!operationTypeId || !srcLocationId || !dstLocationId || !warehouseId)) {
  const cfg = db.get("pos", "pos_config", configId) as Record<string, unknown> | null;
  if (cfg) {
    if (!operationTypeId && cfg.operation_type_id) {
      operationTypeId = String(cfg.operation_type_id);
    }
    if (!warehouseId && cfg.warehouse_id) {
      warehouseId = String(cfg.warehouse_id);
    }
  }
}

if (operationTypeId && (!srcLocationId || !dstLocationId || !warehouseId)) {
  const opType = db.get("inventory", "operation_type", operationTypeId) as Record<string, unknown> | null;
  if (opType) {
    if (!srcLocationId && opType.default_src_location_id) {
      srcLocationId = String(opType.default_src_location_id);
    }
    if (!dstLocationId && opType.default_dst_location_id) {
      dstLocationId = String(opType.default_dst_location_id);
    }
    if (!warehouseId && opType.warehouse_id) {
      warehouseId = String(opType.warehouse_id);
    }
  }
}

let pickingId: string | null = null;
if (operationTypeId && srcLocationId && dstLocationId) {
  const linesRes = db.query("pos", "pos_order_line", {
    filter: { field: "order_id", op: "eq", value: orderId },
    limit: 200,
  });
  const todayStr = nowIso.slice(0, 10);
  const originStr = String(rec.order_number ?? orderId);
  const picking = db.create("inventory", "stock_picking", {
    operation_type_id: operationTypeId,
    warehouse_id: warehouseId || null,
    partner_id: rec.partner_id ? String(rec.partner_id) : null,
    src_location_id: srcLocationId,
    dst_location_id: dstLocationId,
    scheduled_date: todayStr,
    date_done: nowIso,
    origin: originStr,
    status: "done",
  });
  pickingId = String(picking.id ?? "");

  const orderLines = linesRes.data as Array<Record<string, unknown>>;
  for (let i = 0; i < orderLines.length; i += 1) {
    const line = orderLines[i];
    const qtyScaled = toScaled(line.quantity ?? 0, 4);
    if (qtyScaled <= 0n) {
      continue;
    }
    const qtyDecimalStr = fromScaled(qtyScaled, 4);
    const catalogProductId = line.catalog_product_id ? String(line.catalog_product_id) : "";
    const variantId = line.variant_id ? String(line.variant_id) : null;
    const salesProductId = line.product_id ? String(line.product_id) : null;

    db.create("inventory", "stock_move", {
      move_type: "delivery",
      product_id: salesProductId,
      catalog_product_id: catalogProductId || null,
      variant_id: variantId,
      warehouse_id: warehouseId || null,
      picking_id: pickingId,
      src_location_id: srcLocationId,
      dst_location_id: dstLocationId,
      quantity: Math.max(1, Math.round(Number(line.quantity ?? 1))),
      qty_demand: qtyDecimalStr,
      qty_done: qtyDecimalStr,
      move_date: todayStr,
      status: "done",
      reference: originStr,
    });

    if (catalogProductId) {
      const quantFilter = variantId
        ? {
            and: [
              { field: "product_id", op: "eq", value: catalogProductId },
              { field: "location_id", op: "eq", value: srcLocationId },
              { field: "variant_id", op: "eq", value: variantId },
            ],
          }
        : {
            and: [
              { field: "product_id", op: "eq", value: catalogProductId },
              { field: "location_id", op: "eq", value: srcLocationId },
            ],
          };
      const quantRes = db.query("inventory", "stock_quant", {
        filter: quantFilter,
        limit: 1,
      });
      const existingQuant = quantRes.data[0] as Record<string, unknown> | undefined;
      if (existingQuant) {
        const curQtyScaled = toScaled(existingQuant.quantity ?? "0.0000", 4);
        const newQtyScaled = curQtyScaled - qtyScaled;
        db.update("inventory", "stock_quant", String(existingQuant.id), {
          quantity: fromScaled(newQtyScaled, 4),
        });
      } else {
        db.create("inventory", "stock_quant", {
          product_id: catalogProductId,
          variant_id: variantId,
          location_id: srcLocationId,
          quantity: fromScaled(-qtyScaled, 4),
          reserved_quantity: "0.0000",
        });
      }
    }
  }
}

const orderPatch: Record<string, unknown> = {
  amount_tendered: fromScaled(paidCents, 2),
  change_due: fromScaled(changeCents, 2),
  is_split_payment: isSplit,
  payment_method: finalPaymentMethod,
  status: "paid",
};
if (pickingId) {
  orderPatch.picking_id = pickingId;
}
db.update("pos", "pos_order", orderId, orderPatch);

return {
  orderId,
  status: "paid",
  amountTendered: fromScaled(paidCents, 2),
  changeDue: fromScaled(changeCents, 2),
  isSplitPayment: isSplit,
  paymentIds: createdPaymentIds,
  pickingId,
};
`,
    enabled: true,
  }),
  script({
    name: "close_pos_session",
    label: "Close POS Session",
    trigger: "action",
    modelApiName: "pos_session",
    watchFields: null,
    sourceTs: `function pow10(n: number): bigint {
  let out = 1n;
  for (let i = 0; i < n; i += 1) {
    out *= 10n;
  }
  return out;
}

function toScaled(value: unknown, scale: number): bigint {
  if (value === null || value === undefined || value === "") {
    return 0n;
  }
  const raw = String(value).trim();
  if (!raw) {
    return 0n;
  }
  const negative = raw.startsWith("-");
  const cleaned = raw.replace(/^[+-]/, "");
  const parts = cleaned.split(".");
  const intPart = parts[0] || "0";
  const fracPart = parts[1] || "";
  if (!/^\\d+$/.test(intPart) || (fracPart !== "" && !/^\\d+$/.test(fracPart))) {
    return 0n;
  }
  const padded = (fracPart + "0".repeat(scale + 1)).slice(0, scale + 1);
  const baseFrac = padded.slice(0, scale);
  const roundDigit = Number(padded.slice(scale, scale + 1));
  let mag = BigInt(intPart) * pow10(scale) + (baseFrac ? BigInt(baseFrac) : 0n);
  if (roundDigit >= 5) {
    mag += 1n;
  }
  return negative ? -mag : mag;
}

function fromScaled(value: bigint, scale: number): string {
  const negative = value < 0n;
  const absVal = negative ? -value : value;
  const factor = pow10(scale);
  const intPart = absVal / factor;
  const fracPart = (absVal % factor).toString().padStart(scale, "0");
  return (negative ? "-" : "") + intPart.toString() + "." + fracPart;
}

const rec = ctx.record as Record<string, unknown>;
const sessionId = String(rec.id ?? "");
if (!sessionId) {
  abort("VALIDATION_ERROR", "POS session ID is required");
}

if (String(rec.status ?? "") === "closed") {
  abort("ALREADY_CLOSED", "POS session is already closed");
}

const input = ((ctx as unknown as { payload?: Record<string, unknown>; input?: Record<string, unknown> }).payload ??
  (ctx as unknown as { input?: Record<string, unknown> }).input ??
  {}) as Record<string, unknown>;

const paidOrdersRes = db.query("pos", "pos_order", {
  filter: {
    and: [
      { field: "session_id", op: "eq", value: sessionId },
      { field: "status", op: "eq", value: "paid" },
    ],
  },
  limit: 200,
});
const paidOrders = paidOrdersRes.data as Array<Record<string, unknown>>;

const paymentsRes = db.query("pos", "pos_payment", {
  filter: { field: "session_id", op: "eq", value: sessionId },
  limit: 200,
});
const payments = paymentsRes.data as Array<Record<string, unknown>>;

let totalSalesCents = 0n;
let totalTaxCents = 0n;
let totalChangeDueCents = 0n;
const orderIdsWithPayments: Record<string, boolean> = {};

let cashSalesCents = 0n;
let cardSalesCents = 0n;

for (let i = 0; i < payments.length; i += 1) {
  const p = payments[i];
  const oid = p.order_id ? String(p.order_id) : "";
  if (oid) {
    orderIdsWithPayments[oid] = true;
  }
  const amtCents = toScaled(p.amount ?? "0.00", 2);
  const pType = String(p.payment_type ?? "cash");
  if (pType === "cash") {
    cashSalesCents += amtCents;
  } else {
    cardSalesCents += amtCents;
  }
}

for (let i = 0; i < paidOrders.length; i += 1) {
  const o = paidOrders[i];
  const oid = String(o.id ?? "");
  const oTotalCents = toScaled(o.total ?? "0.00", 2);
  const oTaxCents = toScaled(o.tax_amount ?? "0.00", 2);
  const oChangeCents = toScaled(o.change_due ?? "0.00", 2);
  totalSalesCents += oTotalCents;
  totalTaxCents += oTaxCents;
  if (orderIdsWithPayments[oid]) {
    totalChangeDueCents += oChangeCents;
  } else {
    const method = String(o.payment_method ?? "cash");
    if (method === "card") {
      cardSalesCents += oTotalCents;
    } else {
      cashSalesCents += oTotalCents;
    }
  }
}

if (totalChangeDueCents > 0n) {
  cashSalesCents = cashSalesCents - totalChangeDueCents;
  if (cashSalesCents < 0n) {
    cashSalesCents = 0n;
  }
}

const openingCashCents = toScaled(rec.opening_cash ?? "0.00", 2);
const cashInCents = toScaled(rec.cash_in_total ?? "0.00", 2);
const cashOutCents = toScaled(rec.cash_out_total ?? "0.00", 2);
const expectedCashCents = openingCashCents + cashInCents - cashOutCents + cashSalesCents;

const closingCashRaw =
  input.closingCash ?? input.closing_cash ?? rec.closing_cash ?? fromScaled(expectedCashCents, 2);
const closingCashCents = toScaled(closingCashRaw, 2);
const cashDifferenceCents = closingCashCents - expectedCashCents;

let journalId = input.journalId
  ? String(input.journalId)
  : input.journal_id
    ? String(input.journal_id)
    : "";
let salesAccountId = input.salesAccountId
  ? String(input.salesAccountId)
  : input.sales_account_id
    ? String(input.sales_account_id)
    : "";
let taxAccountId = input.taxAccountId
  ? String(input.taxAccountId)
  : input.tax_account_id
    ? String(input.tax_account_id)
    : "";
let cashAccountId = input.cashAccountId
  ? String(input.cashAccountId)
  : input.cash_account_id
    ? String(input.cash_account_id)
    : "";
let cardAccountId = input.cardAccountId
  ? String(input.cardAccountId)
  : input.card_account_id
    ? String(input.card_account_id)
    : "";

const configId = rec.config_id ? String(rec.config_id) : "";
if (configId) {
  const cfg = db.get("pos", "pos_config", configId) as Record<string, unknown> | null;
  if (cfg) {
    if (!journalId && cfg.journal_id) {
      journalId = String(cfg.journal_id);
    }
    if (!salesAccountId && cfg.sales_account_id) {
      salesAccountId = String(cfg.sales_account_id);
    }
    if (!taxAccountId && cfg.tax_account_id) {
      taxAccountId = String(cfg.tax_account_id);
    }
  }
}

if (!cashAccountId || !cardAccountId) {
  const methodsRes = db.query("pos", "pos_payment_method", {
    filter: { field: "is_active", op: "eq", value: true },
    limit: 50,
  });
  const methods = methodsRes.data as Array<Record<string, unknown>>;
  for (let i = 0; i < methods.length; i += 1) {
    const m = methods[i];
    const code = String(m.code ?? "");
    const acct = m.receivable_account_id ? String(m.receivable_account_id) : "";
    if (!acct) {
      continue;
    }
    if (code === "cash" && !cashAccountId) {
      cashAccountId = acct;
    } else if (code === "card" && !cardAccountId) {
      cardAccountId = acct;
    }
  }
}

let journalEntryId: string | null = null;
const cashDebitAccount = cashAccountId;
const cardDebitAccount = cardAccountId || cashAccountId;
const cashDebitCents = cashSalesCents > 0n && cashDebitAccount ? cashSalesCents : 0n;
const cardDebitCents = cardSalesCents > 0n && cardDebitAccount ? cardSalesCents : 0n;
const totalDebitCents = cashDebitCents + cardDebitCents;

if (journalId && salesAccountId && totalDebitCents > 0n) {
  const nowIso = new Date().toISOString();
  const entryDate = nowIso.slice(0, 10);
  const sessionName = String(rec.name ?? sessionId);
  const je = db.create("accounting", "journal_entry", {
    entry_date: entryDate,
    reference: "POS Session " + sessionName,
    status: "posted",
    total_debit: fromScaled(totalDebitCents, 2),
    total_credit: fromScaled(totalDebitCents, 2),
    notes: "Auto-posted POS closing entry for session " + sessionName,
    journal_id: journalId,
    entry_type: "entry",
  });
  journalEntryId = String(je.id ?? "");

  if (cashDebitCents > 0n) {
    db.create("accounting", "journal_line", {
      entry_id: journalEntryId,
      account_id: cashDebitAccount,
      description: "POS Cash Sales - " + sessionName,
      debit: fromScaled(cashDebitCents, 2),
      credit: "0.00",
    });
  }
  if (cardDebitCents > 0n) {
    db.create("accounting", "journal_line", {
      entry_id: journalEntryId,
      account_id: cardDebitAccount,
      description: "POS Card/Non-Cash Sales - " + sessionName,
      debit: fromScaled(cardDebitCents, 2),
      credit: "0.00",
    });
  }

  const taxCreditCents =
    taxAccountId && totalTaxCents > 0n && totalTaxCents <= totalDebitCents ? totalTaxCents : 0n;
  const salesCreditCents = totalDebitCents - taxCreditCents;

  if (salesCreditCents > 0n) {
    db.create("accounting", "journal_line", {
      entry_id: journalEntryId,
      account_id: salesAccountId,
      description: "POS Sales Revenue - " + sessionName,
      debit: "0.00",
      credit: fromScaled(salesCreditCents, 2),
    });
  }
  if (taxCreditCents > 0n) {
    db.create("accounting", "journal_line", {
      entry_id: journalEntryId,
      account_id: taxAccountId,
      description: "POS Output Tax - " + sessionName,
      debit: "0.00",
      credit: fromScaled(taxCreditCents, 2),
    });
  }
}

const closedAt = new Date().toISOString();
const sessionPatch: Record<string, unknown> = {
  closing_cash: fromScaled(closingCashCents, 2),
  expected_cash: fromScaled(expectedCashCents, 2),
  status: "closed",
  closed_at: closedAt,
};
if (journalEntryId) {
  sessionPatch.journal_entry_id = journalEntryId;
}
db.update("pos", "pos_session", sessionId, sessionPatch);

return {
  sessionId,
  status: "closed",
  totalSales: fromScaled(totalSalesCents, 2),
  totalTax: fromScaled(totalTaxCents, 2),
  cashSales: fromScaled(cashSalesCents, 2),
  cardSales: fromScaled(cardSalesCents, 2),
  expectedCash: fromScaled(expectedCashCents, 2),
  closingCash: fromScaled(closingCashCents, 2),
  cashDifference: fromScaled(cashDifferenceCents, 2),
  journalEntryId,
};
`,
    enabled: true,
  }),
];
