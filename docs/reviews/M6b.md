# Review of M6b — Transient Wizard Modals & Server `field_change` Events

- **Reviewed scope:** `T6b.0`–`T6b.5` (working tree / ready to commit on `main`)
- **Previous milestone commit:** `41b70eb` (`M6a`, CI confirmed green)
- **Reviewer:** Antigravity (CTO / Technical Project Manager hat)
- **Date:** 2026-11-27
- **Verdict:** **`accepted pending CI`** (all local gates, `M13`–`M24`, `V51`–`V52`, `pnpm verify:gate` `462/462`, `TZ=Pacific/Auckland` web unit `64/64`, fresh-Postgres E2E `137/137`, and `m6b.wizards.spec.ts --repeat-each=2` `4/4` passed cleanly; formally closes when owner confirms GitHub Actions CI is green after push).

---

## 1. Evidence (Commands Run & Results)

1. `pnpm format` & `pnpm format:check` — **PASSED**.
2. `pnpm build` — **PASSED** (`@erp/shared`, `@erp/server`, `web` Vite bundle).
3. `pnpm typecheck` — **PASSED** (`packages/shared`, `apps/server`, `apps/web`).
4. `pnpm lint` — **PASSED** (`0` errors).
5. `pnpm verify:gate` — **PASSED** (`462/462` registered scenario IDs verified; `0` skipped/focused/todo tests; `0` `any` / `eslint-disable`; `0` unconfined `fetch()`; `0` physical identifiers in `apps/web/src`; `0` physical CSS utilities in `apps/web/src`).
6. `pnpm --filter @erp/server test test/m6b.wizards.gate.test.ts` — **PASSED** (`10 passed (10)` in `8.31s`).
7. `pnpm test` — **PASSED** (`451` server in `61` files, `1` shared in `1` file, `64` web unit in `14` files).
8. `TZ=Pacific/Auckland pnpm --filter web test` — **PASSED** (`64 passed (64)` in `14` files).
9. `docker compose down -v && docker compose up -d --wait && SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test --workers=2 --fail-on-flaky-tests` — **PASSED** (`137 passed (4.0m)`, `0` flaky).
10. `SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test e2e/m6b.wizards.spec.ts --repeat-each=2 --fail-on-flaky-tests` — **PASSED** (`4 passed (12.9s)`, `0` flaky).

### Totals Reconciliation

| Suite                      |   M6a Baseline | M6b New Scenarios | Expected |       Observed | Status      |
| -------------------------- | -------------: | ----------------: | -------: | -------------: | ----------- |
| Server (`apps/server`)     | 441 (60 files) | +10 (`M13`–`M22`) |      451 | 451 (61 files) | Exact match |
| Shared (`packages/shared`) |     1 (1 file) |                +0 |        1 |     1 (1 file) | Exact match |
| Web Unit (`apps/web`)      |  62 (13 files) |  +2 (`V51`–`V52`) |       64 |  64 (14 files) | Exact match |
| Web E2E (`apps/web/e2e`)   | 135 (12 files) |  +2 (`M23`–`M24`) |      137 | 137 (13 files) | Exact match |

---

## 2. Scenarios Verified

- **Wizards & Server `field_change` Server Gate (`apps/server/test/m6b.wizards.gate.test.ts`):**
  - `M13`: Admin `/meta/wizards` CRUD, `scriptId` validation (`trigger === "action"` & same `appId`), field config & duplicate field name validation, `WIZARD_NAME_TAKEN` (`409`), and `baseRevision` concurrency (`409 PLAN_STALE`).
  - `M14`: `/catalog` exposes permitted `wizards` (zero internal IDs, filtered by `allowedRoles`) and `fieldChangeFields` on models, preserving `K10` (`<= 4` SQL queries).
  - `M15`: Action script emits `ui.openWizard(wizard, initialValues)`.
  - `M16`: `POST /data/:app/wizards/:wizardName/submit` validates `input.values` via `@erp/shared` validators (`400 VALIDATION_FAILED`) before spawning QuickJS and executes script transactionally.
  - `M17`: `submitWizard` enforces `allowedRoles`, disabled wizard (`404 WIZARD_NOT_FOUND`), and rolls back `db.*` writes on `abort()` while flushing `_sys_script_logs`.
  - `M18`: `POST /data/:app/:model/field-change` runs matching scripts, merges returned updates, and blocks system field overrides.
  - `M19`: `field_change` scripts run in read-only SDK mode (`db.create`/`update`/`delete` throw `SCRIPT_READ_ONLY`), while `db.query` works normally.
  - `M20`: `field_change` enforces `read` permission, `companyId` (`NO_COMPANY_ACCESS`) on `company`-scoped models, and logs runs to `_sys_script_logs`.
  - `M21`: `field_change` `watch_fields` `null` (wildcard) vs explicit array filtering and `name ASC` execution order.
  - `M22`: `submitWizard` supports dynamic `confirm` re-submission (`confirmed: true`).
- **Web Unit & E2E (`apps/web/src/test/m6b.wizards.test.tsx`, `apps/web/e2e/m6b.wizards.spec.ts`):**
  - `V51`: Pure `shouldTriggerFieldChange` and `mergeFieldChangeValues`.
  - `V52`: Pure `executeUiEffects` `openWizard` handling and `WizardModal` synthetic model / initial value helpers.
  - `M23`: E2E action button opens `WizardModal`, validates fields, submits, mutates target record, shows toast/refresh + `@axe-core/playwright` 0 violations.
  - `M24`: E2E debounced `field_change` in `RecordFormEditor` auto-calculates dependent field and applies `toast`/`highlightField` UI effects + `@axe-core/playwright` 0 violations.

---

## 3. Open Items for the Owner

1. **Approve commit & push** of `M6b` and confirm GitHub Actions CI is green.
2. **Next milestone:** `M7` — Script, Rules & Actions/Wizards Builder UI.
