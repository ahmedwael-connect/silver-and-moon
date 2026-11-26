# Milestone Brief: M6a — UI Effect Protocol & Custom Action Buttons

- **Status:** Approved by CTO/Orchestrator on 2026-11-26
- **Prerequisites:** `M5c` (`b3a955d`) accepted and CI green
- **Scenario Prefixes:** `M` (`M01`–`M12`), `V` (`V49`–`V50`)

---

## Goal

Provide a server-driven UI effect protocol (`toast`, `navigate`, `refresh`, `highlightField`, `confirm`) and custom action buttons bound to `trigger = "action"` scripts (`_sys_actions`, `/meta/actions`, `/data/:app/:model/actions/:actionName`, `/data/:app/:model/:id/actions/:actionName`), exposed via `/catalog` without internal IDs, and executed by a generic `ActionBar` + `effect-runner` in `RecordFormEditor` and `RecordListPage`.

---

## Locked M6a Decisions

1. **Shared UI Effect & Action Contracts (`packages/shared/src/actions.ts`):**
   - `UI_EFFECT_TYPES = ["toast", "navigate", "refresh", "highlightField", "confirm"] as const`
   - `ACTION_PLACEMENTS = ["form", "list", "both"] as const`
   - `ACTION_VARIANTS = ["default", "secondary", "destructive"] as const`
   - `ACTION_PERMISSIONS = ["read", "create", "update", "delete"] as const`
   - `isSafeRelativeAppPath(path)`: must start with `/` and NOT `//`, must not contain `\` or control characters or scheme-like `:` before the first `/`.
   - `UiEffectSchema` discriminated union on `type`; `ActionDtoSchema`, `CatalogActionSchema` (zero internal IDs), `CreateActionInputSchema`, `UpdateActionInputSchema`, `ActionExecuteInputSchema`, `ActionExecuteResponseSchema`.
   - `CatalogModelSchema` includes optional `actions?: CatalogAction[]`.
   - Error codes: `ACTION_NOT_FOUND`, `ACTION_NAME_TAKEN` (with EN/AR i18n parity).
2. **Storage & Admin API (`010_actions.ts`, `/meta/actions`):**
   - `_sys_actions` table with unique `(model_id, name)` and index `(model_id, position, name)`.
   - `/meta/actions` (`GET`, `POST`, `GET /:actionId`, `PATCH /:actionId`, `DELETE /:actionId`) behind `adminPreHandlers`, validating `scriptId` exists, belongs to `appId`, and has `trigger === "action"`, validating `visibilityExpr` active field refs via `parseExpression`, and enforcing `baseRevision` concurrency (`409 PLAN_STALE`).
3. **In-Sandbox `ui` Helper & Action Executor (`compiler.ts`, `worker.ts`, `executor.ts`):**
   - Pass `ui` as the 6th parameter to `__sm_script_entry(ctx, Decimal, log, abort, db, ui)` (keeping all M5a/M5b scripts 100% compatible).
   - Frozen `ui` helper inside QuickJS (`ui.toast`, `ui.navigate`, `ui.refresh`, `ui.highlightField`, `ui.confirm`), capped at `20` effects per run; `ui.navigate(path)` validates relative path and throws on unsafe paths.
   - `ActionExecutor` runs inside `db.transaction()` with `ScriptDispatcher` / `createSdkHostHandlers` (`maxDepth=10`, `maxHooks=20`, `maxDbCalls=50`), enforces placement, `requiredPermission`, `allowedRoles`, and `companyId`, passes `ctx.record`, `ctx.confirmed`, `ctx.payload`, rolls back on non-ok script status while flushing `_sys_script_logs` in `finally`, and accesses dynamic tables strictly via `QueryService` / `RecordService` (`C38`).
   - `CatalogService.getCatalog` aggregates enabled `_sys_actions` in `_sys_models` via `json_agg` subquery (`K10` `<= 4` SQL queries), filtering by `requiredPermission` & `allowedRoles` in memory and stripping internal IDs.
4. **Generic Web Effect Runner & `ActionBar` (`apps/web`):**
   - `apps/web/src/lib/api/actions.ts` (`executeModelAction`, `executeRecordAction`).
   - `apps/web/src/features/actions/effect-runner.ts` (`isSafeRelativePath`, `evaluateActionVisibility`, `executeUiEffects`).
   - `apps/web/src/features/actions/ActionBar.tsx` mounted in `RecordFormEditor` (with live `watch()` values, `refresh` query invalidation/refetch, `highlightField` ring + inline message, Radix confirmation dialog for declarative `confirmTitle`/`confirmMessage` and dynamic server `confirm` effect re-submit with `{ confirmed: true }`) and `RecordListPage` (with `refresh` list query invalidation).

---

## Acceptance Checklist (`M01`–`M12`, `V49`–`V50`)

- `M01`: Admin `/meta/actions` CRUD, `scriptId` validation (`trigger === "action"` and same `appId`), `visibilityExpr` validation, duplicate name (`ACTION_NAME_TAKEN`), and `baseRevision` conflict (`409 PLAN_STALE`).
- `M02`: Catalog exposes permitted `actions` without internal IDs, respects `requiredPermission` and `allowedRoles` (admin sees all enabled), and preserves `K10` (`<= 4` SQL queries).
- `M03`: Record action execution mutates record via `db.update` inside transaction, returns updated `data`, `result`, and `uiEffects`, and records `_sys_script_logs`.
- `M04`: Model/list action execution (`POST /data/:app/:model/actions/:actionName`) runs without `recordId` (`ctx.record === null`), returns `data: null`, `result`, and `uiEffects`.
- `M05`: Placement enforcement (`form` action on list endpoint -> `400 INVALID_INPUT`; `list` action on record endpoint -> `400 INVALID_INPUT`; `both` works on either).
- `M06`: Permission, role (`allowedRoles`), and cross-company isolation (`404 RECORD_NOT_FOUND`) enforcement on action execution.
- `M07`: Transactional rollback on `abort()` / script error (all `db.*` writes rolled back, `_sys_script_logs` still flushed).
- `M08`: `confirm` flow (`ctx.confirmed` false -> `ui.confirm` effect -> re-submit with `{ confirmed: true }` -> performs mutation).
- `M09`: `ui.navigate` unsafe path rejection inside QuickJS (`javascript:`, `https://`, `//evil.com`, `\`) and `20` effect cap.
- `M10`: Disabled action returns `404 ACTION_NOT_FOUND` and is excluded from `/catalog`.
- `M11`: E2E form custom action button with declarative/dynamic confirmation, `toast`, `highlightField`, and `refresh` + `@axe-core/playwright` 0 violations.
- `M12`: E2E list custom action button + `navigate` effect + `@axe-core/playwright` 0 violations.
- `V49`: Pure web unit tests for `isSafeRelativePath` and `evaluateActionVisibility`.
- `V50`: Pure web unit tests for `executeUiEffects` (toast, safe/unsafe navigate, refresh, highlightField, confirm).
