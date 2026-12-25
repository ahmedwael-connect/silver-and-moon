---
name: silver-and-moon
description: Author, review, and validate Silver & Moon v2.4.0 (with v2.3.0 and v2.2.0 support) Scripting v2/v3/LunarScript v4 (env.* Fluent ORM, rel/lines/calc/chatter/workflow/pdf/excel, settings.get), no-code formula & uiConditions (incl. O2M rollups), rich statButtons, multi-track statusbar-only workflows, app-scoped defaultDashboardName, sandboxed customViews, dynamic UI overrides, formatVersion 1 & 2 .smapp packages, and exploded app folders with local schema + QuickJS compiler validation.
---

# Silver & Moon `v2.4.0` Platform Skill (incl. `v2.3.0` & `v2.2.0`)

Use this skill whenever you write **Silver & Moon Scripting v2 / Fluent ORM v3** code (hooks, actions, wizards, scheduled jobs, `on_load` / `field_change`, `library` modules) or author **`.smapp` (`formatVersion: 1` or `2`)** packages and **exploded app folders** (`manifest.json` + `scripts/*.ts`).

---

## Core Platform Invariants (Never Violate)

1. **Exact `Decimal` strings for money & precision math:**
   - `decimal` fields are always stored and passed as strings (e.g. `"19.9900"`), **never** JavaScript `number` floats.
   - Inside scripts, use `new Decimal(value)` (or `Decimal.sum(...)`) and convert back with `.toString()` or `.toFixed(scale, mode)` when writing to `decimal` fields.
2. **Pure UTC `YYYY-MM-DD` calendar dates:**
   - `date` fields are always `"YYYY-MM-DD"` strings. Never construct raw `new Date()` for calendar math (avoids local timezone drift).
   - Use the `date` SDK global: `date.today()`, `date.addDays(str, days)`, `date.addMonths(str, months)`, `date.diffDays(a, b)`.
3. **Synchronous QuickJS sandbox (no `async`/`await`):**
   - All SDK calls (`env.*`, `db.*`, `settings.get`, `seq.next`, `notify.*`, `jobs.enqueue`, `secrets.get`, `http.fetch`) are **synchronous** inside the QuickJS worker via the host bridge.
   - Never use `async`/`await`, `eval()`, `Function()`, `require()`, `process`, `Deno`, `Bun`, `__proto__`, `WebAssembly`, `SharedArrayBuffer`, `Atomics`, `Worker`, `constructor.constructor`, or external `import` statements.
   - Only same-app `import { ... } from "lib:<name>"` is permitted (max depth `5`, no cycles).
4. **Model scope & Multi-company RLS:**
   - Models have `scope: "company"` (isolated per company via `company_id` + Postgres `FORCE ROW LEVEL SECURITY`) or `scope: "shared"` (global across companies).
   - All `env.*` and `db.*` calls are permission-checked and company-scoped automatically. Cross-company `many_to_one` relations from `company` -> `company` are protected by composite FKs; `shared` models cannot hold FKs to `company` models.
5. **Topological `.smapp` dependencies, compatibility & RBAC:**
   - Declare cross-app dependencies in `manifest.depends` (e.g. `["contacts"]`) and/or `manifest.dependencies` (`[{ appApiName, modelApiNames }]`) so installers, App Gallery, and `validate-smapp.mjs` order installs before dependents.
   - Set `formatVersion: 2` and `manifest.sdkVersion: "2.0"` for new `v2.2.0` apps (`formatVersion: 1` remains supported via M24 auto-migration).
   - Ship explicit `permissions` matrices per role (`admin`, `manager`, `user`, or custom roles) and `allowedRoles` on workflows, actions, wizards, and dashboards.
6. **Lunar Workbench `v2.2.0` Package & UI Capabilities:**
   - **Composite `displayTemplate`:** Use `model.settings.displayTemplate` (e.g., `"{order_number} — {title}"`) for readable labels across pickers, headers, and links.
   - **First-class `image` & `file` fields:** Use `type: "image"` (`config.shape: "square" | "circle"`) and `type: "file"` for record attachments stored directly on fields.
   - **Smart Stat Buttons (`statButtons`):** Override linked child record counters via `model.settings.statButtons` (`appApiName`, `modelApiName`, `filterFieldApiName`, `label`, `icon`, `hidden`, `position`).
   - **Modern Widgets & Colored Select Options:** `currency` (ISO 4217 `currencyCode`), `percentage`, `rating`, `progress`, `switch`, and colored `pills`/`badge` select options (`default | success | warning | info | destructive | secondary`).
   - **Packaged Shared `savedViews`:** Export shared (`scope === "company"`) saved views in `savedViews[]`; installers upsert them idempotently without modifying personal or role views.
   - **1-Hop Dot-Path Filters & Print Templates:** Filter across `many_to_one` fields (e.g., `customer_id.name`) and render 1-hop related fields inside Mustache print templates (`{{customer_id.full_name}}`).
   - **Analytics, Views, Studio & Excel:** Group-By subtotals, 2D Pivot matrix, split preview, Kanban/Calendar overhaul, spreadsheet Edit Grid, Visual Form Studio (`displayStyle`), Visual Workflow Pipeline Editor, and native Excel (`.xlsx`) import/export with column mapping & upsert-by-key.
7. **Builder Studio & LunarScript v4 (`v2.3.0`) Capabilities:**
   - **Pinned App Dock Defaults:** Set `manifest.iconConfig.pinned: true` on preset or upload icons to pin starter apps to the home dock by default.
   - **Split-Screen Builder Studio, O2M Wizard & ER Diagram:** Dual-pane schema/script editing, one-step `many_to_one` + `one_to_many` relation creation, readonly sequence fields (`config.sequenceReadonly`), and interactive ER Diagram visualization.
   - **No-Code Formulas (`config.formula`) & Conditional UI (`config.uiConditions`):** Server-evaluated formula fields (lowercase functions like `round(a * b, 2)`, topological order, cycle-checked, readonly) and `FilterNode` conditional rules (`visibleWhen`, `readonlyWhen`, `requiredWhen`) using `FILTER_OPERATORS` (`eq`, `ne`, `in`, `nin`, `isnull`, `gt`, `gte`, `lt`, `lte`, `contains`, `startswith`, `endswith`).
   - **LunarScript v4 Ergonomic Globals & Document Generation:** First-class `rel()`, `lines()`, `relOf()`, decimal-safe `calc.*` (`sum`, `avg`, `min`, `max`, `pct`, `round`, `money`), `chatter.*` (`note`, `log`, `activity`, `schedule`), `workflow.*` (`go`, `transition`), chainable `ui.*` (`ui.toast(...).refresh()`), `pdf.render()`, and `excel.export()`.
   - **Visual Script Studio & Debugger:** Side-by-side Monaco editor, live type-checking, dry-run execution, and trace output.
8. **Smart Buttons, Rollups, App Dashboards & Custom Views (`v2.4.0`) Capabilities:**
   - **Rich Smart Stat Buttons (`M50`):** `model.settings.statButtons[]` supports `metric` (`count | sum | avg | min | max`), `metricField`, `metricFormat` (`integer | decimal | currency | percent`), `accent` (`default | primary | emerald | amber | rose | violet`), `domain` (`FilterNode`), `visibleWhen`, `hideWhenZero`, and `openSingleDirectly`.
   - **Multi-Track Statusbar-Only Workflows (`M51`):** Multiple independent workflows per model keyed by `(modelApiName, fieldApiName)` with `showInForm: false` so statusbars drive transitions cleanly without duplicating raw select inputs.
   - **Cross-Line O2M Rollup Formulas (`M52`):** `countLines(o2m_field)`, `sumLines(o2m_field, col)`, `avgLines`, `minLines`, and `maxLines` inside `config.formula`, validated against `one_to_many` relations with automatic dependency propagation.
   - **App-Scoped Default Dashboards (`M53`):** `manifest.defaultDashboardName` referencing a dashboard declared in `dashboards[]`.
   - **Sandboxed Custom Views (`M54`–`M55`):** Full-screen (`fullScreen: true`) or embedded `customViews[]` (`sourceHtml`, `sourceCss`, `sourceTs`, `allowedRoles`) rendered in a hardened iframe sandbox powered by the typed `window.sm` bridge.

---

## Reference Routing Table

| Task                                                                                                                                                                                                     | Read This Reference                                                      |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Writing hooks, actions, wizards, `on_load`, `field_change`, `library` modules, `db.*`, `Decimal`, `date.*`, `ui.*`, `http.fetch`, `secrets.get`, `ctx.runtime`                                           | [references/scripting-v2.md](references/scripting-v2.md)                 |
| Writing Fluent ORM v3 (`env.<app>.<model>`, `env.current.*`, `.where()`, `.include()`, `.upsert()`, `.logNote()`, `.scheduleActivity()`, `.transition()`), `settings.get()`, and M24 compatibility shims | [references/scripting-v3-orm.md](references/scripting-v3-orm.md)         |
| Authoring or editing `.smapp` (`formatVersion` 1 & 2) or exploded app folders (`manifest`, `menus`, `settingDefinitions`, `activityTypes`, `formLocation`, dynamic `domain`, `formLayout`, workflows)    | [references/smapp-schema.md](references/smapp-schema.md)                 |
| Designing multi-app ERP suites, POS / Order-to-Cash, cross-app relations, RBAC matrices, and packaging/signing checklists                                                                                | [references/cookbook-pos-and-erp.md](references/cookbook-pos-and-erp.md) |

---

## Mandatory Validation Workflow

Before delivering or uploading any `.smapp` package or exploded app folder, **always** validate it locally with the repository validator (which checks `SmappPackageSchema` for `formatVersion` 1 & 2, exploded `manifest.json` + `scripts/*.ts` folders, cross-app dependency order, and compiles every embedded script including `lib:<name>` bundling, `env.*`, and `settings.get()`):

```bash
pnpm smapp:validate path/to/app.smapp
# or validate an exploded app folder:
pnpm smapp:validate path/to/my-app-folder/
# or validate multiple dependent packages together:
pnpm smapp:validate starter-apps/*.smapp
# or invoke directly:
node skills/silver-and-moon/scripts/validate-smapp.mjs path/to/app.smapp
```

Fix every schema error, forbidden construct, or unresolved `lib:<name>` import until the validator exits `0`.
