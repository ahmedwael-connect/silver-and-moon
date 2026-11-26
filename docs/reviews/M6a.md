# Review of M6a — UI Effect Protocol & Custom Action Buttons

- **Reviewed scope:** `T6a.0`–`T6a.5` (working tree / ready to commit on `main`)
- **Previous milestone commit:** `b3a955d` (`M5c`, CI confirmed green)
- **Reviewer:** Antigravity (CTO / Technical Project Manager hat)
- **Date:** 2026-11-27
- **Verdict:** **`accepted pending CI`** (all local gates, `M01`–`M12`, `V49`–`V50`, `pnpm verify:gate` `448/448`, `TZ=Pacific/Auckland` web unit `62/62`, fresh-Postgres E2E `135/135`, and `m6a.actions.spec.ts --repeat-each=2` `4/4` passed cleanly; formally closes when owner confirms GitHub Actions CI is green after push).

---

## 1. Evidence (Commands Run & Results)

1. `pnpm format` & `pnpm format:check` — **PASSED**.
2. `pnpm build` — **PASSED** (`@erp/shared`, `@erp/server`, `web` Vite bundle).
3. `pnpm typecheck` — **PASSED** (`packages/shared`, `apps/server`, `apps/web`).
4. `pnpm lint` — **PASSED** (`0` errors, `2` pre-existing warnings in `m5c.rules.gate.test.ts`).
5. `pnpm verify:gate` — **PASSED** (`448/448` registered scenario IDs verified; `0` skipped/focused/todo tests; `0` `any` / `eslint-disable`; `0` unconfined `fetch()`; `0` physical identifiers in `apps/web/src`; `0` physical CSS utilities in `apps/web/src`).
6. `pnpm --filter @erp/server test test/m6a.actions.gate.test.ts` — **PASSED** (`10 passed (10)` in `7322ms` test time / `11.59s` total).
7. `pnpm test` — **PASSED** (`441` server in `60` files, `1` shared in `1` file, `62` web unit in `13` files).
8. `TZ=Pacific/Auckland pnpm --filter web test` — **PASSED** (`62 passed (62)` in `13` files).
9. `docker compose down -v && docker compose up -d --wait && SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test --workers=2 --fail-on-flaky-tests` — **PASSED** (`135 passed (3.9m)`, `0` flaky).
10. `SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test e2e/m6a.actions.spec.ts --repeat-each=2 --fail-on-flaky-tests` — **PASSED** (`4 passed (14.4s)`, `0` flaky).

### Totals Reconciliation

| Suite                      |   M5c Baseline | M6a New Scenarios | Expected |       Observed | Status      |
| -------------------------- | -------------: | ----------------: | -------: | -------------: | ----------- |
| Server (`apps/server`)     | 431 (59 files) | +10 (`M01`–`M10`) |      441 | 441 (60 files) | Exact match |
| Shared (`packages/shared`) |     1 (1 file) |                +0 |        1 |     1 (1 file) | Exact match |
| Web Unit (`apps/web`)      |  60 (12 files) |  +2 (`V49`–`V50`) |       62 |  62 (13 files) | Exact match |
| Web E2E (`apps/web/e2e`)   | 133 (11 files) |  +2 (`M11`–`M12`) |      135 | 135 (12 files) | Exact match |

---

## 2. Scenarios Verified

- **UI Effect Protocol & Actions Server Gate (`apps/server/test/m6a.actions.gate.test.ts`):**
  - `M01`: Admin `/meta/actions` CRUD, script `trigger === "action"` & same-app validation, `visibilityExpr` syntax/field validation, `ACTION_NAME_TAKEN` (`409`), and `baseRevision` concurrency (`409 PLAN_STALE`).
  - `M02`: `/catalog` exposes permitted `actions` without internal IDs, respects `requiredPermission` & `allowedRoles`, and preserves `K10` (`<= 4` SQL queries).
  - `M03`: Record action execution mutates record via `db.update` inside transaction, returns updated `data`, `result`, and `uiEffects`, and records `_sys_script_logs`.
  - `M04`: Model/list action execution runs without `recordId` (`ctx.record === null`) and returns `data: null`, `result`, and `uiEffects`.
  - `M05`: Placement enforcement (`form` on list -> `400`, `list` on form -> `400`, `both` on either).
  - `M06`: Permission, `allowedRoles`, and cross-company isolation (`404 RECORD_NOT_FOUND`) enforcement.
  - `M07`: Transactional rollback on `abort()` reverts `db.*` writes while flushing `_sys_script_logs`.
  - `M08`: Dynamic `confirm` flow (`ctx.confirmed` false -> `ui.confirm` -> re-submit `{ confirmed: true }` -> mutates).
  - `M09`: `ui.navigate` unsafe path rejection inside QuickJS and `20` effect cap per run.
  - `M10`: Disabled action returns `404 ACTION_NOT_FOUND` and is excluded from `/catalog`.
- **Web Unit & E2E (`apps/web/src/test/m6a.actions.test.tsx`, `apps/web/e2e/m6a.actions.spec.ts`):**
  - `V49`: Pure `isSafeRelativePath` and `evaluateActionVisibility`.
  - `V50`: Pure `executeUiEffects` (`toast`, safe/unsafe `navigate`, `refresh`, `highlightField`, `confirm`).
  - `M11`: Form custom action button with dynamic confirmation dialog, `toast`, `highlightField`, and `refresh` + `@axe-core/playwright` 0 violations.
  - `M12`: List custom action button + `navigate` effect + `@axe-core/playwright` 0 violations.

---

## 3. Open Items for the Owner

1. **Approve commit & push** of `M6a` and confirm GitHub Actions CI is green.
2. **Next milestone:** `M6b` — Multi-step Wizards / Dialog Actions or `M7` — Script & Rules Builder UI.
