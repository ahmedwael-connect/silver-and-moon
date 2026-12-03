# Lesson 04: Scripting Fundamentals & Exact `Decimal` Math

## Learning Objectives

- Understand the QuickJS TypeScript sandbox, compiler guards, and resource limits.
- Use exact BigInt-backed `Decimal` math (never JS `number` floats) for 14% VAT and totals.
- Write `before_create` and `before_update` hooks with `seq.next()` and `abort()` field errors, and test them in the Monaco Script Editor.

---

## Concept Explanation

When declarative rules aren't enough, Silver & Moon runs **server-authoritative TypeScript scripts** inside an isolated **QuickJS WASM sandbox** in a worker thread:

- **Compile-time guard (`compiler.ts`):** Rejects `eval`, `Function`, `import`, `require`, `process`, `__proto__`, `WebAssembly`, `SharedArrayBuffer`, `Atomics`, `Worker`, and `constructor.constructor`.
- **Resource limits:** `500 ms` CPU timeout, `16 MiB` RAM, `256 KiB` stack, `50` DB calls max.
- **Exact `Decimal`:** Financial values are strings (`"600.00"`). Always compute with `new Decimal(val)` (`add`, `sub`, `mul`, `div`, `round`, `toFixed(2)`).

---

## Hands-On Lab: `ticket_before_create` & `ticket_before_update`

Open **Builder → Scripts** (`/builder/scripts`). Notice Monaco provides live autocomplete from `GET /meta/scripts/types`.

### 1. Create `ticket_before_create` (`trigger: "before_create"`, `model: "service_ticket"`)

```ts
const rec = ctx.record as Record<string, unknown>;
const updates: Record<string, unknown> = {};

if (!rec.ticket_number) {
  updates.ticket_number = seq.next("ticket_number");
}

let rate = new Decimal((rec.hourly_rate as string) || "0");
if (rate.isZero() && typeof rec.technician_id === "string" && rec.technician_id) {
  const tech = db.get("service_desk", "technician", rec.technician_id);
  if (tech && tech.hourly_rate) {
    rate = new Decimal(tech.hourly_rate as string);
    updates.hourly_rate = rate.toFixed(2);
  }
}

const hours = new Decimal((rec.labor_hours as string) || "1");
const parts = new Decimal((rec.parts_cost as string) || "0");
const discPct = new Decimal((rec.discount_pct as string) || "0");

if (hours.isNegative() || parts.isNegative()) {
  abort("INVALID_AMOUNT", "Labor hours and parts cost cannot be negative", [
    {
      field: hours.isNegative() ? "labor_hours" : "parts_cost",
      message: "Must be zero or positive",
    },
  ]);
}

const gross = hours.mul(rate).add(parts);
const factor = new Decimal("1").sub(discPct.div("100", 4));
const subtotal = gross.mul(factor).round(2);
const vat = subtotal.mul("0.14").round(2);
const total = subtotal.add(vat).round(2);

updates.subtotal = subtotal.toFixed(2);
updates.vat_amount = vat.toFixed(2);
updates.total_amount = total.toFixed(2);

return updates;
```

### 2. Create `ticket_before_update` (`trigger: "before_update"`, `model: "service_ticket"`)

```ts
const rec = ctx.record as Record<string, unknown>;
const prev = (ctx.previous || {}) as Record<string, unknown>;
const merged = { ...prev, ...rec };

const hours = new Decimal((merged.labor_hours as string) || "0");
const rate = new Decimal((merged.hourly_rate as string) || "0");
const parts = new Decimal((merged.parts_cost as string) || "0");
const discPct = new Decimal((merged.discount_pct as string) || "0");

if (hours.isNegative()) {
  abort("INVALID_AMOUNT", "Labor hours cannot be negative", [
    { field: "labor_hours", message: "Must be zero or positive" },
  ]);
}
if (parts.isNegative()) {
  abort("INVALID_AMOUNT", "Parts cost cannot be negative", [
    { field: "parts_cost", message: "Must be zero or positive" },
  ]);
}

const gross = hours.mul(rate).add(parts);
const factor = new Decimal("1").sub(discPct.div("100", 4));
const subtotal = gross.mul(factor).round(2);
const vat = subtotal.mul("0.14").round(2);
const total = subtotal.add(vat).round(2);

return {
  subtotal: subtotal.toFixed(2),
  vat_amount: vat.toFixed(2),
  total_amount: total.toFixed(2),
};
```

### 3. Test with Dry-Run & Inspect Version Diffs

In the Monaco Script Editor, click **Dry Run** with sample `ctx.record` JSON (`labor_hours: "2.50"`, `hourly_rate: "200.00"`, `parts_cost: "100.00"`), verify `subtotal: "600.00"`, `vat_amount: "84.00"`, `total_amount: "684.00"`, then save and inspect the **Versions** diff tab.

---

## Check Your Work

- Creating a `service_ticket` with `labor_hours: "2.50"`, `technician_id` (rate `200.00`), `parts_cost: "100.00"` automatically assigns `TKT-2026-0001` and sets `subtotal = "600.00"`, `vat_amount = "84.00"`, `total_amount = "684.00"`.
- Passing `labor_hours: "-1"` returns `400` with a field error on `labor_hours`.

---

## Common Pitfalls

- **Partial `ctx.record` in `before_update`:** `ctx.record` on `PATCH` only contains the changed fields! Always merge `{ ...ctx.previous, ...ctx.record }` before reading pricing fields.
- **Floating-point math:** Never use `+`, `-`, `*`, `/` on JS `number`s for money; always use `new Decimal(...)`.
