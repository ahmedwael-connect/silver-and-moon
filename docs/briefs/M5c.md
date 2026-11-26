# Milestone Brief: M5c — Declarative Rules Engine

- **Status:** Approved by CTO/Orchestrator on 2026-11-26
- **Prerequisites:** `M5b` (`c58e665`) accepted and CI green
- **Scenario Prefixes:** `T` (`T29`–`T39`), `V` (`V47`–`V48`)

---

## Goal

Provide a zero-code declarative rules engine for the common 80% of business logic (`default`, `computed`, `on_change`, `validation`, and `ui_condition`) backed by a pure, dependency-free expression parser/evaluator in `@erp/shared` using `Decimal`, server-side persistence in `_sys_rules` (`009_declarative_rules.ts`), transactional evaluation in `ScriptDispatcher` before `before_*` scripts, `/catalog` exposure of `uiRules`, and live `hidden`/`readonly` evaluation in `RecordFormEditor`.

---

## Locked M5c Decisions

1. **Pure Shared Expression Engine (`packages/shared/src/expression.ts`):**
   - Zero `eval`, zero `Function`, zero external dependencies.
   - `parseExpression(source)` enforces max length `2000` and max AST depth `20`, throwing `ExpressionSyntaxError`.
   - Supports: numeric/string/boolean/null literals, field identifiers (`[a-z][a-z0-9_]*`), unary `!`/`-`/`+`, binary `*`/`/`/`+`/`-`/`<`/`<=`/`>`/`>=`/`==`/`!=`/`&&`/`||` (short-circuiting), ternary `cond ? a : b`, parentheses `(...)`, and safe built-ins (`round`, `abs`, `min`, `max`, `coalesce`, `isEmpty`, `concat`, `lower`, `upper`, `len`).
   - All numeric arithmetic and numeric comparisons use `Decimal` (`packages/shared/src/decimal.ts`), returning canonical decimal strings for numeric results.
   - `topologicalSortRules` uses deterministic topological sort (alphabetical tie-breaking by `name`), throwing `RuleCycleError` on cycles.
2. **Rule Kinds & Contracts (`packages/shared/src/rules.ts`):**
   - `RULE_KINDS = ["default", "computed", "on_change", "validation", "ui_condition"] as const`
   - `UI_RULE_EFFECTS = ["hidden", "readonly"] as const`
   - Error codes in `packages/shared/src/errors.ts` + EN/AR i18n: `RULE_NOT_FOUND`, `RULE_NAME_TAKEN`, `RULE_EXPRESSION_INVALID`, `RULE_CYCLE_DETECTED`, `RULE_VALIDATION_FAILED`.
3. **Storage & Admin API (`009_declarative_rules.ts`, `/meta/rules`):**
   - `_sys_rules` table with unique `(model_id, name)` and index `(model_id, kind)`.
   - `/meta/rules` (`GET`, `POST`, `GET /:ruleId`, `PATCH /:ruleId`, `DELETE /:ruleId`) behind `adminPreHandlers`, validating expression syntax, active model field references (blocking system fields), topological acyclicity for enabled `computed`/`on_change` rules, and `baseRevision` concurrency (`409 PLAN_STALE`).
4. **Server Evaluation & `ScriptDispatcher` Integration:**
   - Fast path in `ScriptDispatcher` checks BOTH enabled `_sys_scripts` AND enabled `_sys_rules` on `runtime.modelId`.
   - Inside `trx`, `evaluateModelRules` runs BEFORE `before_*` scripts:
     - Phase 1 (`default` on `create` only when target field is `undefined`).
     - Phase 2 (`computed` + `on_change` in topological order, respecting `conditionExpr` and `watchField` change detection).
     - Phase 3 (`validation` against updated record; throws `DataError("VALIDATION_FAILED", ...)` with `RULE_VALIDATION_FAILED` details before spawning any QuickJS worker).
5. **Runtime Catalog & Live Form UI Conditions:**
   - `CatalogService.getCatalog` aggregates enabled `ui_condition` rules per model via `json_agg` subquery in `_sys_models` (preserving `<= 4` SQL queries for `K10`, exposing zero internal IDs).
   - `RecordFormEditor` evaluates `model.uiRules` via `watch()` and `evaluateFormUiRules`, hiding `hiddenFields` and disabling/marking read-only `readonlyFields`.

---

## Acceptance Checklist (`T29`–`T39`, `V47`–`V48`)

- `T29`: Admin `/meta/rules` CRUD, syntax validation (`RULE_EXPRESSION_INVALID`), unknown/system field rejection, `baseRevision` conflict (`409 PLAN_STALE`), and cycle detection (`RULE_CYCLE_DETECTED`).
- `T30`: `default` rule sets missing field on `create` only, does not overwrite explicit value, and does not run on `update`.
- `T31`: `computed` rule calculates with `Decimal` precision on `create` and `update` (e.g. `round(qty * unit_price, 2)`).
- `T32`: Chained `computed` rules execute in topological dependency order regardless of alphabetical `name` order.
- `T33`: `on_change` rule fires on `create` when `watchField` is provided and on `update` only when `watchField` actually changes (respecting `conditionExpr`).
- `T34`: `validation` rule rejects invalid create/update with `400 VALIDATION_FAILED` + `RULE_VALIDATION_FAILED` field details, and allows valid values.
- `T35`: Rule evaluation runs before `before_*` scripts (`before_create`/`before_update` sees computed & default values; failing `validation` rule skips QuickJS worker).
- `T36`: `ui_condition` rules appear in `GET /catalog` (`uiRules`) without internal IDs and keep catalog SQL query count `<= 4` (`K10`).
- `T37`: Disabled rules are skipped during evaluation and excluded from `/catalog` `uiRules`.
- `T38`: Expression engine safety limits (max length `2000`, max AST depth `20`, division by zero, unknown function).
- `T39`: E2E live `hidden` and `readonly` UI conditions in Record Form + `@axe-core/playwright` 0 violations.
- `V47`: Pure web unit tests for `evaluateExpression` / `parseExpression` / `topologicalSortRules`.
- `V48`: Pure web unit tests for `evaluateFormUiRules` (type coercion, `hiddenFields`, `readonlyFields`, graceful handling of partial/invalid typing).
