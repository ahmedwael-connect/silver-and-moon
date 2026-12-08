---
id: triggers-and-context
title: Triggers & Context (ctx)
sidebar_position: 2
---

# The 11 Script Triggers & `ctx`

Every script receives a global `ctx` object containing:

- `ctx.trigger`: active trigger name
- `ctx.user`: `{ id: string; roles: string[] } | null`
- `ctx.companyId`: `string | null`
- `ctx.now()`: deterministic ISO 8601 UTC timestamp string

## Trigger Matrix

| Trigger         | `modelApiName` | Extra `ctx` Properties                                                                                                           | Behavior & Capabilities                                                                                   |
| --------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `before_create` | Required       | `ctx.record`, `ctx.previous` (`null`), `ctx.dryRun`                                                                              | Return plain object to merge/override fields before insert                                                |
| `after_create`  | Required       | `ctx.record`, `ctx.previous` (`null`), `ctx.dryRun`                                                                              | Runs inside the same DB transaction after insert; supports `secrets.get` & `http.fetch`                   |
| `before_update` | Required       | `ctx.record`, `ctx.previous`, `ctx.dryRun`                                                                                       | Return plain object to merge/override fields before update                                                |
| `after_update`  | Required       | `ctx.record`, `ctx.previous`, `ctx.dryRun`                                                                                       | Runs inside the same DB transaction after update; supports `secrets.get` & `http.fetch`                   |
| `before_delete` | Required       | `ctx.record`, `ctx.previous`, `ctx.dryRun`                                                                                       | Guard/validate before delete; cannot mutate deleted record                                                |
| `after_delete`  | Required       | `ctx.record`, `ctx.previous`, `ctx.dryRun`                                                                                       | Post-delete cleanup inside transaction; supports `secrets.get` & `http.fetch`                             |
| `field_change`  | Required       | `ctx.app`, `ctx.model`, `ctx.field`, `ctx.record`, `ctx.recordId`                                                                | **Read-only** DB. Requires `watchFields`. Return plain object to update fields; supports `ui.*` overrides |
| `on_load`       | Required       | `ctx.app`, `ctx.model`, `ctx.record`, `ctx.recordId`                                                                             | **Read-only** DB. Runs when form opens; supports `ui.setOptions`, `ui.setDomain`, `ui.setFieldProps`      |
| `library`       | `null`         | N/A (imported module)                                                                                                            | Exports reusable functions/constants for same-app `import { ... } from "lib:<name>"`                      |
| `action`        | Optional       | Action: `ctx.app`, `ctx.model`, `ctx.action`, `ctx.record`, `ctx.confirmed`, `ctx.payload`. Wizard: `ctx.wizard`, `ctx.recordId` | Transactional; supports `ui.*`, `secrets.get`, `http.fetch`                                               |
| `scheduled`     | `null`         | `ctx.dryRun`, `ctx.payload`, `ctx.jobId`, `ctx.scheduledJobId`                                                                   | Runs in `JobWorker` transaction; supports `secrets.get`, `http.fetch`                                     |

## Error Handling with `abort()`

Use `abort(...)` to roll back the current transaction and return a structured `400` error to the user:

```ts
abort("Order total cannot be negative.");

// Or with field-level errors:
abort("VALIDATION_FAILED", "Check line quantities.", [
  { field: "quantity", code: "MIN_VALUE", message: "Quantity must be at least 1." },
]);
```
