---
name: silver-and-moon
description: Author, review, and validate Silver & Moon v1.5.0 Scripting v2 hooks, reusable libraries, dynamic UI overrides, and complete formatVersion 1 .smapp ERP application packages (POS, Order-to-Cash, multi-app suites) with local schema + QuickJS compiler validation.
---

# Silver & Moon `v1.5.0` Platform Skill

Use this skill whenever you write **Silver & Moon Scripting v2** code (hooks, actions, wizards, scheduled jobs, `on_load` / `field_change`, `library` modules) or author **`.smapp` (`formatVersion: 1`)** application packages.

---

## Core Platform Invariants (Never Violate)

1. **Exact `Decimal` strings for money & precision math:**
   - `decimal` fields are always stored and passed as strings (e.g. `"19.9900"`), **never** JavaScript `number` floats.
   - Inside scripts, use `new Decimal(value)` (or `Decimal.sum(...)`) and convert back with `.toString()` or `.toFixed(scale, mode)` when writing to `decimal` fields.
2. **Pure UTC `YYYY-MM-DD` calendar dates:**
   - `date` fields are always `"YYYY-MM-DD"` strings. Never construct raw `new Date()` for calendar math (avoids local timezone drift).
   - Use the `date` SDK global: `date.today()`, `date.addDays(str, days)`, `date.addMonths(str, months)`, `date.diffDays(a, b)`.
3. **Synchronous QuickJS sandbox (no `async`/`await`):**
   - All SDK calls (`db.*`, `seq.next`, `notify.*`, `jobs.enqueue`, `secrets.get`, `http.fetch`) are **synchronous** inside the QuickJS worker via the host bridge.
   - Never use `async`/`await`, `eval()`, `Function()`, `require()`, `process`, `Deno`, `Bun`, `__proto__`, `WebAssembly`, `SharedArrayBuffer`, `Atomics`, `Worker`, `constructor.constructor`, or external `import` statements.
   - Only same-app `import { ... } from "lib:<name>"` is permitted (max depth `5`, no cycles).
4. **Model scope & Multi-company RLS:**
   - Models have `scope: "company"` (isolated per company via `company_id` + Postgres `FORCE ROW LEVEL SECURITY`) or `scope: "shared"` (global across companies).
   - All `db.*` calls are permission-checked and company-scoped automatically. Cross-company `many_to_one` relations from `company` -> `company` are protected by composite FKs; `shared` models cannot hold FKs to `company` models.
5. **Topological `.smapp` dependencies & RBAC:**
   - Declare cross-app model dependencies in `manifest.dependencies` (`[{ appApiName, modelApiNames }]`) so installers and `validate-smapp.mjs` install dependencies before dependents.
   - Ship explicit `permissions` matrices per role (`admin`, `manager`, `user`, or custom roles) and `allowedRoles` on workflows, actions, wizards, and dashboards.

---

## Reference Routing Table

| Task                                                                                                                                                                                         | Read This Reference                                                      |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Writing hooks, actions, wizards, `on_load`, `field_change`, `library` modules, `db.*`, `Decimal`, `date.*`, `ui.*`, `http.fetch`, `secrets.get`                                              | [references/scripting-v2.md](references/scripting-v2.md)                 |
| Authoring or editing `.smapp` JSON (`manifest`, `iconConfig`, 10 field types, `one_to_many`/`many_to_many`, widgets, `formLayout`, rules, workflows, print templates, dashboards, schedules) | [references/smapp-schema.md](references/smapp-schema.md)                 |
| Designing multi-app ERP suites, POS / Order-to-Cash, cross-app relations, RBAC matrices, and packaging/signing checklists                                                                    | [references/cookbook-pos-and-erp.md](references/cookbook-pos-and-erp.md) |

---

## Mandatory Validation Workflow

Before delivering or uploading any `.smapp` package, **always** validate it locally with the repository validator (which checks `SmappPackageSchema`, cross-app dependency order, and compiles every embedded script including `lib:<name>` bundling):

```bash
pnpm smapp:validate path/to/app.smapp
# or validate multiple dependent packages together:
pnpm smapp:validate starter-apps/*.smapp
# or invoke directly:
node skills/silver-and-moon/scripts/validate-smapp.mjs path/to/app.smapp
```

Fix every schema error, forbidden construct, or unresolved `lib:<name>` import until the validator exits `0`.
