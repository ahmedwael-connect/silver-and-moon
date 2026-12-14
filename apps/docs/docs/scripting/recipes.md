---
id: recipes
title: Scripting v2 Recipes
sidebar_position: 6
---

# Scripting v2 Recipes

## 1. Parent-Child Totals with `db.getLines` & `lib:pricing_lib`

```ts
import { computeOrderTotals } from "lib:pricing_lib";

const rec = ctx.record ?? {};
const orderId = typeof rec["id"] === "string" ? rec["id"] : null;

if (ctx.trigger === "before_create" && !rec["order_number"]) {
  rec["order_number"] = seq.next("sales_order_seq");
}

if (orderId) {
  const lines = db.getLines("electro_sales", "sales_order_line", "sales_order_id", orderId);
  const totals = computeOrderTotals(lines);
  return {
    order_number: rec["order_number"],
    subtotal: totals.subtotal,
    tax_amount: totals.taxAmount,
    total_amount: totals.totalAmount,
  };
}
```

## 2. `on_load` Due Date Calculation & Role-Gated Field Props

```ts
const rec = ctx.record ?? {};
const roles = ctx.user?.roles ?? [];

if (!rec["due_date"]) {
  const baseDate = typeof rec["order_date"] === "string" ? rec["order_date"] : date.today();
  ui.setFieldProps("discount_pct", {
    readOnly: !roles.includes("admin") && !roles.includes("sales_manager"),
  });
  return {
    order_date: baseDate,
    due_date: date.addDays(baseDate, 14),
  };
}
```

## 3. Atomic Stock Confirmation on Workflow Transition

```ts
const move = ctx.record ?? {};
const productId = String(move["product_id"] ?? "");
const qty = Number(move["quantity"] ?? 0);
const moveType = String(move["move_type"] ?? "in");

const product = db.get("electro_catalog", "product", productId);
if (!product) abort("Product not found.");

const currentStock = Number(product["stock_qty"] ?? 0);
const nextStock = moveType === "out" ? currentStock - qty : currentStock + qty;
if (nextStock < 0) abort("Insufficient stock for outgoing move.");

db.update("electro_catalog", "product", productId, { stock_qty: nextStock });
notify.send({
  role: "warehouse_clerk",
  title: "Stock Move Confirmed",
  body: `Updated stock to ${nextStock} units.`,
  variant: "success",
});
```

## 5. Fluent ORM v3 (`env.*`), Chatter & App Settings (`v2.0.0`)

```ts
const defaultTax = String(settings.get("default_tax_rate") ?? "0.14");
const order = env.current.sales_order.include("customer", "lines").find(String(ctx.record.id));
if (!order) abort("Order not found.");

const linesTotal = env.current.sales_order_line.where({ order: order.id }).sum("line_total");

env.current.sales_order.update(String(order.id), {
  tax_rate: defaultTax,
  subtotal: String(linesTotal ?? "0"),
});

env.current.sales_order.logNote(String(order.id), `Recalculated totals with tax ${defaultTax}.`);
```
