# Milestone Brief: M5b — Data Engine SDK & Transactional Lifecycle Hooks

- **Status:** Approved by CTO/Orchestrator on 2026-11-26
- **Prerequisites:** `M5a` (`684104f`) accepted and CI green
- **Scenario Prefix:** `T` (`T17`–`T28`)

---

## Goal

Connect the QuickJS sandbox built in `M5a` to the live Data Engine (`RecordService` / `QueryService` / `PermissionService`) so scripts can read and mutate records synchronously inside a single PostgreSQL transaction, and wire model lifecycle hooks (`before_create`, `after_create`, `before_update`, `after_update`, `before_delete`, `after_delete`) into the Data API routes.

---

## Locked M5b Decisions

1. **In-sandbox `db` SDK (`SharedArrayBuffer` + `Atomics.wait`):**
   - `db.get(app, model, id)`
   - `db.getMany(app, model, ids)` (array of UUIDs, capped at 100)
   - `db.query(app, model, options)` (`{ filter?, sort?, limit?, offset?, fields? }`)
   - `db.create(app, model, data)`
   - `db.update(app, model, id, data)`
   - `db.delete(app, model, id)`
   - `db` object is frozen with `Object.freeze`; structured host errors (`__HOST_ERR__:<json>`) preserve `errorCode`, `errorMessage`, and `fieldErrors` across the QuickJS boundary.
2. **Permissions & Company Isolation (Zero Privilege Escalation):**
   - Every `db.*` call checks `PermissionService(trx).assertPermission(actor, targetRuntime.modelId, action)` for the invoking `actor`, and enforces `companyId` via `QueryService` / `RecordService` (`NO_COMPANY_ACCESS` if company-scoped and `!companyId`).
3. **Transactional Lifecycle Hooks (`ScriptDispatcher`):**
   - Fast path: when no enabled scripts exist for `(runtime.modelId, beforeTrigger | afterTrigger)` and no `trx` is already open, delegate directly to `RecordService`.
   - When hooks exist, run inside `this.db.transaction()` (or reuse passed `trx` for recursive `db.create`/`db.update`/`db.delete` calls).
   - Enabled hooks run sequentially ordered by `name ASC`.
   - `before_create` / `before_update` may return a plain object to override/enrich payload fields, but system fields (`id`, `companyId`, `company_id`, `createdAt`, `created_at`, `updatedAt`, `updated_at`, `createdBy`, `created_by`, `updatedBy`, `updated_by`) are blocked.
   - Any non-`"ok"` status (`aborted`, `error`, `timeout`, `memory_limit`) in `before_*` or `after_*` throws `ScriptError` and rolls back the entire transaction.
   - Script execution logs (`_sys_script_logs`) are persisted on the outer `this.db` in `finally` so failed/aborted hook logs survive transaction rollback.
4. **Safety Rails & Budgets:**
   - `DEFAULT_MAX_RECURSION_DEPTH = 10` (`SCRIPT_RECURSION_LIMIT`)
   - `DEFAULT_MAX_HOOKS_PER_REQUEST = 20` (`SCRIPT_HOOK_BUDGET_EXCEEDED`)
   - `DEFAULT_MAX_DB_CALLS = 50` (`SCRIPT_DB_LIMIT`)
5. **Architecture Rule `C38`:**
   - `sdk-handlers.ts` and `dispatcher.ts` never touch dynamic `a_*` / `m_*` tables directly; all record access goes through `RecordService` and `QueryService`.

---

## Acceptance Checklist (`T17`–`T28`)

- `T17`: `before_create` enriches/overrides payload fields; attempting to override system fields is rejected.
- `T18`: `before_create` `abort(code, message, fieldErrors)` rolls back transaction and preserves script execution log.
- `T19`: Multiple `before_create` hooks execute sequentially in alphabetical `name ASC` order.
- `T20`: `before_update` receives `ctx.record` and `ctx.previous` and can mutate update fields.
- `T21`: `after_create` uses `db.create` to create a secondary record atomically in the same transaction.
- `T22`: `after_create` / `after_update` failure or `abort()` rolls back both the primary and secondary records while preserving error logs.
- `T23`: `before_delete` and `after_delete` hooks execute with `ctx.previous` / `ctx.record` and roll back on failure.
- `T24`: `db.get`, `db.getMany`, and `db.query` work synchronously inside QuickJS with filter/sort/limit/offset/fields.
- `T25`: `db.*` enforces invoking user's permissions (`PERMISSION_DENIED`) and company isolation (`RECORD_NOT_FOUND` across companies).
- `T26`: Recursive hook chain exceeding `maxDepth` (10) fails with `SCRIPT_RECURSION_LIMIT` and rolls back.
- `T27`: Script exceeding `maxDbCalls` (50) fails with `SCRIPT_DB_LIMIT` and rolls back.
- `T28`: Request exceeding `maxHooks` (20) fails with `SCRIPT_HOOK_BUDGET_EXCEEDED`, and disabled scripts are skipped.
