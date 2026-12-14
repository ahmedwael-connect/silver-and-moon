---
sidebar_position: 7
title: Fluent ORM v3 (env.*)
---

# Fluent ORM v3 (`env.*`, `M23`)

In Silver & Moon `v2.0.0`, every script has access to the frozen **`env`** global — a fluent, chainable, synchronous ORM built on top of the permission-checked Data Engine and QuickJS host bridge.

## Entry Points

- `env.<appApiName>.<modelApiName>` — access any model in any installed app (e.g. `env.sales.sales_order`).
- `env.current.<modelApiName>` — access a model in the **current app** (e.g. `env.current.pos_order`).
- `env.model(modelApiName)` — dynamic model lookup in the current app.

## Chainable Queries (`OrmQueryBuilder`)

Query builders are immutable; each method returns a new builder:

```ts
const highValue = env.sales.sales_order
  .where({ status: "confirmed", total: { gte: "500.00" } })
  .orWhere({ priority: "urgent" })
  .include("customer", "lines")
  .orderBy("order_date", "desc")
  .select("id", "order_number", "total", "customer", "lines")
  .limit(50)
  .offset(0)
  .all();
```

### Shorthand Filter Operators

- `eq`, `neq`, `gt`, `gte`, `lt`, `lte` (`Decimal`-safe for `decimal` fields)
- `in`, `notIn`
- `contains`, `startsWith`
- `isNull` (`true` / `false`)

### Batched `.include()` Hydration

`.include(...relationFields)` hydrates `many_to_one`, `one_to_many`, and `many_to_many` relations with zero N+1 queries while enforcing target `read` permissions, company scope, and RLS (max `5` include fields per query, max `200` hydrated children per parent).

### Terminal Methods

- **Reads:** `.all()`, `.first()`, `.find(id)`, `.findMany(ids)`, `.count()`, `.exists()`
- **Aggregates:** `.sum(field)`, `.avg(field)`, `.min(field)`, `.max(field)`
- **Bulk Update:** `.updateWhere(patch)` (transactional; blocked in read-only `on_load` / `field_change`)

## Mutations, Chatter & Workflows (`OrmModelHandle`)

- `.create(data)` / `.update(id, data)` / `.delete(id)`
- `.upsert(match, data)` — updates matching record if found, otherwise creates `{ ...match, ...data }`.
- `.logNote(id, body)` — posts an internal note to the record's Chatter thread.
- `.scheduleActivity(id, { activityTypeName?, summary, note?, dueDate?, assignedToUserId? })` — schedules a Chatter activity.
- `.transition(id, transitionName)` — runs a workflow transition (`guardExpr`, `allowedRoles`, and transition script) inside the active transaction.
