# Lesson 05: Database SDK & Live `field_change`

## Learning Objectives

- Use the synchronous, permission-checked `db.*` SDK (`db.get(app, model, id)`, `db.query`, `db.create`, `db.update`).
- Implement a read-only `field_change` script (`ticket_field_change`) that auto-populates `hourly_rate` from `technician` and recalculates 14% VAT live as the user edits the form.

---

## Concept Explanation

Inside QuickJS, `db.*` calls are **synchronous** (bridged to the Node host via `SharedArrayBuffer` + `Atomics.wait`), permission-checked against the acting user, and scoped to the active company (`applyCompanyScope`). Every `db.*` method takes `(app, model, ...)` as its first two arguments:

- `db.get("service_desk", "technician", id)`
- `db.query("service_desk", "service_ticket", { filter, sort, limit })`

A **`field_change`** script runs on `POST /data/:app/:model/field-change` whenever a watched field changes in the form. It is **read-only** (DB writes throw `403 SCRIPT_READ_ONLY`) and returns a plain object of updated form values plus optional `ui.*` effects like `ui.highlightField(...)`.

---

## Hands-On Lab: Live Pricing `field_change` Script

Create script `ticket_field_change` in **Builder → Scripts**:

- **Trigger:** `field_change`
- **Model:** `service_ticket`
- **Watch Fields:** `["technician_id", "labor_hours", "hourly_rate", "parts_cost", "discount_pct"]`

```ts
const rec = ctx.record as Record<string, unknown>;
let rate = new Decimal((rec.hourly_rate as string) || "0");

if (ctx.field === "technician_id" && typeof rec.technician_id === "string" && rec.technician_id) {
  const tech = db.get("service_desk", "technician", rec.technician_id);
  if (tech && tech.hourly_rate) {
    rate = new Decimal(tech.hourly_rate as string);
  }
}

const hours = new Decimal((rec.labor_hours as string) || "0");
const parts = new Decimal((rec.parts_cost as string) || "0");
const discPct = new Decimal((rec.discount_pct as string) || "0");

const gross = hours.mul(rate).add(parts);
const factor = new Decimal("1").sub(discPct.div("100", 4));
const subtotal = gross.mul(factor).round(2);
const vat = subtotal.mul("0.14").round(2);
const total = subtotal.add(vat).round(2);

ui.highlightField("total_amount", "Recalculated with 14% VAT");

return {
  hourly_rate: rate.toFixed(2),
  subtotal: subtotal.toFixed(2),
  vat_amount: vat.toFixed(2),
  total_amount: total.toFixed(2),
};
```

---

## Check Your Work

- Open a `service_ticket` form in the UI and select a `Technician` (`hourly_rate: "200.00"`).
- `hourly_rate` fills in immediately, `total_amount` highlights with `"Recalculated with 14% VAT"`, and changing `labor_hours` to `"3.00"` with `parts_cost: "100.00"` and `discount_pct: "10.00"` updates `subtotal = "630.00"`, `vat_amount = "88.20"`, `total_amount = "718.20"`.

---

## Common Pitfalls

- **3-argument `db.get`:** Always pass `(app, model, id)` — omitting `app` will fail.
- **Check `ctx.field`:** In `field_change`, `ctx.field` tells you which field the user just edited. Only overwrite `hourly_rate` from `technician` when `ctx.field === "technician_id"` so manual rate overrides aren't clobbered when editing `labor_hours`.
- **Read-only guarantee:** Never call `db.create`/`db.update` inside `field_change`; users haven't clicked Save yet!
