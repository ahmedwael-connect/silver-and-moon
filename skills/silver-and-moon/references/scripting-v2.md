# Silver & Moon Scripting v2 Reference (`v2.0.0`)

Verified against `packages/shared/src/scripting.ts`, `packages/shared/src/compat.ts`, `packages/shared/src/date-math.ts`, `apps/server/src/scripting/compiler.ts`, `typegen.ts`, `runner.ts`, `worker.ts`, and `sdk-handlers.ts`.

> **Fluent ORM v3 (`env.*`) & `settings.get()`:** See [scripting-v3-orm.md](scripting-v3-orm.md) for the `v2.0.0` `env.<app>.<model>` / `env.current.<model>` query builder, `.include()` hydration, `.upsert()`, `.logNote()`, `.scheduleActivity()`, `.transition()`, `settings.get()`, and M24 compatibility shims.

---

## 1. Compiler Rules & Sandbox Limits

Scripts are TypeScript (ES2020) compiled by `esbuild` (`compileScriptSource`) and executed **synchronously** inside an isolated QuickJS WASM worker thread.

- **Max source size:** `65,536` bytes (`MAX_SCRIPT_SOURCE_BYTES`)
- **Top-level `return`:** Allowed (the compiler wraps script bodies in `__sm_script_entry(...)`).
- **Forbidden constructs (`SCRIPT_FORBIDDEN_CONSTRUCT`):**
  - `eval()`, `Function(...)` / `new Function(...)`
  - External `import` statements (only same-app `"lib:<name>"` imports are allowed)
  - Dynamic `import(...)`, `require(...)`
  - `process`, `Deno`, `Bun`, `__proto__`, `WebAssembly`, `SharedArrayBuffer`, `Atomics`, `Worker`, `constructor.constructor` / `constructor["constructor"]`
- **Same-app libraries (`import { ... } from "lib:<name>"`):**
  - Target script must have `trigger: "library"` and `enabled: true` in the same app.
  - Max import depth: `5` (`MAX_LIBRARY_IMPORT_DEPTH`). Circular imports are rejected.
- **Runtime limits:**
  - CPU timeout: `500 ms` (`DEFAULT_SCRIPT_TIMEOUT_MS`; host bridge calls pause CPU timer)
  - Memory limit: `16 MiB` (`DEFAULT_SCRIPT_MEMORY_LIMIT_BYTES`)
  - Max stack size: `256 KiB` (`DEFAULT_SCRIPT_MAX_STACK_BYTES`)
  - Max DB calls per run: `50` (`db.getMany` max `100` IDs; `db.bulkUpdate` max `100` records)
  - Max UI effects per run: `20`; max dynamic field overrides: `50` fields
  - Max HTTP calls per run: `5`, max timeout `5,000 ms`, max response `256 KiB`

---

## 2. The 11 Script Triggers & `ctx`

Common properties on `ctx`:

- `ctx.trigger`: active trigger name
- `ctx.user`: `{ id: string; roles: string[] } | null`
- `ctx.companyId`: `string | null`
- `ctx.now()`: deterministic ISO 8601 UTC timestamp string
- `ctx.runtime`: `{ sdkVersion: "1.0" | "1.5" | "2.0"; platformVersion: string }` (frozen runtime compatibility metadata)

| Trigger         | `modelApiName`                  | Extra `ctx` Properties                                                                                                                                                                                       | Return Value & Behavior                                                                                                                   |
| --------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `before_create` | Required                        | `ctx.record`, `ctx.previous` (`null`), `ctx.dryRun`                                                                                                                                                          | Return plain object to merge/override fields before insert.                                                                               |
| `after_create`  | Required                        | `ctx.record`, `ctx.previous` (`null`), `ctx.dryRun`                                                                                                                                                          | Runs inside the same DB transaction after insert.                                                                                         |
| `before_update` | Required                        | `ctx.record`, `ctx.previous`, `ctx.dryRun`                                                                                                                                                                   | Return plain object to merge/override fields before update.                                                                               |
| `after_update`  | Required                        | `ctx.record`, `ctx.previous`, `ctx.dryRun`                                                                                                                                                                   | Runs inside the same DB transaction after update.                                                                                         |
| `before_delete` | Required                        | `ctx.record`, `ctx.previous`, `ctx.dryRun`                                                                                                                                                                   | Guard/validate before delete; cannot mutate deleted record.                                                                               |
| `after_delete`  | Required                        | `ctx.record`, `ctx.previous`, `ctx.dryRun`                                                                                                                                                                   | Post-delete cleanup inside transaction.                                                                                                   |
| `field_change`  | Required                        | `ctx.app`, `ctx.model`, `ctx.field` (watched field), `ctx.record`, `ctx.recordId`                                                                                                                            | **Read-only** DB. Requires `watchFields`. Return plain object to update form fields; supports `ui.*` overrides.                           |
| `on_load`       | Required                        | `ctx.app`, `ctx.model`, `ctx.record`, `ctx.recordId`                                                                                                                                                         | **Read-only** DB. Runs when form opens. Return plain object to pre-fill fields; supports `ui.setOptions` / `setDomain` / `setFieldProps`. |
| `library`       | `null`                          | N/A (imported module)                                                                                                                                                                                        | Exports functions/constants (`export function ...`) for same-app `import { ... } from "lib:<name>"`.                                      |
| `action`        | Required (or `null` for wizard) | Record action: `ctx.app`, `ctx.model`, `ctx.action`, `ctx.record`, `ctx.confirmed`, `ctx.payload`<br>Wizard submit: `ctx.app`, `ctx.wizard` (validated values), `ctx.model`, `ctx.recordId`, `ctx.confirmed` | Transactional; supports `ui.*`, `secrets.get`, `http.fetch`.                                                                              |
| `scheduled`     | `null`                          | `ctx.dryRun`, `ctx.payload`, `ctx.jobId`, `ctx.scheduledJobId`                                                                                                                                               | Runs in `JobWorker` transaction; supports `secrets.get`, `http.fetch`.                                                                    |

---

## 3. Runtime SDK Globals

> **Tip:** Prefer `env.<app>.<model>` / `env.current.<model>` ([scripting-v3-orm.md](scripting-v3-orm.md)) in `sdkVersion: "2.0"` scripts. `db.*` remains 100% supported for backward compatibility.

### `settings` (App Settings, M21)

```ts
settings.get(key: string, modelSlug?: string): unknown
```

### `db` (Synchronous, Permission-Checked, Company-Scoped)

All methods take `(appApiName, modelApiName, ...)` as the first two arguments:

```ts
db.get(app: string, model: string, id: string): Record<string, unknown> | null
db.getMany(app: string, model: string, ids: string[]): Array<Record<string, unknown>> // max 100
db.query(app: string, model: string, options?: {
  filter?: Record<string, unknown>;
  sort?: Array<{ field: string; dir: "asc" | "desc" }>;
  limit?: number;
  offset?: number;
  fields?: string[];
  withTotal?: boolean;
}): { data: Array<Record<string, unknown>>; page: { limit: number; offset: number; hasMore: boolean; total?: number } }
db.create(app: string, model: string, data: Record<string, unknown>): Record<string, unknown>
db.update(app: string, model: string, id: string, data: Record<string, unknown>): Record<string, unknown>
db.delete(app: string, model: string, id: string): void
db.count(app: string, model: string, filter?: Record<string, unknown>): number
db.aggregate(app: string, model: string, options: {
  groupBy?: Array<{ field: string; dateBucket?: "day" | "month" | "year" }>;
  metrics: Array<{ fn: "count" | "sum" | "avg" | "min" | "max"; field?: string; alias: string }>;
  filter?: Record<string, unknown>;
  sort?: Array<{ by: string; dir: "asc" | "desc" }>;
  limit?: number;
}): { rows: Array<Record<string, unknown>>; totalGroups: number }
db.bulkUpdate(app: string, model: string, updates: Array<{ id: string; data: Record<string, unknown> }>): Array<Record<string, unknown>> // max 100
db.getLines(app: string, model: string, foreignKeyField: string, parentId: string, options?: DbQueryOptions): Array<Record<string, unknown>>
```

> **Workflow protection:** On models with an active workflow, `db.update` cannot directly change the workflow state field (`409 WORKFLOW_STATE_PROTECTED`).

### `Decimal` (Exact BigInt-Backed Math)

```ts
const d = new Decimal("19.99"); // accepts string | number | bigint | Decimal
d.add(other)
  .sub(other)
  .mul(other)
  .div(other, (scale = 10), (mode = "HALF_UP"));
d.round((scale = 0), (mode = "HALF_UP")); // modes: "HALF_UP" | "HALF_EVEN" | "UP" | "DOWN"
d.abs().neg();
d.cmp(other); // -1 | 0 | 1
d.eq(other) / d.gt(other) / d.gte(other) / d.lt(other) / d.lte(other);
d.isZero() / d.isNegative() / d.isPositive();
d.toFixed((scale = 2), (mode = "HALF_UP")) / d.toString() / d.toJSON();
Decimal.sum([a, b]) / Decimal.min([a, b]) / Decimal.max([a, b]);
```

### `date` (Pure UTC Calendar Math)

```ts
date.today(): string                     // "YYYY-MM-DD" in UTC
date.addDays(dateStr: string, days: number): string
date.addMonths(dateStr: string, months: number): string // clamps month-end & leap years
date.diffDays(a: string, b: string): number             // a - b in integer days
```

### `ui` (Effects & Dynamic Form Overrides)

```ts
// Effects (action, field_change, on_load):
ui.toast(message: string, variant?: "info" | "success" | "warning" | "error"): void
ui.navigate(path: string): void // safe relative path starting with "/"
ui.refresh(): void
ui.highlightField(field: string, message?: string): void
ui.confirm(title: string, message: string): void
ui.openWizard(wizardName: string, initialValues?: Record<string, unknown>): void

// Dynamic form overrides (on_load & field_change):
ui.setOptions(field: string, options: Array<{ value: string; label: string }>): void
ui.setDomain(field: string, filter: Record<string, unknown> | null): void
ui.setFieldProps(field: string, props: {
  hidden?: boolean;
  readOnly?: boolean;
  required?: boolean;
  label?: string;
}): void
```

### `seq`, `jobs`, `notify`, `secrets`, `http`, `abort`, `log`

```ts
seq.next(name: string): string
jobs.enqueue(scriptName: string, payload?: Record<string, unknown>, options?: {
  delaySeconds?: number;
  dedupeKey?: string;
  maxAttempts?: number;
}): string // blocked in dryRun

notify.send(input: {
  userId?: string;
  role?: string;
  title: string;
  body: string;
  variant?: "info" | "success" | "warning" | "error";
  linkPath?: string;
}): number // blocked in dryRun

notify.email(input: {
  to: string;
  subject: string;
  text: string;
  html?: string;
  dedupeKey?: string;
}): string // blocked in dryRun

// Available in action, scheduled, after_* only (blocked in dryRun):
secrets.get(name: string): string | null // values scrubbed as [REDACTED] in logs/errors
http.fetch(url: string, options?: {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD";
  headers?: Record<string, string>;
  body?: string | Record<string, unknown>;
  timeoutMs?: number;
}): { ok: boolean; status: number; headers: Record<string, string>; text: string; json: unknown | null }

abort(message: string, fieldErrors?: Array<{ field?: string; code?: string; message: string }>): never
abort(code: string, message: string, fieldErrors?: Array<{ field?: string; code?: string; message: string }>): never
log.info(...args: unknown[]): void
log.warn(...args: unknown[]): void
log.error(...args: unknown[]): void
```

---

## 4. Production Recipes

### Recipe A: Reusable `library` Script (`pricing_lib`)

```ts
export function computeLineTotal(qty: string, unitPrice: string, taxRate: string): string {
  const q = new Decimal(qty || "0");
  const p = new Decimal(unitPrice || "0");
  const rate = new Decimal(taxRate || "0");
  const subtotal = q.mul(p);
  const tax = subtotal.mul(rate);
  return subtotal.add(tax).toFixed(2, "HALF_UP");
}
```

### Recipe B: `before_update` Guard Importing `lib:pricing_lib`

```ts
import { computeLineTotal } from "lib:pricing_lib";

if (ctx.previous && ctx.previous.status === "posted") {
  abort("LOCKED_RECORD", "Posted invoices cannot be modified.", [
    { field: "status", code: "LOCKED_RECORD", message: "Already posted" },
  ]);
}

const total = computeLineTotal(
  String(ctx.record.quantity ?? "1"),
  String(ctx.record.unit_price ?? "0"),
  "0.14",
);
return { total_amount: total };
```

### Recipe C: `on_load` / `field_change` Dynamic UI Overrides

```ts
const orderType = String(ctx.record.order_type ?? "retail");
if (orderType === "wholesale") {
  ui.setFieldProps("tax_exempt_number", { hidden: false, required: true });
  ui.setDomain("customer", { op: "eq", field: "customer_tier", value: "wholesale" });
} else {
  ui.setFieldProps("tax_exempt_number", { hidden: true, required: false });
  ui.setDomain("customer", null);
}
```

### Recipe D: Wizard Submit (`action` trigger)

```ts
if (!ctx.recordId) {
  abort("Select a record before running this wizard.");
}
const pct = new Decimal(String(ctx.wizard.discount_percent ?? "0"));
if (pct.lt("0") || pct.gt("50")) {
  abort("INVALID_DISCOUNT", "Discount must be between 0% and 50%.", [
    { field: "discount_percent", code: "INVALID_DISCOUNT", message: "Out of range (0-50)" },
  ]);
}
const order = db.get("sales", "sales_order", ctx.recordId);
if (!order) {
  abort("Order not found.");
}
const newDiscount = new Decimal(String(order.subtotal ?? "0")).mul(pct).div("100", 2, "HALF_UP");
db.update("sales", "sales_order", ctx.recordId, {
  discount_amount: newDiscount.toFixed(2, "HALF_UP"),
});
ui.toast("Discount applied.", "success");
ui.refresh();
```
