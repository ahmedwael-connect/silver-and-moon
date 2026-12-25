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
];
