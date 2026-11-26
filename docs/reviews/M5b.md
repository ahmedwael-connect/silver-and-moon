# Review of M5b — Data Engine SDK & Transactional Lifecycle Hooks

- **Reviewed scope:** `T5b.0`–`T5b.4` (working tree / ready to commit on `main`)
- **Previous milestone commit:** `684104f` (`M5a`, CI confirmed green)
- **Reviewer:** Antigravity (CTO / Technical Project Manager hat)
- **Date:** 2026-11-26
- **Verdict:** **`accepted pending CI`** (all local gates, `T17`–`T28`, `pnpm verify:gate` `421/421`, `TZ=Pacific/Auckland` web unit `58/58`, and fresh-Postgres E2E `132/132` passed cleanly; formally closes when owner confirms GitHub Actions CI is green after push).

---

## 1. Evidence (Commands Run & Results)

1. `pnpm format` & `pnpm format:check` — **PASSED**.
2. `pnpm build` — **PASSED** (`@erp/shared`, `@erp/server`, `web` Vite bundle).
3. `pnpm typecheck` — **PASSED** (`packages/shared`, `apps/server`, `apps/web`).
4. `pnpm lint` — **PASSED** (`0` errors, `0` warnings).
5. `pnpm verify:gate` — **PASSED** (`421/421` registered scenario IDs verified; `0` skipped/focused/todo tests; `0` `any` / `eslint-disable`; `0` unconfined `fetch()`; `0` physical identifiers in `apps/web/src`; `0` physical CSS utilities in `apps/web/src`).
6. `pnpm --filter @erp/server test test/m5b.hooks.gate.test.ts` — **PASSED** (`12 passed (12)` in `14.82s`).
7. `pnpm test` — **PASSED** (`421` server in `58` files, `1` shared in `1` file, `58` web unit in `11` files).
8. `TZ=Pacific/Auckland pnpm --filter web test` — **PASSED** (`58 passed (58)` in `11` files).
9. `docker compose down -v && docker compose up -d --wait && SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test --workers=2 --fail-on-flaky-tests` — **PASSED** (`132 passed (4.1m)`, `0` flaky).

### Totals Reconciliation

| Suite                      |   M5a Baseline | M5b New Scenarios | Expected |       Observed | Status      |
| -------------------------- | -------------: | ----------------: | -------: | -------------: | ----------- |
| Server (`apps/server`)     | 409 (57 files) | +12 (`T17`–`T28`) |      421 | 421 (58 files) | Exact match |
| Shared (`packages/shared`) |     1 (1 file) |                +0 |        1 |     1 (1 file) | Exact match |
| Web Unit (`apps/web`)      |  58 (11 files) |                +0 |       58 |  58 (11 files) | Exact match |
| Web E2E (`apps/web/e2e`)   | 132 (10 files) |                +0 |      132 | 132 (10 files) | Exact match |

---

## 2. Scenarios Verified

- **Data Engine SDK & Lifecycle Hooks Gate (`apps/server/test/m5b.hooks.gate.test.ts`):**
  - `T17`: `before_create` mutates returned fields with `Decimal` and rejects system field overrides (`id`, `companyId`, `createdAt`, etc.).
  - `T18`: `before_create` `abort()` rolls back the transaction and preserves the execution log in `_sys_script_logs`.
  - `T19`: Multiple `before_create` hooks execute sequentially in alphabetical `name ASC` order.
  - `T20`: `before_update` receives `ctx.record` and `ctx.previous` and mutates update fields.
  - `T21`: `after_create` uses `db.create` to create a secondary record atomically in the same transaction.
  - `T22`: `after_create` failure rolls back both primary and secondary records while preserving error logs.
  - `T23`: `before_delete` and `after_delete` execute with `ctx.previous` / `ctx.record` (`null` in `after_delete`) and roll back on failure.
  - `T24`: `db.get`, `db.getMany`, and `db.query` work synchronously inside QuickJS (`filter`, `sort`, `limit`, `fields`).
  - `T25`: `db.*` enforces invoking user's permissions (`403 PERMISSION_DENIED`) and company isolation (`404 RECORD_NOT_FOUND` cross-company).
  - `T26`: Recursive hook chain exceeding `maxDepth` (`10`) fails with `SCRIPT_RECURSION_LIMIT` and rolls back.
  - `T27`: Script exceeding `maxDbCalls` (`50`) fails with `SCRIPT_DB_LIMIT` and rolls back.
  - `T28`: Request exceeding `maxHooks` (`20`) fails with `SCRIPT_HOOK_BUDGET_EXCEEDED`, and disabled scripts are skipped.

---

## 3. Open Items for the Owner

1. **Approve commit & push** of `M5b` and confirm GitHub Actions CI is green.
2. **Next milestone:** `M5c` — Declarative Rules Engine.
