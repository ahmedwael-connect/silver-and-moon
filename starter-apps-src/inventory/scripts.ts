import { script } from "@silvermoon/sdk";

export const scripts = [
  script({
    name: "open_stock_adjustment_wizard",
    label: "Open Stock Adjustment Wizard",
    trigger: "action",
    modelApiName: "stock_level",
    watchFields: null,
    sourceTs: `ui.openWizard("stock_adjustment_wizard", {
  new_qty: Number(ctx.record.qty_on_hand ?? 0),
});
return {};
`,
    enabled: true,
  }),
  script({
    name: "post_stock_move",
    label: "Post Stock Move",
    trigger: "action",
    modelApiName: "stock_move",
    watchFields: null,
    sourceTs: `const rec = ctx.record;
const productId = String(rec.product_id ?? "");
const warehouseId = String(rec.warehouse_id ?? "");
const moveType = String(rec.move_type ?? "receipt");
const qty = Number(rec.quantity ?? 0);
if (!productId || !warehouseId || qty <= 0) {
  abort("VALIDATION_ERROR", "Valid product, warehouse, and positive quantity are required");
}
const existing = db.query("inventory", "stock_level", {
  filter: {
    and: [
      { field: "product_id", op: "eq", value: productId },
      { field: "warehouse_id", op: "eq", value: warehouseId },
    ],
  },
  limit: 1,
});
const level = existing.data[0];
let newQty = 0;
let reorderLevel = 5;
if (level) {
  const currentQty = Number(level.qty_on_hand ?? 0);
  reorderLevel = Number(level.reorder_level ?? 5);
  if (moveType === "receipt") {
    newQty = currentQty + qty;
  } else if (moveType === "delivery") {
    if (currentQty < qty) {
      abort("INSUFFICIENT_STOCK", "Insufficient stock on hand (available: " + String(currentQty) + ", requested: " + String(qty) + ")");
    }
    newQty = currentQty - qty;
  } else {
    newQty = qty;
  }
  db.update("inventory", "stock_level", String(level.id), { qty_on_hand: newQty });
} else {
  if (moveType === "delivery") {
    abort("INSUFFICIENT_STOCK", "Insufficient stock on hand (available: 0, requested: " + String(qty) + ")");
  }
  newQty = qty;
  db.create("inventory", "stock_level", {
    product_id: productId,
    warehouse_id: warehouseId,
    qty_on_hand: newQty,
    reorder_level: reorderLevel,
  });
}
if (newQty <= reorderLevel) {
  notify.send({
    role: "admin",
    title: "Low Stock Alert",
    body: "Stock level is " + String(newQty) + " (reorder level: " + String(reorderLevel) + ") after move " + String(rec.move_number ?? rec.id),
    variant: "warning",
  });
}
ui.toast("Stock move posted. New qty on hand: " + String(newQty), "success");
ui.refresh();
return { newQty };
`,
    enabled: true,
  }),
  script({
    name: "stock_move_before_create",
    label: "Stock Move Before Create",
    trigger: "before_create",
    modelApiName: "stock_move",
    watchFields: null,
    sourceTs: `const rec = ctx.record;
const patch: Record<string, unknown> = {};
if (!rec.move_number || String(rec.move_number).trim() === "") {
  patch.move_number = seq.next("stock_move_seq");
}
return patch;
`,
    enabled: true,
  }),
  script({
    name: "submit_stock_adjustment_wizard",
    label: "Submit Stock Adjustment Wizard",
    trigger: "action",
    modelApiName: null,
    watchFields: null,
    sourceTs: `const recordId = (ctx as unknown as { recordId?: string }).recordId;
if (!recordId) {
  abort("VALIDATION_ERROR", "Stock level ID is required");
}
const wiz = (ctx as unknown as { wizard?: Record<string, unknown> }).wizard ?? {};
const newQty = Number(wiz.new_qty ?? -1);
const reason = String(wiz.reason ?? "").trim();
if (!Number.isInteger(newQty) || newQty < 0) {
  abort("VALIDATION_ERROR", "New quantity must be a non-negative integer");
}
if (!reason) {
  abort("VALIDATION_ERROR", "Adjustment reason is required");
}
const level = db.get("inventory", "stock_level", String(recordId));
if (!level) {
  abort("NOT_FOUND", "Stock level not found");
}
const today = new Date().toISOString().slice(0, 10);
if (newQty > 0) {
  db.create("inventory", "stock_move", {
    move_type: "adjustment",
    product_id: level.product_id,
    warehouse_id: level.warehouse_id,
    quantity: newQty,
    move_date: today,
    reference: "ADJ",
    notes: reason,
  });
}
const updated = db.update("inventory", "stock_level", String(recordId), {
  qty_on_hand: newQty,
});
ui.toast("Adjusted stock to " + String(newQty), "success");
ui.refresh();
return { stockLevelId: updated.id, qtyOnHand: updated.qty_on_hand };
`,
    enabled: true,
  }),
  script({
    name: "log_move_summary_v4",
    label: "Log Move Summary (LunarScript v4)",
    trigger: "action",
    modelApiName: "stock_move",
    sourceTs: `const product = rel("product_id");
const warehouse = rel("warehouse_id");
const pName = product && typeof product.name === "string" ? product.name : "Product";
const wName = warehouse && typeof warehouse.name === "string" ? warehouse.name : "Warehouse";
chatter.note(\`Stock move \${String(record.move_number ?? "")} — \${pName} @ \${wName}\`);
ui.toast("Move summary logged", "info").refresh();`,
    enabled: true,
  }),
  script({
    name: "inventory_valuation_lib",
    label: "Inventory Valuation Library",
    trigger: "library",
    modelApiName: null,
    watchFields: null,
    sourceTs: `export interface FifoLayerSpec {
  id: string;
  remaining_qty: string | number;
  unit_cost: string | number;
}

export interface FifoConsumptionItem {
  layerId: string;
  consumedQty: string;
  newRemainingQty: string;
  unitCost: string;
  value: string;
  newRemainingValue: string;
}

export interface FifoConsumptionResult {
  consumed: FifoConsumptionItem[];
  totalConsumedQty: string;
  totalValue: string;
  weightedUnitCost: string;
  shortfallQty: string;
}

const QTY_SCALE = 4;
const COST_SCALE = 4;
const VALUE_SCALE = 2;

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

function parseScaledTo(value: string | number | undefined | null, targetScale: number): bigint {
  const raw = String(value ?? "0").trim();
  if (!/^-?\\d+(\\.\\d+)?$/.test(raw)) {
    throw new Error("Invalid decimal value: " + raw);
  }
  const negative = raw.startsWith("-");
  const abs = negative ? raw.slice(1) : raw;
  const dotIdx = abs.indexOf(".");
  let scaled = 0n;
  let scale = 0;
  if (dotIdx === -1) {
    scaled = BigInt(abs);
    scale = 0;
  } else {
    const intPart = abs.slice(0, dotIdx);
    const fracPart = abs.slice(dotIdx + 1);
    scaled = BigInt((intPart || "0") + fracPart);
    scale = fracPart.length;
  }
  if (negative) {
    scaled = -scaled;
  }
  if (scale === targetScale) {
    return scaled;
  }
  if (scale < targetScale) {
    return scaled * pow10(targetScale - scale);
  }
  return divRoundHalfUp(scaled, pow10(scale - targetScale));
}

function formatScaled(scaled: bigint, scale: number): string {
  const negative = scaled < 0n;
  const abs = negative ? -scaled : scaled;
  const factor = pow10(scale);
  const intPart = abs / factor;
  const fracPart = (abs % factor).toString().padStart(scale, "0");
  return (negative ? "-" : "") + intPart.toString() + "." + fracPart;
}

export function computeLayerValue(
  quantity: string | number,
  unitCost: string | number,
): string {
  const q = parseScaledTo(quantity, QTY_SCALE);
  const c = parseScaledTo(unitCost, COST_SCALE);
  const prod = q * c;
  const den = pow10(QTY_SCALE + COST_SCALE - VALUE_SCALE);
  return formatScaled(divRoundHalfUp(prod, den), VALUE_SCALE);
}

export function computeAvcoUnitCost(
  currentQty: string | number,
  currentUnitCost: string | number,
  incomingQty: string | number,
  incomingUnitCost: string | number,
): string {
  const curQ = parseScaledTo(currentQty, QTY_SCALE);
  const curC = parseScaledTo(currentUnitCost, COST_SCALE);
  const inQ = parseScaledTo(incomingQty, QTY_SCALE);
  const inC = parseScaledTo(incomingUnitCost, COST_SCALE);
  const safeCurQ = curQ > 0n ? curQ : 0n;
  const totalQty = safeCurQ + inQ;
  if (totalQty <= 0n) {
    return formatScaled(inC, COST_SCALE);
  }
  const totalValScaled = safeCurQ * curC + inQ * inC;
  return formatScaled(divRoundHalfUp(totalValScaled, totalQty), COST_SCALE);
}

export function computeFifoConsumption(
  layers: readonly FifoLayerSpec[],
  requestedQty: string | number,
  fallbackUnitCost: string | number = "0",
): FifoConsumptionResult {
  let remainingToConsume = parseScaledTo(requestedQty, QTY_SCALE);
  const consumed: FifoConsumptionItem[] = [];
  let totalConsumedScaled = 0n;
  let totalValueAt8 = 0n;
  const valDen = pow10(QTY_SCALE + COST_SCALE - VALUE_SCALE);

  for (let i = 0; i < layers.length; i += 1) {
    if (remainingToConsume <= 0n) {
      break;
    }
    const layer = layers[i];
    const layerQty = parseScaledTo(layer.remaining_qty, QTY_SCALE);
    if (layerQty <= 0n) {
      continue;
    }
    const layerCost = parseScaledTo(layer.unit_cost, COST_SCALE);
    const take = layerQty <= remainingToConsume ? layerQty : remainingToConsume;
    const newRem = layerQty - take;
    const takeValAt8 = take * layerCost;
    const takeVal = divRoundHalfUp(takeValAt8, valDen);
    const remVal = divRoundHalfUp(newRem * layerCost, valDen);
    consumed.push({
      layerId: layer.id,
      consumedQty: formatScaled(take, QTY_SCALE),
      newRemainingQty: formatScaled(newRem, QTY_SCALE),
      unitCost: formatScaled(layerCost, COST_SCALE),
      value: formatScaled(takeVal, VALUE_SCALE),
      newRemainingValue: formatScaled(remVal, VALUE_SCALE),
    });
    totalConsumedScaled += take;
    totalValueAt8 += takeValAt8;
    remainingToConsume -= take;
  }

  let totalValueScaled = divRoundHalfUp(totalValueAt8, valDen);
  if (remainingToConsume > 0n) {
    const fbCost = parseScaledTo(fallbackUnitCost, COST_SCALE);
    const fbValAt8 = remainingToConsume * fbCost;
    totalValueAt8 += fbValAt8;
    totalValueScaled = divRoundHalfUp(totalValueAt8, valDen);
  }
  const effectiveQty = parseScaledTo(requestedQty, QTY_SCALE);
  const weightedUnitCost =
    effectiveQty > 0n
      ? divRoundHalfUp(totalValueAt8, effectiveQty)
      : parseScaledTo(fallbackUnitCost, COST_SCALE);

  return {
    consumed,
    totalConsumedQty: formatScaled(totalConsumedScaled, QTY_SCALE),
    totalValue: formatScaled(totalValueScaled, VALUE_SCALE),
    weightedUnitCost: formatScaled(weightedUnitCost, COST_SCALE),
    shortfallQty: formatScaled(remainingToConsume > 0n ? remainingToConsume : 0n, QTY_SCALE),
  };
}
`,
    enabled: true,
  }),
  script({
    name: "initialize_warehouse",
    label: "Initialize Warehouse Structure",
    trigger: "action",
    modelApiName: "warehouse",
    watchFields: null,
    sourceTs: `const findOne = (model: string, field: string, value: string): Record<string, unknown> | null => {
  const res = db.query("inventory", model, {
    filter: { field, op: "eq", value },
    limit: 1,
  });
  return res.data[0] ?? null;
};

const ensureWarehouse = (): Record<string, unknown> => {
  const rec = ctx.record;
  if (rec && rec.id) {
    return rec;
  }
  const existing = findOne("warehouse", "code", "WH");
  if (existing) {
    return existing;
  }
  return db.create("inventory", "warehouse", {
    code: "WH",
    name: "Main Warehouse",
    city: "",
    is_active: true,
    reception_steps: "1_step",
    delivery_steps: "1_step",
    buy_to_resupply: true,
    manufacture_to_resupply: false,
  });
};

const ensureLocation = (
  completeName: string,
  name: string,
  code: string,
  usage: string,
  parentId: string | null,
  whId: string | null,
  scrapLocation: boolean,
  returnLocation: boolean,
): Record<string, unknown> => {
  const existing = findOne("stock_location", "complete_name", completeName);
  if (existing) {
    return existing;
  }
  return db.create("inventory", "stock_location", {
    name,
    complete_name: completeName,
    code,
    usage,
    parent_id: parentId,
    warehouse_id: whId,
    scrap_location: scrapLocation,
    return_location: returnLocation,
    is_active: true,
  });
};

const ensureOpType = (
  name: string,
  code: string,
  prefix: string,
  whId: string,
  srcId: string,
  dstId: string,
): Record<string, unknown> => {
  const res = db.query("inventory", "operation_type", {
    filter: {
      and: [
        { field: "warehouse_id", op: "eq", value: whId },
        { field: "sequence_prefix", op: "eq", value: prefix },
      ],
    },
    limit: 1,
  });
  if (res.data[0]) {
    return res.data[0];
  }
  return db.create("inventory", "operation_type", {
    name,
    code,
    sequence_prefix: prefix,
    warehouse_id: whId,
    default_src_location_id: srcId,
    default_dst_location_id: dstId,
    backorder_policy: "ask",
    is_active: true,
  });
};

const ensureRoute = (
  code: string,
  name: string,
  sequence: number,
  warehouseSelectable: boolean,
  productSelectable: boolean,
  saleSelectable: boolean,
): Record<string, unknown> => {
  const existing = findOne("stock_route", "code", code);
  if (existing) {
    return existing;
  }
  return db.create("inventory", "stock_route", {
    name,
    code,
    warehouse_selectable: warehouseSelectable,
    product_selectable: productSelectable,
    sale_selectable: saleSelectable,
    sequence,
    is_active: true,
  });
};

const ensureRule = (
  routeId: string,
  name: string,
  action: string,
  opTypeId: string,
  srcId: string,
  dstId: string,
  whId: string,
  procureMethod: string,
  sequence: number,
): Record<string, unknown> => {
  const res = db.query("inventory", "stock_rule", {
    filter: {
      and: [
        { field: "route_id", op: "eq", value: routeId },
        { field: "name", op: "eq", value: name },
      ],
    },
    limit: 1,
  });
  if (res.data[0]) {
    return res.data[0];
  }
  return db.create("inventory", "stock_rule", {
    name,
    route_id: routeId,
    action,
    operation_type_id: opTypeId,
    src_location_id: srcId,
    dst_location_id: dstId,
    warehouse_id: whId,
    procure_method: procureMethod,
    sequence,
    is_active: true,
  });
};

const wh = ensureWarehouse();
const whId = String(wh.id);
const whCode = String(wh.code || "WH");

const locVendors = ensureLocation("Vendors", "Vendors", "VEND", "vendor", null, null, false, false);
const locCustomers = ensureLocation("Customers", "Customers", "CUST", "customer", null, null, false, false);
const locInvLoss = ensureLocation("Inventory Loss", "Inventory Loss", "INV", "inventory", null, null, false, false);
const locProduction = ensureLocation("Production", "Production", "PROD", "production", null, null, false, false);
const locScrap = ensureLocation("Scrap", "Scrap", "SCRAP", "inventory", null, null, true, false);

const locView = ensureLocation(whCode + "/View", "View", whCode + "-VIEW", "view", null, whId, false, false);
const locStock = ensureLocation(whCode + "/Stock", "Stock", whCode + "-STK", "internal", String(locView.id), whId, false, true);
const locInput = ensureLocation(whCode + "/Input", "Input", whCode + "-IN", "internal", String(locView.id), whId, false, false);
const locQuality = ensureLocation(whCode + "/Quality", "Quality Control", whCode + "-QC", "internal", String(locView.id), whId, false, false);
const locPacking = ensureLocation(whCode + "/Packing", "Packing Zone", whCode + "-PACK", "internal", String(locView.id), whId, false, false);
const locOutput = ensureLocation(whCode + "/Output", "Output", whCode + "-OUT", "internal", String(locView.id), whId, false, false);

db.update("inventory", "warehouse", whId, {
  lot_stock_location_id: String(locStock.id),
  input_location_id: String(locInput.id),
  quality_location_id: String(locQuality.id),
  packing_location_id: String(locPacking.id),
  output_location_id: String(locOutput.id),
});

const opIn = ensureOpType("Receipts", "incoming", "IN", whId, String(locVendors.id), String(locStock.id));
const opOut = ensureOpType("Deliveries", "outgoing", "OUT", whId, String(locStock.id), String(locCustomers.id));
const opInt = ensureOpType("Internal Transfers", "internal", "INT", whId, String(locStock.id), String(locStock.id));
const opPick = ensureOpType("Pick", "internal", "PICK", whId, String(locStock.id), String(locPacking.id));
const opPack = ensureOpType("Pack", "internal", "PACK", whId, String(locPacking.id), String(locOutput.id));
const opQc = ensureOpType("Quality Control", "internal", "QC", whId, String(locInput.id), String(locQuality.id));
const opMfg = ensureOpType("Manufacturing", "mrp_operation", "MFG", whId, String(locProduction.id), String(locStock.id));
const opRet = ensureOpType("Returns", "returns", "RET", whId, String(locCustomers.id), String(locStock.id));

const rBuy = ensureRoute("BUY", "Buy", 5, true, true, false);
const rMfg = ensureRoute("MFG", "Manufacture", 6, true, true, false);
const rMto = ensureRoute("MTO", "Replenish on Order (MTO)", 10, false, true, true);
const rRecv1 = ensureRoute("RECV_1", "1-step Receive", 20, true, false, false);
const rRecv2 = ensureRoute("RECV_2", "2-step Receive", 21, true, false, false);
const rRecv3 = ensureRoute("RECV_3", "3-step Receive", 22, true, false, false);
const rDel1 = ensureRoute("DEL_1", "1-step Deliver", 30, true, false, false);
const rDel2 = ensureRoute("DEL_2", "2-step Deliver", 31, true, false, false);
const rDel3 = ensureRoute("DEL_3", "3-step Deliver", 32, true, false, false);

ensureRule(String(rBuy.id), "Vendors -> Stock (Buy)", "buy", String(opIn.id), String(locVendors.id), String(locStock.id), whId, "make_to_stock", 10);
ensureRule(String(rMfg.id), "Production -> Stock (Manufacture)", "manufacture", String(opMfg.id), String(locProduction.id), String(locStock.id), whId, "make_to_stock", 10);
ensureRule(String(rMto.id), "Stock -> Customers (MTO)", "pull", String(opOut.id), String(locStock.id), String(locCustomers.id), whId, "make_to_order", 10);

ensureRule(String(rRecv1.id), "Vendors -> Stock (1-step)", "pull", String(opIn.id), String(locVendors.id), String(locStock.id), whId, "make_to_stock", 10);
ensureRule(String(rRecv2.id), "Input -> Stock (2-step)", "push", String(opInt.id), String(locInput.id), String(locStock.id), whId, "make_to_stock", 20);
ensureRule(String(rRecv3.id), "Input -> Quality (3-step)", "push", String(opQc.id), String(locInput.id), String(locQuality.id), whId, "make_to_stock", 20);
ensureRule(String(rRecv3.id), "Quality -> Stock (3-step)", "push", String(opInt.id), String(locQuality.id), String(locStock.id), whId, "make_to_stock", 30);

ensureRule(String(rDel1.id), "Stock -> Customers (1-step)", "pull", String(opOut.id), String(locStock.id), String(locCustomers.id), whId, "make_to_stock", 10);
ensureRule(String(rDel2.id), "Stock -> Output (2-step)", "pull", String(opInt.id), String(locStock.id), String(locOutput.id), whId, "make_to_stock", 10);
ensureRule(String(rDel2.id), "Output -> Customers (2-step)", "pull", String(opOut.id), String(locOutput.id), String(locCustomers.id), whId, "make_to_stock", 20);
ensureRule(String(rDel3.id), "Stock -> Packing (3-step)", "pull", String(opPick.id), String(locStock.id), String(locPacking.id), whId, "make_to_stock", 10);
ensureRule(String(rDel3.id), "Packing -> Output (3-step)", "pull", String(opPack.id), String(locPacking.id), String(locOutput.id), whId, "make_to_stock", 20);
ensureRule(String(rDel3.id), "Output -> Customers (3-step)", "pull", String(opOut.id), String(locOutput.id), String(locCustomers.id), whId, "make_to_stock", 30);

ui.toast("Warehouse initialized with locations, operation types, and routes", "success");
ui.refresh();
return {
  warehouseId: whId,
  locations: {
    view: locView.id,
    stock: locStock.id,
    input: locInput.id,
    quality: locQuality.id,
    packing: locPacking.id,
    output: locOutput.id,
    vendors: locVendors.id,
    customers: locCustomers.id,
    inventoryLoss: locInvLoss.id,
    production: locProduction.id,
    scrap: locScrap.id,
  },
  operationTypes: {
    receipts: opIn.id,
    deliveries: opOut.id,
    internal: opInt.id,
    pick: opPick.id,
    pack: opPack.id,
    qc: opQc.id,
    manufacturing: opMfg.id,
    returns: opRet.id,
  },
};
`,
    enabled: true,
  }),
  script({
    name: "validate_picking",
    label: "Validate Transfer",
    trigger: "action",
    modelApiName: "stock_picking",
    watchFields: null,
    sourceTs: `const QTY_SCALE = 4;
const COST_SCALE = 4;
const VALUE_SCALE = 2;

const pow10 = (n: number): bigint => {
  let out = 1n;
  for (let i = 0; i < n; i += 1) {
    out *= 10n;
  }
  return out;
};

const divRoundHalfUp = (num: bigint, den: bigint): bigint => {
  const negative = num < 0n;
  const absNum = negative ? -num : num;
  const q = (absNum + den / 2n) / den;
  return negative ? -q : q;
};

const parseScaled = (val: unknown, targetScale: number): bigint => {
  const raw = String(val ?? "0").trim();
  if (!/^-?\\d+(\\.\\d+)?$/.test(raw)) {
    return 0n;
  }
  const negative = raw.startsWith("-");
  const abs = negative ? raw.slice(1) : raw;
  const dotIdx = abs.indexOf(".");
  let scaled = 0n;
  let scale = 0;
  if (dotIdx === -1) {
    scaled = BigInt(abs);
  } else {
    scaled = BigInt((abs.slice(0, dotIdx) || "0") + abs.slice(dotIdx + 1));
    scale = abs.length - dotIdx - 1;
  }
  if (negative) scaled = -scaled;
  if (scale === targetScale) return scaled;
  if (scale < targetScale) return scaled * pow10(targetScale - scale);
  return divRoundHalfUp(scaled, pow10(scale - targetScale));
};

const fmtScaled = (scaled: bigint, scale: number): string => {
  const negative = scaled < 0n;
  const abs = negative ? -scaled : scaled;
  const factor = pow10(scale);
  return (negative ? "-" : "") + (abs / factor).toString() + "." + (abs % factor).toString().padStart(scale, "0");
};

const findQuant = (
  productId: string,
  locationId: string,
  variantId: string | null,
  lotId: string | null,
): Record<string, unknown> | null => {
  const res = db.query("inventory", "stock_quant", {
    filter: {
      and: [
        { field: "product_id", op: "eq", value: productId },
        { field: "location_id", op: "eq", value: locationId },
      ],
    },
    limit: 50,
  });
  let exactMatch: Record<string, unknown> | null = null;
  for (let i = 0; i < res.data.length; i += 1) {
    const q = res.data[i];
    const qVar = q.variant_id ? String(q.variant_id) : null;
    const qLot = q.lot_id ? String(q.lot_id) : null;
    if (qVar === variantId && qLot === lotId) {
      exactMatch = q;
      break;
    }
  }
  if (exactMatch && (variantId !== null || lotId !== null || parseScaled(exactMatch.quantity, QTY_SCALE) > 0n)) {
    return exactMatch;
  }
  if (variantId === null && lotId === null && res.data.length > 0) {
    let best: Record<string, unknown> | null = null;
    let bestQty = 0n;
    for (let i = 0; i < res.data.length; i += 1) {
      const q = res.data[i];
      const qLot = q.lot_id ? String(q.lot_id) : null;
      if (qLot !== null) continue;
      const qtyScaled = parseScaled(q.quantity, QTY_SCALE);
      if (qtyScaled > 0n && qtyScaled > bestQty) {
        best = q;
        bestQty = qtyScaled;
      }
    }
    if (best) {
      return best;
    }
  }
  return exactMatch;
};

const valDen = pow10(QTY_SCALE + COST_SCALE - VALUE_SCALE);

const rec = ctx.record;
const pickingId = String(rec.id ?? "");
if (!pickingId) {
  abort("VALIDATION_ERROR", "Transfer ID is required");
}
const status = String(rec.status ?? "draft");
if (status === "done" || status === "cancelled") {
  abort("ALREADY_DONE", "Transfer is already " + status);
}

const input =
  (ctx as unknown as { payload?: Record<string, unknown>; input?: Record<string, unknown> })
    .payload ??
  (ctx as unknown as { input?: Record<string, unknown> }).input ??
  {};
const autoFillDone = input.autoFillDone !== false;
const postGl = input.postGl === true;
const journalId = input.journalId ? String(input.journalId) : null;
const debitAccountId = input.debitAccountId ? String(input.debitAccountId) : null;
const creditAccountId = input.creditAccountId ? String(input.creditAccountId) : null;
const rawDecision = input.backorderDecision ? String(input.backorderDecision).trim() : "";
const backorderDecision =
  rawDecision === "create_backorder" || rawDecision === "no_backorder" ? rawDecision : null;

const opType = rec.operation_type_id
  ? db.get("inventory", "operation_type", String(rec.operation_type_id))
  : null;
const backorderPolicy = opType ? String(opType.backorder_policy ?? "ask") : "ask";

const movesRes = db.query("inventory", "stock_move", {
  filter: { field: "picking_id", op: "eq", value: pickingId },
  limit: 200,
});
const moves = movesRes.data;
if (moves.length === 0) {
  abort("VALIDATION_ERROR", "Transfer has no stock moves to validate");
}

const movePlans: Array<{
  move: Record<string, unknown>;
  demandScaled: bigint;
  doneScaled: bigint;
}> = [];
const backorderMoves: Array<{ move: Record<string, unknown>; remainingScaled: bigint }> = [];

for (let i = 0; i < moves.length; i += 1) {
  const move = moves[i];
  const demandScaled = parseScaled(move.qty_demand ?? move.quantity ?? "0", QTY_SCALE);
  let doneScaled = parseScaled(move.qty_done ?? "0", QTY_SCALE);
  if (doneScaled <= 0n && autoFillDone) {
    doneScaled = demandScaled;
  }
  if (doneScaled <= 0n) {
    continue;
  }
  movePlans.push({ move, demandScaled, doneScaled });
  if (demandScaled > doneScaled) {
    backorderMoves.push({ move, remainingScaled: demandScaled - doneScaled });
  }
}

if (backorderMoves.length > 0 && backorderPolicy === "ask" && !backorderDecision) {
  ui.openWizard("validate_picking_backorder_wizard", {
    decision: "create_backorder",
  });
  return {
    pickingId,
    wizardRequired: true,
    wizard: "validate_picking_backorder_wizard",
    backorderId: null,
    valuationLayerIds: [],
    journalEntryIds: [],
  };
}

const shouldCreateBackorder =
  backorderMoves.length > 0 &&
  backorderPolicy !== "never" &&
  backorderDecision !== "no_backorder";

const today = new Date().toISOString().slice(0, 10);
const nowIso = new Date().toISOString();
const valuationLayerIds: string[] = [];
const journalEntryIds: string[] = [];
const validatedOutgoingMoves: Array<{ move: Record<string, unknown>; doneScaled: bigint }> = [];

for (let i = 0; i < movePlans.length; i += 1) {
  const plan = movePlans[i];
  const move = plan.move;
  const doneScaled = plan.doneScaled;
  const prodId = move.catalog_product_id ? String(move.catalog_product_id) : "";
  const variantId = move.variant_id ? String(move.variant_id) : null;
  const lotId = move.lot_id ? String(move.lot_id) : null;
  const srcLocId = String(move.src_location_id ?? rec.src_location_id ?? "");
  const dstLocId = String(move.dst_location_id ?? rec.dst_location_id ?? "");

  const srcLoc = srcLocId ? db.get("inventory", "stock_location", srcLocId) : null;
  const dstLoc = dstLocId ? db.get("inventory", "stock_location", dstLocId) : null;
  const srcIsInternal = srcLoc ? String(srcLoc.usage ?? "") === "internal" : false;
  const dstIsInternal = dstLoc ? String(dstLoc.usage ?? "") === "internal" : false;

  const prod = prodId ? db.get("products", "product", prodId) : null;
  const valuationMethod = prod && prod.valuation_method ? String(prod.valuation_method) : "avco";
  const prodCostScaled =
    prod && prod.standard_cost !== null && prod.standard_cost !== undefined
      ? parseScaled(prod.standard_cost, COST_SCALE)
      : 0n;
  const moveUnitCostScaled = parseScaled(
    move.unit_cost ?? (prod ? prod.standard_cost : "0") ?? "0",
    COST_SCALE,
  );

  let srcQ: Record<string, unknown> | null = null;
  let srcQCostScaled = 0n;
  if (prodId && srcIsInternal && srcLocId) {
    srcQ = findQuant(prodId, srcLocId, variantId, lotId);
    if (srcQ) {
      srcQCostScaled = parseScaled(srcQ.unit_cost, COST_SCALE);
      const curQ = parseScaled(srcQ.quantity, QTY_SCALE);
      db.update("inventory", "stock_quant", String(srcQ.id), {
        quantity: fmtScaled(curQ - doneScaled, QTY_SCALE),
      });
    } else {
      db.create("inventory", "stock_quant", {
        product_id: prodId,
        variant_id: variantId,
        location_id: srcLocId,
        lot_id: lotId,
        quantity: fmtScaled(-doneScaled, QTY_SCALE),
        reserved_quantity: "0.0000",
        unit_cost: fmtScaled(prodCostScaled > 0n ? prodCostScaled : moveUnitCostScaled, COST_SCALE),
      });
    }
  }

  let effectiveCostScaled = moveUnitCostScaled;
  if (srcIsInternal && !dstIsInternal) {
    if (srcQ && srcQCostScaled > 0n) {
      effectiveCostScaled = srcQCostScaled;
    } else if (prodCostScaled > 0n) {
      effectiveCostScaled = prodCostScaled;
    } else {
      effectiveCostScaled = moveUnitCostScaled;
    }
    validatedOutgoingMoves.push({ move, doneScaled });
  }

  let layerQtyScaled = 0n;
  let layerRemQtyScaled = 0n;
  let layerValScaled = 0n;

  if (prodId && dstIsInternal && dstLocId) {
    const dstQ = findQuant(prodId, dstLocId, variantId, lotId);
    if (dstQ) {
      const curQ = parseScaled(dstQ.quantity, QTY_SCALE);
      const curCost = parseScaled(dstQ.unit_cost, COST_SCALE);
      const newQ = curQ + doneScaled;
      if (valuationMethod === "avco" && !srcIsInternal) {
        const safeCurQ = curQ > 0n ? curQ : 0n;
        const totalQ = safeCurQ + doneScaled;
        effectiveCostScaled =
          totalQ > 0n
            ? divRoundHalfUp(safeCurQ * curCost + doneScaled * moveUnitCostScaled, totalQ)
            : moveUnitCostScaled;
      } else if (valuationMethod === "standard") {
        effectiveCostScaled = curCost > 0n ? curCost : moveUnitCostScaled;
      }
      db.update("inventory", "stock_quant", String(dstQ.id), {
        quantity: fmtScaled(newQ, QTY_SCALE),
        unit_cost: fmtScaled(effectiveCostScaled, COST_SCALE),
      });
    } else {
      db.create("inventory", "stock_quant", {
        product_id: prodId,
        variant_id: variantId,
        location_id: dstLocId,
        lot_id: lotId,
        quantity: fmtScaled(doneScaled, QTY_SCALE),
        reserved_quantity: "0.0000",
        unit_cost: fmtScaled(moveUnitCostScaled, COST_SCALE),
      });
    }
  }

  if (prodId && srcIsInternal !== dstIsInternal) {
    if (dstIsInternal) {
      layerQtyScaled = doneScaled;
      layerRemQtyScaled = doneScaled;
      layerValScaled = divRoundHalfUp(doneScaled * moveUnitCostScaled, valDen);
      effectiveCostScaled = moveUnitCostScaled;
    } else {
      layerQtyScaled = -doneScaled;
      layerRemQtyScaled = 0n;
      const outgoingFallbackCostScaled = effectiveCostScaled;
      if (valuationMethod === "fifo") {
        const svlRes = db.query("inventory", "stock_valuation_layer", {
          filter: { field: "product_id", op: "eq", value: prodId },
          limit: 200,
        });
        const candidates = svlRes.data
          .filter((l) => parseScaled(l.remaining_qty, QTY_SCALE) > 0n)
          .sort((a, b) =>
            String(a.valuation_date ?? "").localeCompare(String(b.valuation_date ?? "")),
          );
        let left = doneScaled;
        let totalAt8 = 0n;
        for (let k = 0; k < candidates.length && left > 0n; k += 1) {
          const cand = candidates[k];
          const cRem = parseScaled(cand.remaining_qty, QTY_SCALE);
          const cCost = parseScaled(cand.unit_cost, COST_SCALE);
          const take = cRem <= left ? cRem : left;
          const nextRem = cRem - take;
          totalAt8 += take * cCost;
          db.update("inventory", "stock_valuation_layer", String(cand.id), {
            remaining_qty: fmtScaled(nextRem, QTY_SCALE),
            remaining_value: fmtScaled(divRoundHalfUp(nextRem * cCost, valDen), VALUE_SCALE),
          });
          left -= take;
        }
        if (left > 0n) {
          totalAt8 += left * outgoingFallbackCostScaled;
        }
        layerValScaled = -divRoundHalfUp(totalAt8, valDen);
        effectiveCostScaled =
          doneScaled > 0n ? divRoundHalfUp(totalAt8, doneScaled) : outgoingFallbackCostScaled;
      } else {
        layerValScaled = -divRoundHalfUp(doneScaled * effectiveCostScaled, valDen);
      }
    }

    let jeId: string | null = null;
    const absValScaled = layerValScaled < 0n ? -layerValScaled : layerValScaled;
    if (postGl && journalId && debitAccountId && creditAccountId && absValScaled > 0n) {
      const amtStr = fmtScaled(absValScaled, VALUE_SCALE);
      const je = db.create("accounting", "journal_entry", {
        entry_date: today,
        reference: String(rec.name ?? pickingId),
        status: "posted",
        journal_id: journalId,
        total_debit: amtStr,
        total_credit: amtStr,
        notes: "Perpetual inventory valuation for " + String(rec.name ?? pickingId),
      });
      jeId = String(je.id);
      db.create("accounting", "journal_line", {
        entry_id: jeId,
        account_id: debitAccountId,
        description: "Inventory valuation debit",
        debit: amtStr,
        credit: "0.00",
      });
      db.create("accounting", "journal_line", {
        entry_id: jeId,
        account_id: creditAccountId,
        description: "Inventory valuation credit",
        debit: "0.00",
        credit: amtStr,
      });
      journalEntryIds.push(jeId);
    }

    const svl = db.create("inventory", "stock_valuation_layer", {
      product_id: prodId,
      variant_id: variantId,
      move_id: String(move.id),
      picking_id: pickingId,
      valuation_method: valuationMethod,
      quantity: fmtScaled(layerQtyScaled, QTY_SCALE),
      remaining_qty: fmtScaled(layerRemQtyScaled, QTY_SCALE),
      unit_cost: fmtScaled(effectiveCostScaled, COST_SCALE),
      value: fmtScaled(layerValScaled, VALUE_SCALE),
      remaining_value: fmtScaled(dstIsInternal ? layerValScaled : 0n, VALUE_SCALE),
      journal_entry_id: jeId,
      valuation_date: today,
      description: String(rec.name ?? pickingId) + " — " + (dstIsInternal ? "Receipt" : "Delivery"),
    });
    valuationLayerIds.push(String(svl.id));
  }

  db.update("inventory", "stock_move", String(move.id), {
    qty_done: fmtScaled(doneScaled, QTY_SCALE),
    status: "done",
  });
}

let backorderId: string | null = null;
if (shouldCreateBackorder) {
  const bo = db.create("inventory", "stock_picking", {
    operation_type_id: rec.operation_type_id,
    warehouse_id: rec.warehouse_id ?? null,
    partner_id: rec.partner_id ?? null,
    src_location_id: rec.src_location_id,
    dst_location_id: rec.dst_location_id,
    scheduled_date: rec.scheduled_date ?? today,
    origin:
      rec.origin && String(rec.origin).trim() !== ""
        ? String(rec.origin)
        : String(rec.name ?? pickingId),
    backorder_id: pickingId,
    status: "ready",
    priority: rec.priority ?? "normal",
    note: "Backorder of " + String(rec.name ?? pickingId),
  });
  backorderId = String(bo.id);
  for (let i = 0; i < backorderMoves.length; i += 1) {
    const item = backorderMoves[i];
    const m = item.move;
    const remStr = fmtScaled(item.remainingScaled, QTY_SCALE);
    db.create("inventory", "stock_move", {
      picking_id: backorderId,
      move_type: m.move_type ?? "internal",
      catalog_product_id: m.catalog_product_id ?? null,
      variant_id: m.variant_id ?? null,
      uom_id: m.uom_id ?? null,
      src_location_id: m.src_location_id ?? rec.src_location_id,
      dst_location_id: m.dst_location_id ?? rec.dst_location_id,
      lot_id: m.lot_id ?? null,
      quantity: Math.max(1, Math.round(Number(remStr))),
      qty_demand: remStr,
      qty_done: "0.0000",
      unit_cost: m.unit_cost ?? "0.0000",
      move_date: today,
      status: "ready",
      reference: String(rec.name ?? pickingId),
      notes: m.notes ?? null,
    });
  }
}

db.update("inventory", "stock_picking", pickingId, {
  status: "done",
  date_done: nowIso,
});

const originStr = rec.origin ? String(rec.origin).trim() : "";
if (validatedOutgoingMoves.length > 0 && originStr !== "") {
  try {
    const soRes = db.query("sales", "sales_order", {
      filter: { field: "order_number", op: "eq", value: originStr },
      limit: 1,
    });
    const so = soRes.data[0] ?? null;
    if (so && so.id) {
      const orderId = String(so.id);
      const soLinesRes = db.query("sales", "sales_order_line", {
        filter: { field: "order_id", op: "eq", value: orderId },
        limit: 200,
      });
      const soLines = soLinesRes.data;
      if (soLines.length > 0) {
        const deliveredByLineId: Record<string, bigint> = {};
        const orderedByLineId: Record<string, bigint> = {};
        const modifiedLineIds: Record<string, boolean> = {};
        for (let i = 0; i < soLines.length; i += 1) {
          const line = soLines[i];
          const lid = String(line.id);
          deliveredByLineId[lid] = parseScaled(line.qty_delivered ?? "0", QTY_SCALE);
          orderedByLineId[lid] = parseScaled(line.quantity ?? "0", QTY_SCALE);
        }

        for (let i = 0; i < validatedOutgoingMoves.length; i += 1) {
          const item = validatedOutgoingMoves[i];
          const move = item.move;
          const moveNotes = move.notes ? String(move.notes) : "";
          const tagMatch = /so_line:([^\\s,;]+)/.exec(moveNotes);
          let targetLineId: string | null = null;
          if (tagMatch && tagMatch[1] && deliveredByLineId[tagMatch[1]] !== undefined) {
            targetLineId = tagMatch[1];
          } else {
            const prodId = move.catalog_product_id ? String(move.catalog_product_id) : "";
            if (prodId) {
              let firstMatchingLineId: string | null = null;
              for (let j = 0; j < soLines.length; j += 1) {
                const line = soLines[j];
                const lineProdId = line.catalog_product_id ? String(line.catalog_product_id) : "";
                if (lineProdId !== prodId) {
                  continue;
                }
                const lid = String(line.id);
                if (!firstMatchingLineId) {
                  firstMatchingLineId = lid;
                }
                if (deliveredByLineId[lid] < orderedByLineId[lid]) {
                  targetLineId = lid;
                  break;
                }
              }
              if (!targetLineId) {
                targetLineId = firstMatchingLineId;
              }
            }
          }
          if (targetLineId) {
            deliveredByLineId[targetLineId] =
              (deliveredByLineId[targetLineId] ?? 0n) + item.doneScaled;
            modifiedLineIds[targetLineId] = true;
          }
        }

        const modifiedKeys = Object.keys(modifiedLineIds);
        for (let i = 0; i < modifiedKeys.length; i += 1) {
          const lid = modifiedKeys[i];
          db.update("sales", "sales_order_line", lid, {
            qty_delivered: fmtScaled(deliveredByLineId[lid] ?? 0n, QTY_SCALE),
          });
        }

        let allDelivered = true;
        let anyDelivered = false;
        for (let i = 0; i < soLines.length; i += 1) {
          const lid = String(soLines[i].id);
          const deliv = deliveredByLineId[lid] ?? 0n;
          const ord = orderedByLineId[lid] ?? 0n;
          if (deliv > 0n) {
            anyDelivered = true;
          }
          if (deliv < ord) {
            allDelivered = false;
          }
        }
        const nextDeliveryStatus = allDelivered
          ? "delivered"
          : anyDelivered
            ? "shipped"
            : "pending";
        db.update("sales", "sales_order", orderId, {
          delivery_status: nextDeliveryStatus,
        });
      }
    }
  } catch (_salesErr) {
    // Sales app may not be installed or accessible
  }
}

ui.toast(
  backorderId ? "Transfer validated. Backorder created." : "Transfer validated.",
  "success",
);
ui.refresh();
return { pickingId, backorderId, valuationLayerIds, journalEntryIds };
`,
    enabled: true,
  }),
  script({
    name: "submit_validate_picking_backorder_wizard",
    label: "Submit Validate Picking Backorder Wizard",
    trigger: "action",
    modelApiName: null,
    watchFields: null,
    sourceTs: `const recordId = (ctx as unknown as { recordId?: string }).recordId;
if (!recordId) {
  abort("VALIDATION_ERROR", "Transfer ID is required");
}
const wiz = (ctx as unknown as { wizard?: Record<string, unknown> }).wizard ?? {};
const decision = String(wiz.decision ?? "create_backorder").trim();
if (decision !== "create_backorder" && decision !== "no_backorder") {
  abort("VALIDATION_ERROR", "Invalid backorder decision");
}
const picking = db.get("inventory", "stock_picking", String(recordId));
if (!picking) {
  abort("NOT_FOUND", "Transfer not found");
}
const QTY_SCALE = 4;
const COST_SCALE = 4;
const VALUE_SCALE = 2;
const pow10 = (n: number): bigint => {
  let out = 1n;
  for (let i = 0; i < n; i += 1) out *= 10n;
  return out;
};
const divRoundHalfUp = (num: bigint, den: bigint): bigint => {
  const negative = num < 0n;
  const absNum = negative ? -num : num;
  const q = (absNum + den / 2n) / den;
  return negative ? -q : q;
};
const parseScaled = (val: unknown, targetScale: number): bigint => {
  const raw = String(val ?? "0").trim();
  if (!/^-?\\d+(\\.\\d+)?$/.test(raw)) return 0n;
  const negative = raw.startsWith("-");
  const abs = negative ? raw.slice(1) : raw;
  const dotIdx = abs.indexOf(".");
  let scaled = 0n;
  let scale = 0;
  if (dotIdx === -1) {
    scaled = BigInt(abs);
  } else {
    scaled = BigInt((abs.slice(0, dotIdx) || "0") + abs.slice(dotIdx + 1));
    scale = abs.length - dotIdx - 1;
  }
  if (negative) scaled = -scaled;
  if (scale === targetScale) return scaled;
  if (scale < targetScale) return scaled * pow10(targetScale - scale);
  return divRoundHalfUp(scaled, pow10(scale - targetScale));
};
const fmtScaled = (scaled: bigint, scale: number): string => {
  const negative = scaled < 0n;
  const abs = negative ? -scaled : scaled;
  const factor = pow10(scale);
  return (negative ? "-" : "") + (abs / factor).toString() + "." + (abs % factor).toString().padStart(scale, "0");
};
const findQuant = (
  productId: string,
  locationId: string,
  variantId: string | null,
  lotId: string | null,
): Record<string, unknown> | null => {
  const res = db.query("inventory", "stock_quant", {
    filter: {
      and: [
        { field: "product_id", op: "eq", value: productId },
        { field: "location_id", op: "eq", value: locationId },
      ],
    },
    limit: 50,
  });
  let exactMatch: Record<string, unknown> | null = null;
  for (let i = 0; i < res.data.length; i += 1) {
    const q = res.data[i];
    const qVar = q.variant_id ? String(q.variant_id) : null;
    const qLot = q.lot_id ? String(q.lot_id) : null;
    if (qVar === variantId && qLot === lotId) {
      exactMatch = q;
      break;
    }
  }
  if (exactMatch && (variantId !== null || lotId !== null || parseScaled(exactMatch.quantity, QTY_SCALE) > 0n)) {
    return exactMatch;
  }
  if (variantId === null && lotId === null && res.data.length > 0) {
    let best: Record<string, unknown> | null = null;
    let bestQty = 0n;
    for (let i = 0; i < res.data.length; i += 1) {
      const q = res.data[i];
      const qLot = q.lot_id ? String(q.lot_id) : null;
      if (qLot !== null) continue;
      const qtyScaled = parseScaled(q.quantity, QTY_SCALE);
      if (qtyScaled > 0n && qtyScaled > bestQty) {
        best = q;
        bestQty = qtyScaled;
      }
    }
    if (best) return best;
  }
  return exactMatch;
};

const rec = picking;
const pickingId = String(rec.id ?? "");
const status = String(rec.status ?? "draft");
if (status === "done" || status === "cancelled") {
  abort("ALREADY_DONE", "Transfer is already " + status);
}
const valDen = pow10(QTY_SCALE + COST_SCALE - VALUE_SCALE);
const moves = db.query("inventory", "stock_move", {
  filter: { field: "picking_id", op: "eq", value: pickingId },
  limit: 200,
}).data;
if (moves.length === 0) {
  abort("VALIDATION_ERROR", "Transfer has no stock moves to validate");
}
const today = new Date().toISOString().slice(0, 10);
const nowIso = new Date().toISOString();
const backorderMoves: Array<{ move: Record<string, unknown>; remainingScaled: bigint }> = [];
const valuationLayerIds: string[] = [];
const validatedOutgoingMoves: Array<{ move: Record<string, unknown>; doneScaled: bigint }> = [];

for (let i = 0; i < moves.length; i += 1) {
  const move = moves[i];
  const demandScaled = parseScaled(move.qty_demand ?? move.quantity ?? "0", QTY_SCALE);
  let doneScaled = parseScaled(move.qty_done ?? "0", QTY_SCALE);
  if (doneScaled <= 0n) doneScaled = demandScaled;
  if (doneScaled <= 0n) continue;
  if (demandScaled > doneScaled) {
    backorderMoves.push({ move, remainingScaled: demandScaled - doneScaled });
  }
  const prodId = move.catalog_product_id ? String(move.catalog_product_id) : "";
  const variantId = move.variant_id ? String(move.variant_id) : null;
  const lotId = move.lot_id ? String(move.lot_id) : null;
  const srcLocId = String(move.src_location_id ?? rec.src_location_id ?? "");
  const dstLocId = String(move.dst_location_id ?? rec.dst_location_id ?? "");
  const srcLoc = srcLocId ? db.get("inventory", "stock_location", srcLocId) : null;
  const dstLoc = dstLocId ? db.get("inventory", "stock_location", dstLocId) : null;
  const srcIsInternal = srcLoc ? String(srcLoc.usage ?? "") === "internal" : false;
  const dstIsInternal = dstLoc ? String(dstLoc.usage ?? "") === "internal" : false;
  const prod = prodId ? db.get("products", "product", prodId) : null;
  const valuationMethod = prod && prod.valuation_method ? String(prod.valuation_method) : "avco";
  const prodCostScaled =
    prod && prod.standard_cost !== null && prod.standard_cost !== undefined
      ? parseScaled(prod.standard_cost, COST_SCALE)
      : 0n;
  const moveUnitCostScaled = parseScaled(
    move.unit_cost ?? (prod ? prod.standard_cost : "0") ?? "0",
    COST_SCALE,
  );
  let srcQ: Record<string, unknown> | null = null;
  let srcQCostScaled = 0n;
  if (prodId && srcIsInternal && srcLocId) {
    srcQ = findQuant(prodId, srcLocId, variantId, lotId);
    if (srcQ) {
      srcQCostScaled = parseScaled(srcQ.unit_cost, COST_SCALE);
      const curQ = parseScaled(srcQ.quantity, QTY_SCALE);
      db.update("inventory", "stock_quant", String(srcQ.id), {
        quantity: fmtScaled(curQ - doneScaled, QTY_SCALE),
      });
    } else {
      db.create("inventory", "stock_quant", {
        product_id: prodId,
        variant_id: variantId,
        location_id: srcLocId,
        lot_id: lotId,
        quantity: fmtScaled(-doneScaled, QTY_SCALE),
        reserved_quantity: "0.0000",
        unit_cost: fmtScaled(prodCostScaled > 0n ? prodCostScaled : moveUnitCostScaled, COST_SCALE),
      });
    }
  }
  let effectiveCostScaled = moveUnitCostScaled;
  if (srcIsInternal && !dstIsInternal) {
    if (srcQ && srcQCostScaled > 0n) effectiveCostScaled = srcQCostScaled;
    else if (prodCostScaled > 0n) effectiveCostScaled = prodCostScaled;
    validatedOutgoingMoves.push({ move, doneScaled });
  }
  if (prodId && dstIsInternal && dstLocId) {
    const dstQ = findQuant(prodId, dstLocId, variantId, lotId);
    if (dstQ) {
      const curQ = parseScaled(dstQ.quantity, QTY_SCALE);
      const curCost = parseScaled(dstQ.unit_cost, COST_SCALE);
      const newQ = curQ + doneScaled;
      if (valuationMethod === "avco" && !srcIsInternal) {
        const safeCurQ = curQ > 0n ? curQ : 0n;
        const totalQ = safeCurQ + doneScaled;
        effectiveCostScaled =
          totalQ > 0n
            ? divRoundHalfUp(safeCurQ * curCost + doneScaled * moveUnitCostScaled, totalQ)
            : moveUnitCostScaled;
      } else if (valuationMethod === "standard") {
        effectiveCostScaled = curCost > 0n ? curCost : moveUnitCostScaled;
      }
      db.update("inventory", "stock_quant", String(dstQ.id), {
        quantity: fmtScaled(newQ, QTY_SCALE),
        unit_cost: fmtScaled(effectiveCostScaled, COST_SCALE),
      });
    } else {
      db.create("inventory", "stock_quant", {
        product_id: prodId,
        variant_id: variantId,
        location_id: dstLocId,
        lot_id: lotId,
        quantity: fmtScaled(doneScaled, QTY_SCALE),
        reserved_quantity: "0.0000",
        unit_cost: fmtScaled(moveUnitCostScaled, COST_SCALE),
      });
    }
  }
  if (prodId && srcIsInternal !== dstIsInternal) {
    let layerQtyScaled = 0n;
    let layerRemQtyScaled = 0n;
    let layerValScaled = 0n;
    if (dstIsInternal) {
      layerQtyScaled = doneScaled;
      layerRemQtyScaled = doneScaled;
      layerValScaled = divRoundHalfUp(doneScaled * moveUnitCostScaled, valDen);
      effectiveCostScaled = moveUnitCostScaled;
    } else {
      layerQtyScaled = -doneScaled;
      layerRemQtyScaled = 0n;
      layerValScaled = -divRoundHalfUp(doneScaled * effectiveCostScaled, valDen);
    }
    const svl = db.create("inventory", "stock_valuation_layer", {
      product_id: prodId,
      variant_id: variantId,
      move_id: String(move.id),
      picking_id: pickingId,
      valuation_method: valuationMethod,
      quantity: fmtScaled(layerQtyScaled, QTY_SCALE),
      remaining_qty: fmtScaled(layerRemQtyScaled, QTY_SCALE),
      unit_cost: fmtScaled(effectiveCostScaled, COST_SCALE),
      value: fmtScaled(layerValScaled, VALUE_SCALE),
      remaining_value: fmtScaled(dstIsInternal ? layerValScaled : 0n, VALUE_SCALE),
      valuation_date: today,
      description: String(rec.name ?? pickingId) + " — " + (dstIsInternal ? "Receipt" : "Delivery"),
    });
    valuationLayerIds.push(String(svl.id));
  }
  db.update("inventory", "stock_move", String(move.id), {
    qty_done: fmtScaled(doneScaled, QTY_SCALE),
    status: "done",
  });
}

let backorderId: string | null = null;
if (backorderMoves.length > 0 && decision === "create_backorder") {
  const bo = db.create("inventory", "stock_picking", {
    operation_type_id: rec.operation_type_id,
    warehouse_id: rec.warehouse_id ?? null,
    partner_id: rec.partner_id ?? null,
    src_location_id: rec.src_location_id,
    dst_location_id: rec.dst_location_id,
    scheduled_date: rec.scheduled_date ?? today,
    origin:
      rec.origin && String(rec.origin).trim() !== ""
        ? String(rec.origin)
        : String(rec.name ?? pickingId),
    backorder_id: pickingId,
    status: "ready",
    priority: rec.priority ?? "normal",
    note: "Backorder of " + String(rec.name ?? pickingId),
  });
  backorderId = String(bo.id);
  for (let i = 0; i < backorderMoves.length; i += 1) {
    const item = backorderMoves[i];
    const m = item.move;
    const remStr = fmtScaled(item.remainingScaled, QTY_SCALE);
    db.create("inventory", "stock_move", {
      picking_id: backorderId,
      move_type: m.move_type ?? "internal",
      catalog_product_id: m.catalog_product_id ?? null,
      variant_id: m.variant_id ?? null,
      uom_id: m.uom_id ?? null,
      src_location_id: m.src_location_id ?? rec.src_location_id,
      dst_location_id: m.dst_location_id ?? rec.dst_location_id,
      lot_id: m.lot_id ?? null,
      quantity: Math.max(1, Math.round(Number(remStr))),
      qty_demand: remStr,
      qty_done: "0.0000",
      unit_cost: m.unit_cost ?? "0.0000",
      move_date: today,
      status: "ready",
      reference: String(rec.name ?? pickingId),
      notes: m.notes ?? null,
    });
  }
}

db.update("inventory", "stock_picking", pickingId, {
  status: "done",
  date_done: nowIso,
});

const originStr = rec.origin ? String(rec.origin).trim() : "";
if (validatedOutgoingMoves.length > 0 && originStr !== "") {
  try {
    const so = db.query("sales", "sales_order", {
      filter: { field: "order_number", op: "eq", value: originStr },
      limit: 1,
    }).data[0] ?? null;
    if (so && so.id) {
      const orderId = String(so.id);
      const soLines = db.query("sales", "sales_order_line", {
        filter: { field: "order_id", op: "eq", value: orderId },
        limit: 200,
      }).data;
      if (soLines.length > 0) {
        const deliveredByLineId: Record<string, bigint> = {};
        const orderedByLineId: Record<string, bigint> = {};
        const modifiedLineIds: Record<string, boolean> = {};
        for (let i = 0; i < soLines.length; i += 1) {
          const lid = String(soLines[i].id);
          deliveredByLineId[lid] = parseScaled(soLines[i].qty_delivered ?? "0", QTY_SCALE);
          orderedByLineId[lid] = parseScaled(soLines[i].quantity ?? "0", QTY_SCALE);
        }
        for (let i = 0; i < validatedOutgoingMoves.length; i += 1) {
          const item = validatedOutgoingMoves[i];
          const move = item.move;
          const tagMatch = /so_line:([^\\s,;]+)/.exec(move.notes ? String(move.notes) : "");
          let targetLineId: string | null = null;
          if (tagMatch && tagMatch[1] && deliveredByLineId[tagMatch[1]] !== undefined) {
            targetLineId = tagMatch[1];
          } else {
            const prodId = move.catalog_product_id ? String(move.catalog_product_id) : "";
            if (prodId) {
              let firstMatchingLineId: string | null = null;
              for (let j = 0; j < soLines.length; j += 1) {
                const line = soLines[j];
                if (String(line.catalog_product_id ?? "") !== prodId) continue;
                const lid = String(line.id);
                if (!firstMatchingLineId) firstMatchingLineId = lid;
                if (deliveredByLineId[lid] < orderedByLineId[lid]) {
                  targetLineId = lid;
                  break;
                }
              }
              if (!targetLineId) targetLineId = firstMatchingLineId;
            }
          }
          if (targetLineId) {
            deliveredByLineId[targetLineId] =
              (deliveredByLineId[targetLineId] ?? 0n) + item.doneScaled;
            modifiedLineIds[targetLineId] = true;
          }
        }
        const modifiedKeys = Object.keys(modifiedLineIds);
        for (let i = 0; i < modifiedKeys.length; i += 1) {
          const lid = modifiedKeys[i];
          db.update("sales", "sales_order_line", lid, {
            qty_delivered: fmtScaled(deliveredByLineId[lid] ?? 0n, QTY_SCALE),
          });
        }
        let allDelivered = true;
        let anyDelivered = false;
        for (let i = 0; i < soLines.length; i += 1) {
          const lid = String(soLines[i].id);
          const deliv = deliveredByLineId[lid] ?? 0n;
          const ord = orderedByLineId[lid] ?? 0n;
          if (deliv > 0n) anyDelivered = true;
          if (deliv < ord) allDelivered = false;
        }
        db.update("sales", "sales_order", orderId, {
          delivery_status: allDelivered ? "delivered" : anyDelivered ? "shipped" : "pending",
        });
      }
    }
  } catch (_salesErr) {
    // Sales app may not be installed or accessible
  }
}

ui.toast(
  backorderId ? "Transfer validated. Backorder created." : "Transfer validated.",
  "success",
);
ui.refresh();
return { pickingId, backorderId, valuationLayerIds };
`,
    enabled: true,
  }),
  script({
    name: "apply_inventory_adjustment",
    label: "Apply Inventory Adjustment",
    trigger: "action",
    modelApiName: "inventory_adjustment",
    watchFields: null,
    sourceTs: `const QTY_SCALE = 4;
const pow10 = (n: number): bigint => {
  let out = 1n;
  for (let i = 0; i < n; i += 1) out *= 10n;
  return out;
};
const divRoundHalfUp = (num: bigint, den: bigint): bigint => {
  const negative = num < 0n;
  const absNum = negative ? -num : num;
  const q = (absNum + den / 2n) / den;
  return negative ? -q : q;
};
const parseScaled = (val: unknown): bigint => {
  const raw = String(val ?? "0").trim();
  if (!/^-?\\d+(\\.\\d+)?$/.test(raw)) return 0n;
  const negative = raw.startsWith("-");
  const abs = negative ? raw.slice(1) : raw;
  const dotIdx = abs.indexOf(".");
  let scaled = 0n;
  let scale = 0;
  if (dotIdx === -1) {
    scaled = BigInt(abs);
  } else {
    scaled = BigInt((abs.slice(0, dotIdx) || "0") + abs.slice(dotIdx + 1));
    scale = abs.length - dotIdx - 1;
  }
  if (negative) scaled = -scaled;
  if (scale === QTY_SCALE) return scaled;
  if (scale < QTY_SCALE) return scaled * pow10(QTY_SCALE - scale);
  return divRoundHalfUp(scaled, pow10(scale - QTY_SCALE));
};
const fmtScaled = (scaled: bigint): string => {
  const negative = scaled < 0n;
  const abs = negative ? -scaled : scaled;
  const factor = pow10(QTY_SCALE);
  return (negative ? "-" : "") + (abs / factor).toString() + "." + (abs % factor).toString().padStart(QTY_SCALE, "0");
};

const rec = ctx.record;
const adjId = String(rec.id ?? "");
const status = String(rec.status ?? "draft");
if (status === "applied" || status === "cancelled") {
  abort("ALREADY_DONE", "Inventory adjustment is already " + status);
}
const prodId = String(rec.product_id ?? "");
const locId = String(rec.location_id ?? "");
const variantId = rec.variant_id ? String(rec.variant_id) : null;
const lotId = rec.lot_id ? String(rec.lot_id) : null;
if (!prodId || !locId) {
  abort("VALIDATION_ERROR", "Product and location are required");
}

const countedScaled = parseScaled(rec.counted_qty);
const quantsRes = db.query("inventory", "stock_quant", {
  filter: {
    and: [
      { field: "product_id", op: "eq", value: prodId },
      { field: "location_id", op: "eq", value: locId },
    ],
  },
  limit: 50,
});
let quant: Record<string, unknown> | null = null;
for (let i = 0; i < quantsRes.data.length; i += 1) {
  const q = quantsRes.data[i];
  const qVar = q.variant_id ? String(q.variant_id) : null;
  const qLot = q.lot_id ? String(q.lot_id) : null;
  if (qVar === variantId && qLot === lotId) {
    quant = q;
    break;
  }
}
if (variantId === null && lotId === null && (!quant || parseScaled(quant.quantity) <= 0n) && quantsRes.data.length > 0) {
  let bestQty = 0n;
  for (let i = 0; i < quantsRes.data.length; i += 1) {
    const q = quantsRes.data[i];
    const qtyScaled = parseScaled(q.quantity);
    if (qtyScaled > 0n && qtyScaled > bestQty) {
      quant = q;
      bestQty = qtyScaled;
    }
  }
}
const currentScaled = quant ? parseScaled(quant.quantity) : 0n;
const deltaScaled = countedScaled - currentScaled;

const invLossRes = db.query("inventory", "stock_location", {
  filter: { field: "usage", op: "eq", value: "inventory" },
  limit: 1,
});
const invLossLoc = invLossRes.data.find((l) => !l.scrap_location) ?? invLossRes.data[0] ?? null;
const invLossId = invLossLoc ? String(invLossLoc.id) : locId;

const today = String(rec.adjustment_date ?? new Date().toISOString().slice(0, 10));
const absDeltaScaled = deltaScaled < 0n ? -deltaScaled : deltaScaled;
const move = db.create("inventory", "stock_move", {
  move_type: "adjustment",
  catalog_product_id: prodId,
  variant_id: variantId,
  lot_id: lotId,
  src_location_id: deltaScaled >= 0n ? invLossId : locId,
  dst_location_id: deltaScaled >= 0n ? locId : invLossId,
  quantity: Math.max(1, Math.round(Number(fmtScaled(absDeltaScaled)))),
  qty_demand: fmtScaled(absDeltaScaled),
  qty_done: fmtScaled(absDeltaScaled),
  move_date: today,
  status: "done",
  reference: String(rec.name ?? adjId),
  notes: String(rec.reason ?? "Inventory adjustment"),
});

if (quant) {
  db.update("inventory", "stock_quant", String(quant.id), {
    quantity: fmtScaled(countedScaled),
  });
} else {
  db.create("inventory", "stock_quant", {
    product_id: prodId,
    variant_id: variantId,
    location_id: locId,
    lot_id: lotId,
    quantity: fmtScaled(countedScaled),
    reserved_quantity: "0.0000",
    unit_cost: "0.0000",
  });
}

db.update("inventory", "inventory_adjustment", adjId, {
  theoretical_qty: fmtScaled(currentScaled),
  status: "applied",
});

ui.toast("Inventory adjustment applied (delta: " + fmtScaled(deltaScaled) + ")", "success");
ui.refresh();
return { adjustmentId: adjId, moveId: move.id, delta: fmtScaled(deltaScaled) };
`,
    enabled: true,
  }),
  script({
    name: "validate_scrap",
    label: "Validate Scrap",
    trigger: "action",
    modelApiName: "stock_scrap",
    watchFields: null,
    sourceTs: `const QTY_SCALE = 4;
const pow10 = (n: number): bigint => {
  let out = 1n;
  for (let i = 0; i < n; i += 1) out *= 10n;
  return out;
};
const divRoundHalfUp = (num: bigint, den: bigint): bigint => {
  const negative = num < 0n;
  const absNum = negative ? -num : num;
  const q = (absNum + den / 2n) / den;
  return negative ? -q : q;
};
const parseScaled = (val: unknown): bigint => {
  const raw = String(val ?? "0").trim();
  if (!/^-?\\d+(\\.\\d+)?$/.test(raw)) return 0n;
  const negative = raw.startsWith("-");
  const abs = negative ? raw.slice(1) : raw;
  const dotIdx = abs.indexOf(".");
  let scaled = 0n;
  let scale = 0;
  if (dotIdx === -1) {
    scaled = BigInt(abs);
  } else {
    scaled = BigInt((abs.slice(0, dotIdx) || "0") + abs.slice(dotIdx + 1));
    scale = abs.length - dotIdx - 1;
  }
  if (negative) scaled = -scaled;
  if (scale === QTY_SCALE) return scaled;
  if (scale < QTY_SCALE) return scaled * pow10(QTY_SCALE - scale);
  return divRoundHalfUp(scaled, pow10(scale - QTY_SCALE));
};
const fmtScaled = (scaled: bigint): string => {
  const negative = scaled < 0n;
  const abs = negative ? -scaled : scaled;
  const factor = pow10(QTY_SCALE);
  return (negative ? "-" : "") + (abs / factor).toString() + "." + (abs % factor).toString().padStart(QTY_SCALE, "0");
};

const rec = ctx.record;
const scrapId = String(rec.id ?? "");
if (String(rec.status ?? "draft") === "done") {
  abort("ALREADY_DONE", "Scrap order is already done");
}
const prodId = String(rec.product_id ?? "");
const srcLocId = String(rec.src_location_id ?? "");
const scrapLocId = String(rec.scrap_location_id ?? "");
const variantId = rec.variant_id ? String(rec.variant_id) : null;
const lotId = rec.lot_id ? String(rec.lot_id) : null;
const qtyScaled = parseScaled(rec.quantity);
if (!prodId || !srcLocId || !scrapLocId || qtyScaled <= 0n) {
  abort("VALIDATION_ERROR", "Product, locations, and positive quantity are required");
}

const quantsRes = db.query("inventory", "stock_quant", {
  filter: {
    and: [
      { field: "product_id", op: "eq", value: prodId },
      { field: "location_id", op: "eq", value: srcLocId },
    ],
  },
  limit: 50,
});
let quant: Record<string, unknown> | null = null;
for (let i = 0; i < quantsRes.data.length; i += 1) {
  const q = quantsRes.data[i];
  const qVar = q.variant_id ? String(q.variant_id) : null;
  const qLot = q.lot_id ? String(q.lot_id) : null;
  if (qVar === variantId && qLot === lotId) {
    quant = q;
    break;
  }
}
if (variantId === null && lotId === null && (!quant || parseScaled(quant.quantity) <= 0n) && quantsRes.data.length > 0) {
  let bestQty = 0n;
  for (let i = 0; i < quantsRes.data.length; i += 1) {
    const q = quantsRes.data[i];
    const qs = parseScaled(q.quantity);
    if (qs > 0n && qs > bestQty) {
      quant = q;
      bestQty = qs;
    }
  }
}
if (quant) {
  const curQ = parseScaled(quant.quantity);
  db.update("inventory", "stock_quant", String(quant.id), {
    quantity: fmtScaled(curQ - qtyScaled),
  });
} else {
  db.create("inventory", "stock_quant", {
    product_id: prodId,
    variant_id: variantId,
    location_id: srcLocId,
    lot_id: lotId,
    quantity: fmtScaled(-qtyScaled),
    reserved_quantity: "0.0000",
    unit_cost: "0.0000",
  });
}

const today = String(rec.scrap_date ?? new Date().toISOString().slice(0, 10));
const move = db.create("inventory", "stock_move", {
  move_type: "internal",
  picking_id: rec.picking_id ?? null,
  catalog_product_id: prodId,
  variant_id: variantId,
  lot_id: lotId,
  src_location_id: srcLocId,
  dst_location_id: scrapLocId,
  quantity: Math.max(1, Math.round(Number(fmtScaled(qtyScaled)))),
  qty_demand: fmtScaled(qtyScaled),
  qty_done: fmtScaled(qtyScaled),
  move_date: today,
  status: "done",
  reference: String(rec.name ?? scrapId),
  notes: String(rec.reason ?? "Scrap order"),
});

db.update("inventory", "stock_scrap", scrapId, {
  status: "done",
});

ui.toast("Scrap validated", "success");
ui.refresh();
return { scrapId, moveId: move.id };
`,
    enabled: true,
  }),
];
