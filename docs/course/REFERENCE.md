# Silver & Moon `v1.5.0` Developer & SDK Reference

Every signature, operator, limit, and schema in this reference is verified against the `v1.5.0` codebase.

---

## 1. Field Types & `config` Shapes

All 8 field types defined in `packages/shared/src/metadata.ts`:

| Type          | Wire / JSON Value       | `config` Shape                                                                | Notes                                                                                    |
| ------------- | ----------------------- | ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `text`        | `string`                | `{ defaultValue?: string }`                                                   | Blank whitespace-only strings rejected when `required: true`                             |
| `number`      | `number` (safe integer) | `{ defaultValue?: number }`                                                   | Stored as 64-bit integer (`BIGINT`)                                                      |
| `decimal`     | `string` (never float!) | `{ precision?: number, scale?: number, defaultValue?: string }`               | Defaults: `precision: 18, scale: 4`. Always pass/store as strings                        |
| `boolean`     | `boolean`               | `{ defaultValue?: boolean }`                                                  | Stored as `BOOLEAN`                                                                      |
| `date`        | `string` (`YYYY-MM-DD`) | `{ defaultValue?: string }`                                                   | Calendar date string, never JS `Date`                                                    |
| `datetime`    | `string` (ISO 8601 UTC) | `{ defaultValue?: string }`                                                   | Stored as `TIMESTAMPTZ`                                                                  |
| `select`      | `string`                | `{ options: Array<{ value: string; label: string }>, defaultValue?: string }` | Values validated against `options`                                                       |
| `many_to_one` | `string` (UUID)         | `{}` (uses `relation` object)                                                 | `relation: { targetAppApiName, targetModelApiName, onDelete: "restrict" \| "set_null" }` |

System columns automatically present on every model table:
`id` (UUID), `company_id` (UUID, when `scope: "company"`), `created_at`, `updated_at` (`updatedAt` in DTO), `created_by`, `updated_by`.

---

## 2. Declarative Expression AST & Rule Kinds

Defined in `packages/shared/src/expression.ts` (`MAX_EXPRESSION_LENGTH = 2000`, `MAX_EXPRESSION_AST_DEPTH = 20`):

- **Literals:** numbers (`10`, `0.14`), strings (`'new'` or `"new"`), booleans (`true`, `false`), `null`
- **Field references:** `^[a-z][a-z0-9_]*$` (e.g. `labor_hours`, `status`)
- **Operators (precedence high → low):**
  - Unary: `!`, `-`, `+`
  - Multiplicative: `*`, `/` (exact `Decimal`; division by zero throws)
  - Additive: `+`, `-`
  - Comparison: `<`, `<=`, `>`, `>=`
  - Equality: `==`, `!=`
  - Logical: `&&`, `||` (short-circuiting)
  - Ternary: `cond ? whenTrue : whenFalse`
- **Built-in functions:**
  - `round(val, scale?)` (`HALF_UP`, `scale` `0..38`, default `0`)
  - `abs(val)`
  - `min(a, b, ...)` / `max(a, b, ...)`
  - `coalesce(a, b, ...)` (returns first value that is neither `null` nor `""`)
  - `isEmpty(val)` (`true` if `null` or `""`)
  - `concat(a, b, ...)`
  - `lower(str)` / `upper(str)` / `len(str)`

### The 5 Rule Kinds (`packages/shared/src/rules.ts`)

| `kind`         | Required Fields                                                      | Purpose                                                                        |
| -------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `default`      | `targetField`, `expression`                                          | Sets initial value on create when field is omitted/null                        |
| `computed`     | `targetField`, `expression`                                          | Automatically recomputes `targetField` (topologically sorted; cycles rejected) |
| `on_change`    | `watchField`, `targetField`, `expression`, optional `conditionExpr`  | Updates `targetField` when `watchField` changes                                |
| `validation`   | `expression`, `message`, optional `conditionExpr`                    | Rejects save with `400` and `message` if `expression` evaluates falsy          |
| `ui_condition` | `targetField`, `uiEffect` (`"hidden"` \| `"readonly"`), `expression` | Dynamically hides or locks a field in the UI                                   |

---

## 3. QuickJS TypeScript Subset & Sandbox Limits

Enforced by `apps/server/src/scripting/compiler.ts`, `runner.ts`, `dispatcher.ts`, and `sdk-handlers.ts`:

- **Max source size:** `65,536` bytes (`MAX_SCRIPT_SOURCE_BYTES`)
- **Allowed:** Standard ES2020 TypeScript syntax (types/interfaces stripped by `esbuild`), `const`/`let`, `if`/`else`, loops, functions, `Decimal`, `JSON`, `Math`, `Object`, `Array`, `String`, `Number`, `Boolean`, top-level `return`
- **Forbidden (rejected at compile time with `SCRIPT_FORBIDDEN_CONSTRUCT`):**
  `eval()`, `Function` constructor, external `import` statements (only same-app `"lib:<name>"` imports are allowed, max depth `5`, circular imports rejected), dynamic `import()`, `require()`, `process`, `Deno`, `Bun`, `__proto__`, `WebAssembly`, `SharedArrayBuffer`, `Atomics`, `Worker`, `constructor.constructor` / `constructor["constructor"]`
- **Runtime limits:**
  - Wall-clock CPU timeout: `500 ms` (`DEFAULT_SCRIPT_TIMEOUT_MS`; host bridge waits pause the CPU deadline up to `15,000 ms` per host call)
  - Memory limit: `16 MiB` (`DEFAULT_SCRIPT_MEMORY_LIMIT_BYTES`)
  - Max stack size: `256 KiB` (`DEFAULT_SCRIPT_MAX_STACK_BYTES`)
  - Max DB calls per script run: `50` (`DEFAULT_MAX_DB_CALLS`; `db.getMany` max `100` IDs)
  - Max hook recursion depth: `10` (`DEFAULT_MAX_RECURSION_DEPTH`)
  - Max hooks per request: `20` (`DEFAULT_MAX_HOOKS_PER_REQUEST`)
  - Max UI effects per run: `20` (`MAX_UI_EFFECTS`)
  - Max log entries per run: `50` (secrets automatically redacted)

---

## 4. Runtime SDK Globals

### `ctx` (per trigger)

Common fields on `ctx`: `ctx.trigger`, `ctx.user` (`{ id: string; roles: string[] } | null`), `ctx.companyId` (`string | null`), `ctx.now(): string` (deterministic ISO 8601 UTC timestamp).

| Trigger                          | Additional `ctx` Properties                                                                 | Notes                                                                                         |
| -------------------------------- | ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `before_create` / `after_create` | `ctx.record`, `ctx.previous` (`null`), `ctx.dryRun`                                         | Return plain object in `before_create` to merge fields                                        |
| `before_update` / `after_update` | `ctx.record`, `ctx.previous`, `ctx.dryRun`                                                  | Return plain object in `before_update` to merge fields                                        |
| `before_delete` / `after_delete` | `ctx.record`, `ctx.previous`, `ctx.dryRun`                                                  | Cannot mutate deleted record                                                                  |
| `field_change`                   | `ctx.app`, `ctx.model`, `ctx.field` (watched field `apiName`), `ctx.record`, `ctx.recordId` | **Read-only** DB; return plain object to update form fields                                   |
| `on_load`                        | `ctx.app`, `ctx.model`, `ctx.record`, `ctx.recordId`                                        | **Read-only** DB; runs on form open; supports `ui.setOptions` / `setDomain` / `setFieldProps` |
| `library`                        | Shared same-app module (`export function ...`)                                              | Bundled into same-app scripts via `import { ... } from "lib:<name>"`                          |
| `action` (Record Action)         | `ctx.app`, `ctx.model`, `ctx.action`, `ctx.record`, `ctx.confirmed`, `ctx.payload`          | Transactional; supports `ui.*`, `secrets.get`, `http.fetch`                                   |
| `action` (Wizard Submit)         | `ctx.app`, `ctx.wizard` (validated values), `ctx.model`, `ctx.recordId`, `ctx.confirmed`    | Transactional; supports `ui.*`, `secrets.get`, `http.fetch`                                   |
| `scheduled` / background job     | `ctx.dryRun`, `ctx.payload`, `ctx.jobId`, `ctx.scheduledJobId`                              | Runs in `JobWorker` transaction; supports `secrets.get`, `http.fetch`                         |

### `db` (Synchronous, Permission-Checked & Company-Scoped)

All `db.*` methods take **`(app, model, ...)`** as the first two arguments (`worker.ts`):

- `db.get(app: string, model: string, id: string): Record | null`
- `db.getMany(app: string, model: string, ids: string[]): Record[]` (max 100 IDs)
- `db.query(app: string, model: string, options?: { filter?, sort?, limit?, offset?, fields? }): { data: Record[], page: { limit, offset, hasMore, total? } }`
- `db.create(app: string, model: string, data: Record): Record`
- `db.update(app: string, model: string, id: string, data: Record): Record`
- `db.delete(app: string, model: string, id: string): void`
- `db.count(app: string, model: string, filter?: Record): number`
- `db.aggregate(app: string, model: string, options: AggregateQueryInput): { rows: Record[], totalGroups: number }`
- `db.bulkUpdate(app: string, model: string, updates: Array<{ id: string, data: Record }>): Record[]` (max 100 updates)
- `db.getLines(app: string, model: string, foreignKeyField: string, parentId: string, options?: DbQueryOptions): Record[]`

### `date` (Pure UTC Calendar Math)

- `date.today(): string` (`YYYY-MM-DD` in UTC)
- `date.addDays(dateStr: string, days: number): string`
- `date.addMonths(dateStr: string, months: number): string` (clamps month-end & leap years)
- `date.diffDays(a: string, b: string): number` (`a - b` in days)

### `ui` Dynamic Form Overrides (`on_load` & `field_change`)

- `ui.setOptions(field: string, options: Array<{ value: string; label: string }>): void`
- `ui.setDomain(field: string, filter: Record<string, unknown> | null): void`
- `ui.setFieldProps(field: string, props: { hidden?: boolean; readOnly?: boolean; required?: boolean; label?: string }): void`

### `secrets` & `http` (`action`, `scheduled`, `after_*` only; blocked in `dryRun`)

- `secrets.get(name: string): string | null` (AES-256-GCM decrypted; retrieved values are automatically scrubbed as `[REDACTED]` from `_sys_script_logs` and errors)
- `http.fetch(url: string, options?: { method?, headers?, body?, timeoutMs? }): { ok, status, headers, text, json }` (HTTPS-only, per-app allowlist, SSRF private-IP block, max 5 calls, 5s timeout, 256 KB response cap)

> **Note:** On models with an active workflow, `db.update` cannot directly mutate the workflow state field (`409 WORKFLOW_STATE_PROTECTED`); use workflow transitions instead.

### `Decimal` (Exact BigInt-Backed Arbitrary Precision)

Construct via `new Decimal(value)` (accepts `string`, `number`, `bigint`, or `Decimal`):

- Arithmetic: `.add(other)`, `.sub(other)`, `.mul(other)`, `.div(other, scale = 10, mode = "HALF_UP")`
- Rounding & sign: `.round(scale = 0, mode = "HALF_UP")`, `.abs()`, `.neg()` (modes: `"HALF_UP"`, `"HALF_EVEN"`, `"UP"`, `"DOWN"`)
- Comparisons: `.cmp(other)` (`-1 | 0 | 1`), `.eq(other)`, `.gt(other)`, `.gte(other)`, `.lt(other)`, `.lte(other)`, `.isZero()`, `.isNegative()`, `.isPositive()`
- Formatting: `.toFixed(scale = 2, mode = "HALF_UP")`, `.toString()`, `.toJSON()`
- Statics: `Decimal.sum(values)`, `Decimal.min(values)`, `Decimal.max(values)`

### `seq`, `ui`, `jobs`, `notify`, `abort`, `log`

- `seq.next(name: string): string` — Allocates next formatted sequence value (e.g. `TKT-2026-0001`)
- `ui.toast(message: string, variant?: "info" | "success" | "warning" | "error"): void`
- `ui.navigate(path: string): void` — Must be a safe relative path starting with `/`
- `ui.refresh(): void`
- `ui.highlightField(field: string, message?: string): void`
- `ui.confirm(title: string, message: string): void`
- `ui.openWizard(wizardName: string, initialValues?: Record<string, unknown>): void`
- `jobs.enqueue(scriptName: string, payload?: Record<string, unknown>, options?: { delaySeconds?: number; dedupeKey?: string; maxAttempts?: number }): string` (blocked in dry-run)
- `notify.send({ userId?, role?, title, body, variant?, linkPath? }): number` (blocked in dry-run)
- `notify.email({ to, subject, text, html?, dedupeKey? }): string` (blocked in dry-run)
- `abort(message: string, fieldErrors?: Array<{ field?: string; code?: string; message: string }>): never` or `abort(code, message, fieldErrors?)`
- `log.info(...args)`, `log.warn(...args)`, `log.error(...args)`

---

## 5. Mustache Print Templates (`packages/shared/src/print-templates.ts`)

- **Variables (HTML-escaped):** `{{record.ticket_number}}`, `{{record.total_amount}}`
- **Conditionals:** `{{#if record.resolution_notes}}...{{else}}...{{/if}}`
- **Loops:** `{{#each items}} {{this}} {{@index}} {{/each}}` (max nesting depth `10`, max output `512 KiB`)
- **Direction & Paper:** `paperSize`: `"A4" | "Letter"`, `orientation`: `"portrait" | "landscape"`, `direction`: `"auto" | "ltr" | "rtl"`
- **CSP:** Rendered HTML is served with `PRINT_DOCUMENT_CSP` (`default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:;`)

---

## 6. `.smapp` Format & Publisher CLIs

Canonical JSON (`formatVersion: 1`, sorted keys via `canonicalizeSmappJson`):
Top-level keys: `formatVersion`, `manifest`, `models`, `sequences`, `workflows`, `rules`, `scripts`, `actions`, `wizards`, `printTemplates`, `dashboards`, `schedules`, `permissions` (optional), `signature` (optional).

```bash
# 1. Generate Ed25519 publisher keypair
pnpm --filter @erp/server package:keygen -- --out-dir ./keys

# 2. Sign, lock, seal scripts, and require offline license
pnpm --filter @erp/server package:sign -- \
  --in service_desk-1.0.0.smapp \
  --out service_desk-1.0.0.signed.smapp \
  --key-id pub_xxxxxxxxxxxx \
  --publisher "Your Company" \
  --private-key ./keys/pub_xxxxxxxxxxxx.priv.pem \
  --locked --seal-scripts --requires-license

# 3. Issue an offline license token
pnpm --filter @erp/server package:license -- \
  --app service_desk \
  --licensee "Customer Co." \
  --key-id pub_xxxxxxxxxxxx \
  --private-key ./keys/pub_xxxxxxxxxxxx.priv.pem \
  --expires-at 2027-12-31T23:59:59.000Z \
  --max-companies 5 \
  --out customer-license.json
```
