# Silver & Moon Fluent ORM v3 (`env.*`), Settings & Compatibility (`v2.0.0`)

Verified against `packages/shared/src/compat.ts`, `apps/server/src/scripting/typegen.ts`, `worker.ts`, `sdk-handlers.ts`, and `data/relations.ts`.

---

## 1. Fluent ORM v3 (`env.*`)

In `v2.0.0` (`sdkVersion: "2.0"`), scripts have access to the frozen `env` global alongside the legacy `db.*` SDK. Every call is synchronous inside QuickJS, permission-checked, and automatically company-scoped.

### Entry Points

- `env.<appApiName>.<modelApiName>` — access any model in any installed app (e.g. `env.sales.sales_order`).
- `env.current.<modelApiName>` — access a model in the **current app** (e.g. `env.current.pos_order`).
- `env.model(modelApiName)` — dynamic lookup in the current app when the model name is in a variable.

---

## 2. Query Builder (`OrmQueryBuilder<TModel>`)

All query builder methods are **immutable** (chaining returns a new builder) and execute when a terminal method is called:

```ts
const unpaidOrders = env.sales.sales_order
  .where({ status: "confirmed", total: { gte: "100.00" } })
  .orWhere({ priority: "urgent" })
  .include("customer", "lines")
  .orderBy("order_date", "desc")
  .select("id", "order_number", "total", "customer", "lines")
  .limit(50)
  .offset(0)
  .all();
```

### Shorthand Filter Operators

Pass plain values for equality, or operator objects for comparisons:

- `eq`, `neq`, `gt`, `gte`, `lt`, `lte` (`Decimal`-safe for `decimal` fields; pass strings like `"100.00"`)
- `in`, `notIn` (arrays of values)
- `contains`, `startsWith` (string matching)
- `isNull` (`true` or `false`)

### Include Hydration (`include(...relationFields)`)

- Batches `many_to_one`, `one_to_many`, and `many_to_many` relations with zero N+1 queries.
- Enforces target model `read` permissions, company scope, and Postgres RLS.
- Hard limits: max `5` include fields per query (`ORM_MAX_INCLUDE_FIELDS = 5`), max `200` hydrated children per parent (`MAX_HYDRATED_CHILDREN = 200`).

### Terminal Read & Aggregate Methods

- `.all(): TModel[]`
- `.first(): TModel | null`
- `.find(id: string): TModel | null`
- `.findMany(ids: string[]): TModel[]`
- `.count(): number`
- `.exists(): boolean`
- `.sum(field): string | number | null`
- `.avg(field): string | number | null`
- `.min(field): string | number | null`
- `.max(field): string | number | null`

### Bulk Update

- `.updateWhere(patch: Partial<TModel>): TModel[]` — updates all records matching the builder's filter inside the active transaction (blocked in read-only triggers `on_load` and `field_change`).

---

## 3. Model Handle Mutations, Chatter & Workflows (`OrmModelHandle<TModel>`)

`OrmModelHandle` extends `OrmQueryBuilder` with write & lifecycle methods (blocked in read-only `on_load` / `field_change`):

- `.create(data: Partial<TModel>): TModel`
- `.update(id: string, data: Partial<TModel>): TModel`
- `.delete(id: string): void`
- `.upsert(match: Partial<TModel>, data: Partial<TModel>): TModel` — finds by `match` and updates if found, otherwise creates `{ ...match, ...data }`.
- `.logNote(id: string, body: string): Record<string, unknown>` — posts an internal note to the record's Chatter thread.
- `.scheduleActivity(id: string, input: { activityTypeName?: string; summary: string; note?: string; dueDate?: string; assignedToUserId?: string }): Record<string, unknown>` — schedules an activity on the record.
- `.transition(id: string, transitionName: string): TModel` — executes a named workflow transition (respecting `guardExpr`, `allowedRoles`, and transition scripts) inside the current transaction.

---

## 4. App Settings (`settings.get`)

Apps can declare `settingDefinitions` (`menus` / `app_settings` in M21) and read typed values at runtime:

```ts
const taxRate = settings.get("default_tax_rate") ?? "0.14";
const modelPrefix = settings.get("number_prefix", "sales_order");
```

- `settings.get(key: string, modelSlug?: string): unknown`
- Reads the active company's override if set, falling back to `settingDefinition.defaultValue`.

---

## 5. Runtime Metadata & Version Compatibility (`ctx.runtime` / M24)

Every script receives frozen runtime metadata on `ctx.runtime`:

```ts
ctx.runtime = {
  sdkVersion: "1.0" | "1.5" | "2.0",
  platformVersion: "2.0.0",
};
```

- **Zero-Rewrite Compatibility:** Apps targeting `sdkVersion: "1.0"` or `"1.5"` automatically receive compatibility shims (such as `db.find` alias and plain-object hook return auto-wrapping) without code rewrites, while emitting non-blocking `_sys_compat_notices` telemetry when legacy patterns are used.
- New `v2.0.0` apps should declare `"sdkVersion": "2.0"` and `"formatVersion": 2` in their manifest.
