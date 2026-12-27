import { script } from "@silvermoon/sdk";

const BIGINT_HELPERS = `function parseScaled(value: string | number | undefined | null): { scaled: bigint; scale: number } {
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
  if (den <= 0n) throw new Error("Division by zero");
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
}`;

export const scripts = [
  script({
    name: "mrp_costing_lib",
    label: "MRP Costing & OEE Library",
    trigger: "library",
    modelApiName: null,
    watchFields: null,
    sourceTs: `export interface ScaleBomQtyInput {
  lineQty: string | number;
  bomQty: string | number;
  producingQty: string | number;
}

export interface OperationCostInput {
  durationMinutes: string | number;
  costsHour: string | number;
  capacity?: string | number | null;
  timeEfficiencyPct?: string | number | null;
}

export interface ProductionUnitCostInput {
  totalComponentCost: string | number;
  totalOperationCost: string | number;
  qtyProduced: string | number;
  byproductCostSharePct?: string | number | null;
}

export interface OeeInput {
  expectedMinutes: string | number;
  realMinutes: string | number;
  passedQty?: string | number | null;
  totalQty?: string | number | null;
}

${BIGINT_HELPERS}

export function scaleBomQty(input: ScaleBomQtyInput): string {
  const line4 = toFixedScaled(input.lineQty, 4);
  const bom4 = toFixedScaled(input.bomQty, 4);
  const prod4 = toFixedScaled(input.producingQty, 4);
  if (bom4 <= 0n) return "0.0000";
  const scaled4 = divRoundHalfUp(line4 * prod4, bom4);
  return formatFixed(scaled4, 4);
}

export function computeOperationCost(input: OperationCostInput): string {
  const minutes2 = toFixedScaled(input.durationMinutes, 2);
  const rate2 = toFixedScaled(input.costsHour, 2);
  const cap2 = toFixedScaled(input.capacity ?? "1.00", 2);
  const eff2 = toFixedScaled(input.timeEfficiencyPct ?? "100.00", 2);
  if (minutes2 <= 0n || rate2 <= 0n) return "0.00";
  // base cost (scale 2) = (minutes2 * rate2) / (60 * 100)
  // adjusted for capacity (cap2 / 100) and efficiency (eff2 / 10000)
  const effectiveCap = cap2 > 0n ? cap2 : 100n;
  const effectiveEff = eff2 > 0n ? eff2 : 10000n;
  const num = minutes2 * rate2 * 10000n;
  const den = 60n * effectiveCap * effectiveEff;
  return formatFixed(divRoundHalfUp(num, den), 2);
}

export function computeProductionUnitCost(input: ProductionUnitCostInput): string {
  const comp2 = toFixedScaled(input.totalComponentCost, 2);
  const op2 = toFixedScaled(input.totalOperationCost, 2);
  const qty4 = toFixedScaled(input.qtyProduced, 4);
  const share2 = toFixedScaled(input.byproductCostSharePct ?? "0.00", 2);
  if (qty4 <= 0n) return "0.0000";
  const clampedShare2 = share2 < 0n ? 0n : share2 > 10000n ? 10000n : share2;
  const mainShare4 = 10000n - clampedShare2;
  const total2 = comp2 + op2;
  // total2 * (mainShare4 / 10000) / (qty4 / 10000) -> scale 4 = (total2 * mainShare4 * 100) / qty4
  const unit4 = divRoundHalfUp(total2 * mainShare4 * 100n, qty4);
  return formatFixed(unit4, 4);
}

export function computeOeePct(input: OeeInput): string {
  const exp2 = toFixedScaled(input.expectedMinutes, 2);
  const real2 = toFixedScaled(input.realMinutes, 2);
  const passed4 = toFixedScaled(input.passedQty ?? "1.0000", 4);
  const total4 = toFixedScaled(input.totalQty ?? "1.0000", 4);
  if (real2 <= 0n || total4 <= 0n) return "0.00";
  const perf4 = exp2 > 0n ? divRoundHalfUp(exp2 * 10000n, real2) : 10000n;
  const qual4 = divRoundHalfUp(passed4 * 10000n, total4);
  // oee at scale 2 = (perf4 * qual4) / 10000
  const oee2 = divRoundHalfUp(perf4 * qual4, 10000n);
  const clamped2 = oee2 < 0n ? 0n : oee2 > 10000n ? 10000n : oee2;
  return formatFixed(clamped2, 2);
}
`,
    enabled: true,
  }),
  script({
    name: "mo_before_create",
    label: "Manufacturing Order Before Create",
    trigger: "before_create",
    modelApiName: "mrp_production",
    watchFields: null,
    sourceTs: `const rec = ctx.record;
const patch: Record<string, unknown> = {};
if (!rec.name || String(rec.name).trim() === "") {
  patch.name = seq.next("mrp_production_seq");
}
const comp = new Decimal(String(rec.total_component_cost ?? "0.00"));
const op = new Decimal(String(rec.total_operation_cost ?? "0.00"));
const produced = new Decimal(String(rec.qty_produced ?? "0.0000"));
const producing = new Decimal(String(rec.qty_producing ?? "0.0000"));
const denom = produced.gt("0") ? produced : producing;
patch.unit_cost = denom.gt("0")
  ? comp.add(op).div(denom, 6, "HALF_UP").round(4, "HALF_UP").toFixed(4)
  : "0.0000";
return patch;
`,
    enabled: true,
  }),
  script({
    name: "mo_before_update",
    label: "Manufacturing Order Before Update",
    trigger: "before_update",
    modelApiName: "mrp_production",
    watchFields: null,
    sourceTs: `const rec = ctx.record;
const prev = ctx.previous ?? {};
const comp = new Decimal(String(rec.total_component_cost ?? prev.total_component_cost ?? "0.00"));
const op = new Decimal(String(rec.total_operation_cost ?? prev.total_operation_cost ?? "0.00"));
const produced = new Decimal(String(rec.qty_produced ?? prev.qty_produced ?? "0.0000"));
const producing = new Decimal(String(rec.qty_producing ?? prev.qty_producing ?? "0.0000"));
const denom = produced.gt("0") ? produced : producing;
return {
  unit_cost: denom.gt("0")
    ? comp.add(op).div(denom, 6, "HALF_UP").round(4, "HALF_UP").toFixed(4)
    : "0.0000",
};
`,
    enabled: true,
  }),
  script({
    name: "confirm_production",
    label: "Confirm Manufacturing Order",
    trigger: "action",
    modelApiName: "mrp_production",
    watchFields: null,
    sourceTs: `${BIGINT_HELPERS}

const mo = ctx.record;
const moId = String(mo.id ?? "");
const currentStatus = String(mo.status ?? "draft");
if (currentStatus !== "draft") {
  abort("ALREADY_CONFIRMED", "Manufacturing order is already in status: " + currentStatus);
}

const moName = String(mo.name ?? moId);
const productId = String(mo.product_id ?? "");
const qtyProducing4 = toFixedScaled(String(mo.qty_producing ?? "1.0000"), 4);
if (qtyProducing4 <= 0n) {
  abort("VALIDATION_ERROR", "Quantity to produce must be greater than zero.");
}

const bomId = mo.bom_id ? String(mo.bom_id) : "";
let bomBaseQty4 = 10000n;
let bomLines: Array<Record<string, unknown>> = [];
let routingOps: Array<Record<string, unknown>> = [];

if (bomId) {
  const bomRec = db.get("manufacturing", "mrp_bom", bomId) as Record<string, unknown> | null;
  if (bomRec) {
    const parsedBomQty = toFixedScaled(String(bomRec.product_qty ?? "1.0000"), 4);
    if (parsedBomQty > 0n) bomBaseQty4 = parsedBomQty;
  }
  const linesRes = db.query("manufacturing", "mrp_bom_line", {
    filter: { field: "bom_id", op: "eq", value: bomId },
    limit: 200,
  });
  bomLines = linesRes.data as Array<Record<string, unknown>>;
  const opsRes = db.query("manufacturing", "mrp_routing_operation", {
    filter: { field: "bom_id", op: "eq", value: bomId },
    limit: 100,
  });
  routingOps = (opsRes.data as Array<Record<string, unknown>>).slice().sort((a, b) => {
    return Number(a.sequence ?? 10) - Number(b.sequence ?? 10);
  });
}

let srcLocationId = mo.src_location_id ? String(mo.src_location_id) : "";
let dstLocationId = mo.dst_location_id ? String(mo.dst_location_id) : "";
let productionLocationId = mo.production_location_id ? String(mo.production_location_id) : "";
const warehouseId = mo.warehouse_id ? String(mo.warehouse_id) : "";

if (!srcLocationId || !dstLocationId) {
  const internalLocRes = db.query("inventory", "stock_location", {
    filter: { field: "usage", op: "eq", value: "internal" },
    limit: 1,
  });
  const fallbackInternal = internalLocRes.data[0] ? String(internalLocRes.data[0].id) : "";
  if (!srcLocationId) srcLocationId = fallbackInternal;
  if (!dstLocationId) dstLocationId = fallbackInternal;
}
if (!productionLocationId) {
  const prodLocRes = db.query("inventory", "stock_location", {
    filter: { field: "usage", op: "eq", value: "production" },
    limit: 1,
  });
  productionLocationId = prodLocRes.data[0] ? String(prodLocRes.data[0].id) : srcLocationId;
}

const moveDate = mo.date_planned_start
  ? String(mo.date_planned_start).slice(0, 10)
  : new Date().toISOString().slice(0, 10);

let allAvailable = bomLines.length > 0;
let anyAvailable = false;

for (const line of bomLines) {
  const compProductId = String(line.product_id ?? "");
  const lineQty4 = toFixedScaled(String(line.product_qty ?? "0"), 4);
  const requiredQty4 = divRoundHalfUp(lineQty4 * qtyProducing4, bomBaseQty4);
  if (!compProductId || requiredQty4 <= 0n) continue;

  const quantRes = db.query("inventory", "stock_quant", {
    filter: {
      and: [
        { field: "product_id", op: "eq", value: compProductId },
        ...(srcLocationId ? [{ field: "location_id", op: "eq", value: srcLocationId }] : []),
      ],
    },
    limit: 50,
  });
  let avail4 = 0n;
  for (const q of quantRes.data) {
    const qty4 = toFixedScaled(String(q.quantity ?? "0"), 4);
    const res4 = toFixedScaled(String(q.reserved_quantity ?? "0"), 4);
    avail4 += qty4 - res4;
  }
  if (avail4 >= requiredQty4) {
    anyAvailable = true;
  } else if (avail4 > 0n) {
    anyAvailable = true;
    allAvailable = false;
  } else {
    allAvailable = false;
  }

  const movePayload: Record<string, unknown> = {
    move_type: "internal",
    catalog_product_id: compProductId,
    variant_id: line.variant_id ? String(line.variant_id) : null,
    uom_id: line.uom_id ? String(line.uom_id) : null,
    warehouse_id: warehouseId || null,
    src_location_id: srcLocationId || null,
    dst_location_id: productionLocationId || null,
    quantity: Math.max(1, Number(divRoundHalfUp(requiredQty4, 10000n))),
    qty_demand: formatFixed(requiredQty4, 4),
    qty_done: "0.0000",
    move_date: moveDate,
    status: "ready",
    reference: moName,
    notes: "Component consumption for " + moName,
  };
  db.create("inventory", "stock_move", movePayload);
}

let componentAvailability = "available";
if (bomLines.length > 0) {
  if (allAvailable) componentAvailability = "available";
  else if (anyAvailable) componentAvailability = "partial";
  else componentAvailability = "unavailable";
}

// Finished product output stock move
if (productId) {
  db.create("inventory", "stock_move", {
    move_type: "internal",
    catalog_product_id: productId,
    variant_id: mo.variant_id ? String(mo.variant_id) : null,
    uom_id: mo.uom_id ? String(mo.uom_id) : null,
    warehouse_id: warehouseId || null,
    src_location_id: productionLocationId || null,
    dst_location_id: dstLocationId || null,
    quantity: Math.max(1, Number(divRoundHalfUp(qtyProducing4, 10000n))),
    qty_demand: formatFixed(qtyProducing4, 4),
    qty_done: "0.0000",
    move_date: moveDate,
    status: "ready",
    reference: moName,
    notes: "Finished output for " + moName,
  });
}

// Create work orders from routing operations
const createdWorkorderIds: string[] = [];
for (let i = 0; i < routingOps.length; i += 1) {
  const op = routingOps[i];
  if (!op) continue;
  const cycle2 = toFixedScaled(String(op.time_cycle_manual ?? "15.00"), 2);
  const expectedMin2 = divRoundHalfUp(cycle2 * qtyProducing4, bomBaseQty4);
  const wo = db.create("manufacturing", "mrp_workorder", {
    name: String(op.name ?? "Operation " + String(i + 1)),
    production_id: moId,
    workcenter_id: String(op.workcenter_id ?? ""),
    operation_id: String(op.id ?? ""),
    sequence: Number(op.sequence ?? (i + 1) * 10),
    duration_expected: formatFixed(expectedMin2, 2),
    duration_real: "0.00",
    status: i === 0 ? "ready" : "pending",
    quality_state: "none",
    work_instructions: op.work_instructions ? String(op.work_instructions) : "",
  });
  createdWorkorderIds.push(String(wo.id));
}

db.update("manufacturing", "mrp_production", moId, {
  status: "confirmed",
  component_availability: componentAvailability,
  src_location_id: srcLocationId || null,
  dst_location_id: dstLocationId || null,
  production_location_id: productionLocationId || null,
});

ui.toast("Manufacturing order confirmed (" + componentAvailability + ").", "success");
ui.refresh();
return {
  status: "confirmed",
  component_availability: componentAvailability,
  workorders_created: createdWorkorderIds.length,
};
`,
    enabled: true,
  }),
  script({
    name: "start_workorder",
    label: "Start Work Order",
    trigger: "action",
    modelApiName: "mrp_workorder",
    watchFields: null,
    sourceTs: `const wo = ctx.record;
const woId = String(wo.id ?? "");
const currentStatus = String(wo.status ?? "pending");
if (currentStatus === "done" || currentStatus === "cancelled") {
  abort("INVALID_STATE", "Cannot start a work order in status: " + currentStatus);
}

const inputObj =
  (ctx as unknown as { payload?: Record<string, unknown>; input?: Record<string, unknown> })
    .payload ??
  (ctx as unknown as { input?: Record<string, unknown> }).input ??
  {};
const operatorName = String(inputObj.operatorName ?? inputObj.operator_name ?? "").trim();

const nowIso = new Date().toISOString();
const updatePatch: Record<string, unknown> = {
  status: "progress",
  date_start: wo.date_start ? String(wo.date_start) : nowIso,
};
if (operatorName.length > 0) {
  updatePatch.operator_name = operatorName;
}
db.update("manufacturing", "mrp_workorder", woId, updatePatch);

const productionId = wo.production_id ? String(wo.production_id) : "";
if (productionId) {
  const mo = db.get("manufacturing", "mrp_production", productionId);
  if (mo && String(mo.status ?? "") === "confirmed") {
    db.update("manufacturing", "mrp_production", productionId, {
      status: "in_progress",
    });
  }
}

ui.toast("Work order started.", "info");
ui.refresh();
return { status: "progress", date_start: nowIso };
`,
    enabled: true,
  }),
  script({
    name: "complete_workorder",
    label: "Complete Work Order",
    trigger: "action",
    modelApiName: "mrp_workorder",
    watchFields: null,
    sourceTs: `const wo = ctx.record;
const woId = String(wo.id ?? "");
const currentStatus = String(wo.status ?? "pending");
if (currentStatus === "done" || currentStatus === "cancelled") {
  abort("INVALID_STATE", "Work order is already in status: " + currentStatus);
}

const inputObj =
  (ctx as unknown as { payload?: Record<string, unknown>; input?: Record<string, unknown> })
    .payload ??
  (ctx as unknown as { input?: Record<string, unknown> }).input ??
  {};
const rawDuration = inputObj.durationReal ?? inputObj.duration_real;
const durationReal =
  rawDuration !== undefined && rawDuration !== null
    ? String(rawDuration)
    : String(wo.duration_expected ?? "0.00");
const rawQuality = String(inputObj.qualityState ?? inputObj.quality_state ?? "pass");
const qualityState =
  rawQuality === "pass" || rawQuality === "fail" || rawQuality === "none" ? rawQuality : "pass";
const operatorName = String(inputObj.operatorName ?? inputObj.operator_name ?? "").trim();

const nowIso = new Date().toISOString();
const updatePatch: Record<string, unknown> = {
  status: "done",
  date_finished: nowIso,
  duration_real: durationReal,
  quality_state: qualityState,
};
if (operatorName.length > 0) {
  updatePatch.operator_name = operatorName;
}
db.update("manufacturing", "mrp_workorder", woId, updatePatch);

const productionId = wo.production_id ? String(wo.production_id) : "";
let moStatus = "";
if (productionId) {
  const siblingsRes = db.query("manufacturing", "mrp_workorder", {
    filter: { field: "production_id", op: "eq", value: productionId },
    limit: 100,
  });
  const siblings = (siblingsRes.data as Array<Record<string, unknown>>).slice().sort((a, b) => {
    return Number(a.sequence ?? 10) - Number(b.sequence ?? 10);
  });

  let promoted = false;
  let allDone = true;
  for (const s of siblings) {
    const sId = String(s.id ?? "");
    const sStatus = sId === woId ? "done" : String(s.status ?? "pending");
    if (sStatus !== "done" && sStatus !== "cancelled") {
      allDone = false;
      if (!promoted && sStatus === "pending") {
        db.update("manufacturing", "mrp_workorder", sId, { status: "ready" });
        promoted = true;
      }
    }
  }

  if (allDone) {
    const mo = db.get("manufacturing", "mrp_production", productionId);
    if (mo && String(mo.status ?? "") !== "done" && String(mo.status ?? "") !== "cancelled") {
      db.update("manufacturing", "mrp_production", productionId, { status: "to_close" });
      moStatus = "to_close";
    }
  }
}

ui.toast("Work order completed.", "success");
ui.refresh();
return { status: "done", quality_state: qualityState, duration_real: durationReal, mo_status: moStatus };
`,
    enabled: true,
  }),
  script({
    name: "complete_production",
    label: "Complete Manufacturing Order",
    trigger: "action",
    modelApiName: "mrp_production",
    watchFields: null,
    sourceTs: `${BIGINT_HELPERS}

const mo = ctx.record;
const moId = String(mo.id ?? "");
const currentStatus = String(mo.status ?? "draft");
if (currentStatus === "done" || currentStatus === "cancelled") {
  abort("ALREADY_DONE", "Manufacturing order is already in status: " + currentStatus);
}

const moName = String(mo.name ?? moId);
const productId = String(mo.product_id ?? "");
const qtyProducing4 = toFixedScaled(String(mo.qty_producing ?? "1.0000"), 4);
if (qtyProducing4 <= 0n) {
  abort("VALIDATION_ERROR", "Quantity to produce must be greater than zero.");
}

const srcLocationId = mo.src_location_id ? String(mo.src_location_id) : "";
const dstLocationId = mo.dst_location_id ? String(mo.dst_location_id) : "";
const nowIso = new Date().toISOString();
const valDate = nowIso.slice(0, 10);

// 1. Mark related stock moves as done
const movesRes = db.query("inventory", "stock_move", {
  filter: { field: "reference", op: "eq", value: moName },
  limit: 200,
});
for (const mv of movesRes.data) {
  if (String(mv.status ?? "") !== "done" && String(mv.status ?? "") !== "cancelled") {
    db.update("inventory", "stock_move", String(mv.id), {
      status: "done",
      qty_done: String(mv.qty_demand ?? "0.0000"),
    });
  }
}

// 2. Decrement component stock quants and compute total component cost
const bomId = mo.bom_id ? String(mo.bom_id) : "";
let bomBaseQty4 = 10000n;
let bomLines: Array<Record<string, unknown>> = [];
let byproducts: Array<Record<string, unknown>> = [];

if (bomId) {
  const bomRec = db.get("manufacturing", "mrp_bom", bomId) as Record<string, unknown> | null;
  if (bomRec) {
    const parsedBomQty = toFixedScaled(String(bomRec.product_qty ?? "1.0000"), 4);
    if (parsedBomQty > 0n) bomBaseQty4 = parsedBomQty;
  }
  const linesRes = db.query("manufacturing", "mrp_bom_line", {
    filter: { field: "bom_id", op: "eq", value: bomId },
    limit: 200,
  });
  bomLines = linesRes.data as Array<Record<string, unknown>>;
  const bypRes = db.query("manufacturing", "mrp_bom_byproduct", {
    filter: { field: "bom_id", op: "eq", value: bomId },
    limit: 100,
  });
  byproducts = bypRes.data as Array<Record<string, unknown>>;
}

let totalComponentCost2 = 0n;
for (const line of bomLines) {
  const compProductId = String(line.product_id ?? "");
  const lineQty4 = toFixedScaled(String(line.product_qty ?? "0"), 4);
  const consumedQty4 = divRoundHalfUp(lineQty4 * qtyProducing4, bomBaseQty4);
  if (!compProductId || consumedQty4 <= 0n) continue;

  const quantRes = db.query("inventory", "stock_quant", {
    filter: {
      and: [
        { field: "product_id", op: "eq", value: compProductId },
        ...(srcLocationId ? [{ field: "location_id", op: "eq", value: srcLocationId }] : []),
      ],
    },
    limit: 1,
  });
  const quant = quantRes.data[0] as Record<string, unknown> | undefined;
  let compUnitCost4 = 0n;
  if (quant) {
    const curQty4 = toFixedScaled(String(quant.quantity ?? "0"), 4);
    const newQty4 = curQty4 - consumedQty4;
    compUnitCost4 = toFixedScaled(String(quant.unit_cost ?? "0"), 4);
    db.update("inventory", "stock_quant", String(quant.id), {
      quantity: formatFixed(newQty4, 4),
    });
  }
  totalComponentCost2 += divRoundHalfUp(consumedQty4 * compUnitCost4, 1000000n);
}

// 3. Compute total operation cost from work orders
const woRes = db.query("manufacturing", "mrp_workorder", {
  filter: { field: "production_id", op: "eq", value: moId },
  limit: 100,
});
let totalOperationCost2 = 0n;
for (const wo of woRes.data) {
  const wcId = wo.workcenter_id ? String(wo.workcenter_id) : "";
  const dur2 = toFixedScaled(
    String(
      toFixedScaled(String(wo.duration_real ?? "0"), 2) > 0n
        ? wo.duration_real
        : (wo.duration_expected ?? "0"),
    ),
    2,
  );
  if (!wcId || dur2 <= 0n) continue;
  const wc = db.get("manufacturing", "mrp_workcenter", wcId) as Record<string, unknown> | null;
  if (!wc) continue;
  const rate2 = toFixedScaled(String(wc.costs_hour ?? "0"), 2);
  const cap2 = toFixedScaled(String(wc.capacity ?? "1.00"), 2);
  const eff2 = toFixedScaled(String(wc.time_efficiency_pct ?? "100.00"), 2);
  const effCap = cap2 > 0n ? cap2 : 100n;
  const effPct = eff2 > 0n ? eff2 : 10000n;
  totalOperationCost2 += divRoundHalfUp(dur2 * rate2 * 10000n, 60n * effCap * effPct);
}

// 4. Compute byproduct cost share and finished unit cost
let byproductShare2 = 0n;
for (const bp of byproducts) {
  byproductShare2 += toFixedScaled(String(bp.cost_share_pct ?? "0"), 2);
}
if (byproductShare2 > 10000n) byproductShare2 = 10000n;
const mainShare4 = 10000n - byproductShare2;
const totalCost2 = totalComponentCost2 + totalOperationCost2;
const unitCost4 = divRoundHalfUp(totalCost2 * mainShare4 * 100n, qtyProducing4);
const finishedValue2 = divRoundHalfUp(totalCost2 * mainShare4, 10000n);

// 5. Increment finished product stock quant
if (productId && dstLocationId) {
  const finQuantRes = db.query("inventory", "stock_quant", {
    filter: {
      and: [
        { field: "product_id", op: "eq", value: productId },
        { field: "location_id", op: "eq", value: dstLocationId },
      ],
    },
    limit: 1,
  });
  const finQuant = finQuantRes.data[0] as Record<string, unknown> | undefined;
  if (finQuant) {
    const existingQty4 = toFixedScaled(String(finQuant.quantity ?? "0"), 4);
    const updatedQty4 = existingQty4 + qtyProducing4;
    db.update("inventory", "stock_quant", String(finQuant.id), {
      quantity: formatFixed(updatedQty4, 4),
      unit_cost: formatFixed(unitCost4, 4),
    });
  } else {
    db.create("inventory", "stock_quant", {
      product_id: productId,
      variant_id: mo.variant_id ? String(mo.variant_id) : null,
      location_id: dstLocationId,
      quantity: formatFixed(qtyProducing4, 4),
      reserved_quantity: "0.0000",
      unit_cost: formatFixed(unitCost4, 4),
    });
  }
}

// 6. Increment byproduct stock quants
for (const bp of byproducts) {
  const bpProductId = String(bp.product_id ?? "");
  const bpQty4 = divRoundHalfUp(
    toFixedScaled(String(bp.product_qty ?? "0"), 4) * qtyProducing4,
    bomBaseQty4,
  );
  if (!bpProductId || bpQty4 <= 0n || !dstLocationId) continue;
  const bpQuantRes = db.query("inventory", "stock_quant", {
    filter: {
      and: [
        { field: "product_id", op: "eq", value: bpProductId },
        { field: "location_id", op: "eq", value: dstLocationId },
      ],
    },
    limit: 1,
  });
  const bpQuant = bpQuantRes.data[0] as Record<string, unknown> | undefined;
  if (bpQuant) {
    const cur4 = toFixedScaled(String(bpQuant.quantity ?? "0"), 4);
    db.update("inventory", "stock_quant", String(bpQuant.id), {
      quantity: formatFixed(cur4 + bpQty4, 4),
    });
  } else {
    db.create("inventory", "stock_quant", {
      product_id: bpProductId,
      location_id: dstLocationId,
      quantity: formatFixed(bpQty4, 4),
      reserved_quantity: "0.0000",
      unit_cost: "0.0000",
    });
  }
}

// 7. Create stock valuation layer for finished goods
if (productId) {
  db.create("inventory", "stock_valuation_layer", {
    product_id: productId,
    variant_id: mo.variant_id ? String(mo.variant_id) : null,
    valuation_method: "avco",
    quantity: formatFixed(qtyProducing4, 4),
    remaining_qty: formatFixed(qtyProducing4, 4),
    unit_cost: formatFixed(unitCost4, 4),
    value: formatFixed(finishedValue2, 2),
    remaining_value: formatFixed(finishedValue2, 2),
    valuation_date: valDate,
    description: "Manufacturing output " + moName,
  });
}

// 8. Finalize manufacturing order
db.update("manufacturing", "mrp_production", moId, {
  qty_produced: formatFixed(qtyProducing4, 4),
  date_finished: nowIso,
  total_component_cost: formatFixed(totalComponentCost2, 2),
  total_operation_cost: formatFixed(totalOperationCost2, 2),
  unit_cost: formatFixed(unitCost4, 4),
  status: "done",
});

ui.toast("Manufacturing order completed.", "success");
ui.refresh();
return {
  status: "done",
  total_component_cost: formatFixed(totalComponentCost2, 2),
  total_operation_cost: formatFixed(totalOperationCost2, 2),
  unit_cost: formatFixed(unitCost4, 4),
};
`,
    enabled: true,
  }),
];
