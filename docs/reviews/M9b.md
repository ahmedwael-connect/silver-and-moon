# Milestone Review — M9b: Official Dogfood Apps Part 2 (`Inventory` + Lightweight Double-Entry `Accounting`)

**Date:** 2026-12-03  
**Verdict:** `accepted` (`89c767d`, CI green)

---

## 1. Scope & Deliverables Verified

1. **Governance & Registry (`T9b.0`):**
   - Closed `M9a` (`e633c31` CI green) in `docs/reviews/M9a.md` (`accepted`); archived `docs/briefs/M9b.md`; updated `scripts/verify-gate.mjs` (`B01`–`B40`, `V01`–`V124`, `M01`–`M94`, `746/746` scenarios); updated `docs/PROJECT_MEMORY.md`, `docs/PROJECT_STATE.md`, `docs/deferred.md`, `docs/decisions.md`, and `docs/progress.md`.
2. **Official Canonical `.smapp` Dogfood Packages (`T9b.1`):**
   - `starter-apps/inventory-1.0.0.smapp`: depends on `sales` (`["product"]`); `stock_move_seq` (`MOV-{YYYY}-`, 4-digit yearly reset); `warehouse`, `stock_level`, `stock_move` (company-scoped, `softDelete: true`); `valid_move_quantity` rule (`quantity > 0`); `stock_move_before_create` + workflow (`draft -> done` via `complete_move` running `post_stock_move`, `draft -> cancelled`, `lockedStates: ["done", "cancelled"]`) enforcing insufficient-stock abort on delivery and `notify.send` low-stock warning to `admin`; `adjust_stock` action + `stock_adjustment_wizard`; `inventory_overview` dashboard; `user`/`viewer` role permission templates.
   - `starter-apps/accounting-1.0.0.smapp`: depends on `contacts` (`["company_account", "contact"]`) and `sales` (`["sales_order"]`); `journal_entry_seq` (`JE-{YYYY}-`), `invoice_seq` (`INV-{YYYY}-`), `payment_seq` (`PAY-{YYYY}-`); `gl_account`, `journal_entry`, `journal_line`, `invoice`, `payment` (company-scoped, `softDelete: true`); 4 declarative validation rules; `journal_entry` workflow (`draft -> posted` via `post_entry` running `post_journal_entry` enforcing `>= 2` lines, `totalDebit > 0`, `totalDebit == totalCredit` with exact `Decimal`; `posted -> reversed`; `lockedStates: ["posted", "reversed"]`); `invoice` `before_create`, `before_update`, `field_change` (14% VAT, `balance_due`, `customer_id -> account_id`, `sales_order_id -> customer_id/account_id/subtotal/tax_rate`), workflow (`draft -> posted -> paid` with `guardExpr: "balance_due <= 0"`, `void`, `lockedStates: ["paid", "void"]`); `record_payment` action + `record_payment_wizard` preventing overpayment and creating `PAY-{YYYY}-` payments; bilingual EN/AR A4 `tax_invoice` print template; `accounting_overview` dashboard; `user`/`viewer` role permission templates.
3. **Topological Starter Gallery Ordering & Server Dogfood Gate (`T9b.2`):**
   - `apps/server/src/packages/starter-apps.ts`: Kahn's topological sort over `manifest.dependencies` (`contacts -> sales -> accounting -> inventory`).
   - `apps/server/test/m9b.dogfood.gate.test.ts` (`B33`–`B40`), plus `apps/server/test/m9a.dogfood.gate.test.ts` updated for 4 bundled starters.
4. **Web Unit Gate & Playwright E2E (`T9b.3`–`T9b.4`):**
   - `apps/web/src/test/m9b.gate.test.tsx` (`V121`–`V124`).
   - `apps/web/e2e/m9b.dogfood.spec.ts` (`M91`–`M94`, including `@axe-core/playwright` WCAG AA in EN LTR & AR RTL), plus `exact: true` on `Wizards` link in `apps/web/e2e/m7b.automation-builder.spec.ts`.

---

## 2. Gate Command Evidence

- `pnpm format && pnpm format:check && pnpm typecheck && pnpm lint && pnpm verify:gate && pnpm build` — **PASSED** (`746/746` scenarios, `0` violations).
- `pnpm --filter @erp/shared test && pnpm --filter @erp/server exec vitest run --maxWorkers=2 && TZ=Pacific/Auckland pnpm --filter web test` — **PASSED** (`1` shared in `1` file, `588` server in `77` files, `136` web unit in `32` files).
- `docker compose down -v && docker compose up -d --wait && set -a && source .env && set +a && NODE_ENV=test SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test --workers=2 --fail-on-flaky-tests` — **PASSED** (`213 passed (7.8m)`, `0` flaky).
- `set -a && source .env && set +a && NODE_ENV=test SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test e2e/m9b.dogfood.spec.ts --repeat-each=2 --workers=1 --fail-on-flaky-tests` — **PASSED** (`8 passed (1.0m)`, `0` flaky).
