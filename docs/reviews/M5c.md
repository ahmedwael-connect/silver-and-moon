# Review of M5c — Declarative Rules Engine

- **Reviewed scope:** `T5c.0`–`T5c.5` (working tree / ready to commit on `main`)
- **Previous milestone commit:** `c58e665` (`M5b`, CI confirmed green)
- **Reviewer:** Antigravity (CTO / Technical Project Manager hat)
- **Date:** 2026-11-26
- **Verdict:** **`accepted pending CI`** (all local gates, `T29`–`T39`, `V47`–`V48`, `pnpm verify:gate` `434/434`, `TZ=Pacific/Auckland` web unit `60/60`, fresh-Postgres E2E `133/133`, and `m5c.rules.spec.ts --repeat-each=2` `2/2` passed cleanly; formally closes when owner confirms GitHub Actions CI is green after push).

---

## 1. Evidence (Commands Run & Results)

1. `pnpm format` & `pnpm format:check` — **PASSED**.
2. `pnpm build` — **PASSED** (`@erp/shared`, `@erp/server`, `web` Vite bundle).
3. `pnpm typecheck` — **PASSED** (`packages/shared`, `apps/server`, `apps/web`).
4. `pnpm lint` — **PASSED** (`0` errors, `0` warnings).
5. `pnpm verify:gate` — **PASSED** (`434/434` registered scenario IDs verified; `0` skipped/focused/todo tests; `0` `any` / `eslint-disable`; `0` unconfined `fetch()`; `0` physical identifiers in `apps/web/src`; `0` physical CSS utilities in `apps/web/src`).
6. `pnpm --filter @erp/server test test/m5c.rules.gate.test.ts` — **PASSED** (`10 passed (10)` in `1083ms` test time / `5.42s` total).
7. `pnpm test` — **PASSED** (`431` server in `59` files, `1` shared in `1` file, `60` web unit in `12` files).
8. `TZ=Pacific/Auckland pnpm --filter web test` — **PASSED** (`60 passed (60)` in `12` files).
9. `docker compose down -v && docker compose up -d --wait && SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test --workers=2 --fail-on-flaky-tests` — **PASSED** (`133 passed (4.0m)`, `0` flaky).
10. `SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test e2e/m5c.rules.spec.ts --repeat-each=2 --fail-on-flaky-tests` — **PASSED** (`2 passed (7.9s)`, `0` flaky).

### Totals Reconciliation

| Suite                      |   M5b Baseline | M5c New Scenarios | Expected |       Observed | Status      |
| -------------------------- | -------------: | ----------------: | -------: | -------------: | ----------- |
| Server (`apps/server`)     | 421 (58 files) | +10 (`T29`–`T38`) |      431 | 431 (59 files) | Exact match |
| Shared (`packages/shared`) |     1 (1 file) |                +0 |        1 |     1 (1 file) | Exact match |
| Web Unit (`apps/web`)      |  58 (11 files) |  +2 (`V47`–`V48`) |       60 |  60 (12 files) | Exact match |
| Web E2E (`apps/web/e2e`)   | 132 (10 files) |        +1 (`T39`) |      133 | 133 (11 files) | Exact match |

---

## 2. Scenarios Verified

- **Declarative Rules Server Gate (`apps/server/test/m5c.rules.gate.test.ts`):**
  - `T29`: `/meta/rules` CRUD, syntax validation (`RULE_EXPRESSION_INVALID`), unknown/system field rejection, duplicate name (`RULE_NAME_TAKEN`), `baseRevision` conflict (`409 PLAN_STALE`), and cycle detection (`RULE_CYCLE_DETECTED`).
  - `T30`: `default` rule sets missing field on `create` only, preserves explicit values, and skips `update`.
  - `T31`: `computed` rule calculates with `Decimal` precision on `create` and `update`.
  - `T32`: Chained `computed` rules execute in topological dependency order regardless of alphabetical `name`.
  - `T33`: `on_change` rule fires on `create` when `watchField` is set and on `update` only when `watchField` changes.
  - `T34`: `validation` rule rejects invalid create/update with `400 VALIDATION_FAILED` + `RULE_VALIDATION_FAILED` details.
  - `T35`: Rules execute before `before_*` scripts (`before_create` sees computed values), and failing `validation` rules skip the QuickJS worker.
  - `T36`: `ui_condition` rules appear in `GET /catalog` (`uiRules`) without internal IDs, keeping catalog SQL query count `<= 4` (`K10`).
  - `T37`: Disabled rules are skipped during evaluation and excluded from `/catalog` `uiRules`.
  - `T38`: Expression engine enforces max length `2000`, max AST depth `20`, division by zero, and unknown functions.
- **Web Unit & E2E (`apps/web/src/test/m5c.rules.test.tsx`, `apps/web/e2e/m5c.rules.spec.ts`):**
  - `V47`: Pure `parseExpression`, `evaluateExpression`, `extractExpressionFieldRefs`, and `topologicalSortRules`.
  - `V48`: Pure `evaluateFormUiRules` coercion, `hiddenFields`/`readonlyFields`, and graceful partial-typing handling.
  - `T39`: Live `hidden` and `readonly` UI conditions in Record Form with `0` `@axe-core/playwright` violations.

---

## 3. Open Items for the Owner

1. **Approve commit & push** of `M5c` and confirm GitHub Actions CI is green.
2. **Next milestone:** `M6` — UI effects / wizards / rules & script builder UI.
