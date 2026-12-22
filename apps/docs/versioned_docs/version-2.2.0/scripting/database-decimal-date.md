---
id: database-decimal-date
title: Database, Decimal & Date SDK
sidebar_position: 3
---

# Database (`db`), `Decimal` & `date` SDK

## `db` (Synchronous, Permission-Checked & Company-Scoped)

All `db.*` methods take `(appApiName, modelApiName, ...)` as the first two arguments:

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

// Scripting v2 additions:
db.count(app: string, model: string, filter?: Record<string, unknown>): number
db.aggregate(app: string, model: string, options: {
  groupBy?: Array<{ field: string; dateBucket?: "day" | "month" | "year" }>;
  metrics: Array<{ fn: "count" | "sum" | "avg" | "min" | "max"; field?: string; alias: string }>;
  filter?: Record<string, unknown>;
}): { rows: Array<Record<string, unknown>>; totalGroups: number }
db.bulkUpdate(app: string, model: string, updates: Array<{ id: string; data: Record<string, unknown> }>): Array<Record<string, unknown>> // max 100
db.getLines(app: string, model: string, foreignKeyField: string, parentId: string, options?: {
  sort?: Array<{ field: string; dir: "asc" | "desc" }>;
  limit?: number;
  offset?: number;
  fields?: string[];
}): Array<Record<string, unknown>>
```

> **Note:** On models with an active workflow, `db.update` cannot directly mutate the workflow state field (`409 WORKFLOW_STATE_PROTECTED`); use workflow transitions instead.

## `Decimal` (Exact BigInt-Backed Arbitrary Precision)

Construct via `new Decimal(value)` (`string`, `number`, `bigint`, or `Decimal`):

```ts
const subtotal = new Decimal("199.95");
const tax = subtotal.mul("0.14").round(2, "HALF_UP");
const total = subtotal.add(tax).toFixed(2); // "227.94"
```

- **Arithmetic:** `.add(x)`, `.sub(x)`, `.mul(x)`, `.div(x, scale = 10, mode = "HALF_UP")`
- **Rounding & Sign:** `.round(scale = 0, mode = "HALF_UP")`, `.abs()`, `.neg()` (modes: `"HALF_UP"`, `"HALF_EVEN"`, `"UP"`, `"DOWN"`)
- **Comparisons:** `.cmp(x)` (`-1 | 0 | 1`), `.eq(x)`, `.gt(x)`, `.gte(x)`, `.lt(x)`, `.lte(x)`, `.isZero()`, `.isNegative()`, `.isPositive()`
- **Statics:** `Decimal.sum(values)`, `Decimal.min(values)`, `Decimal.max(values)`

## `date` (Pure UTC Calendar Math)

Never use `new Date()` for `YYYY-MM-DD` calendar dates. Use `date.*`:

- `date.today(): string` — Current UTC calendar date (`YYYY-MM-DD`)
- `date.addDays(dateStr: string, days: number): string`
- `date.addMonths(dateStr: string, months: number): string` (clamps month-end & leap years, e.g., `2026-01-31` + `1` → `2026-02-28`)
- `date.diffDays(a: string, b: string): number` (`a - b` in days)
