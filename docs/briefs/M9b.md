# Milestone Brief — M9b: Official Dogfood Apps Part 2 (`Inventory` + Lightweight Double-Entry `Accounting`)

**Status:** Active  
**Predecessor:** `M9a` (`e633c31`, CI green)  
**Next DB Migration:** `024` (M9b requires **zero** new DB migrations and **zero** new npm dependencies)

---

## Goal

Extend Silver & Moon's official dogfood suite with two more real-world business applications — **Inventory** (`inventory-1.0.0.smapp`) and lightweight double-entry **Accounting** (`accounting-1.0.0.smapp`) — proving cross-app relations (`inventory -> sales`, `accounting -> contacts + sales`), strict stock level enforcement with low-stock notifications, balanced double-entry journal postings with exact `Decimal` arithmetic, 14% VAT invoicing, payment recording wizards, `guardExpr` workflow gating, bilingual EN/AR A4 tax invoice printing, and executive dashboards — all without a single line of hard-coded ERP logic in the engine.

---

## Scope & Tasks

1. **`T9b.0` — Governance & Registry:**
   - Close `M9a` (`accepted`, `e633c31` CI green) in `docs/reviews/M9a.md`.
   - Update `docs/PROJECT_MEMORY.md` and `docs/PROJECT_STATE.md` (`M9b` active).
   - Register 16 new scenario IDs in `scripts/verify-gate.mjs`:
     - Server: `B33`–`B40`
     - Web Unit: `V121`–`V124`
     - Playwright E2E: `M91`–`M94`

2. **`T9b.1` — Official Canonical `.smapp` Packages (`starter-apps/`):**
   - `starter-apps/inventory-1.0.0.smapp` (depends on `sales` `["product"]`):
     - Sequence `stock_move_seq` (`MOV-{YYYY}-`, 4-digit yearly reset).
     - Models (`scope: "company"`, `softDelete: true`): `warehouse`, `stock_level`, `stock_move`.
     - Validation rule on `stock_move` (`quantity > 0`).
     - `before_create` sequence allocation + workflow (`draft -> done` via `complete_move` running `post_stock_move`, `draft -> cancelled` via `cancel_move`, `lockedStates: ["done", "cancelled"]`), enforcing insufficient-stock abort on delivery and sending `notify.send` low-stock warning to `admin`.
     - `adjust_stock` action + `stock_adjustment_wizard` on `stock_level`.
     - `inventory_overview` dashboard (KPIs + Bar + Donut) and `user`/`viewer` role permission templates.
   - `starter-apps/accounting-1.0.0.smapp` (depends on `contacts` `["company_account", "contact"]` and `sales` `["sales_order"]`):
     - Sequences `journal_entry_seq` (`JE-{YYYY}-`), `invoice_seq` (`INV-{YYYY}-`), `payment_seq` (`PAY-{YYYY}-`).
     - Models (`scope: "company"`, `softDelete: true`): `gl_account`, `journal_entry`, `journal_line`, `invoice`, `payment`.
     - Validation rules (`debit >= 0`, `credit >= 0`, `amount > 0`, `tax_rate >= 0 && tax_rate <= 100`).
     - `journal_entry` `before_create` + workflow (`draft -> posted` via `post_entry` running `post_journal_entry` enforcing `>= 2` lines, `totalDebit > 0`, `totalDebit == totalCredit` with exact `Decimal`; `posted -> reversed`; `lockedStates: ["posted", "reversed"]`).
     - `invoice` `before_create`, `before_update`, `field_change` (14% VAT, `balance_due`, `customer_id -> account_id`, `sales_order_id -> customer_id/account_id/subtotal/tax_rate`), workflow (`draft -> posted -> paid` with `guardExpr: "balance_due <= 0"`, plus `void`, `lockedStates: ["paid", "void"]`).
     - `payment` `before_create` sequence allocation + `record_payment` action/wizard on `invoice` (`status == 'posted' && balance_due > 0`) preventing overpayment and updating `amount_paid` & `balance_due`.
     - Bilingual EN/AR A4 `tax_invoice` print template on `invoice`.
     - `accounting_overview` dashboard (KPIs + Bar + Donut) and `user`/`viewer` role permission templates.
   - Log M9b decisions in `docs/decisions.md`.

3. **`T9b.2` — Topological Starter Gallery Ordering & Server Dogfood Gate:**
   - Update `apps/server/src/packages/starter-apps.ts` to sort starter apps topologically by `dependencies` (`contacts -> sales -> inventory -> accounting`).
   - Server gate suite `apps/server/test/m9b.dogfood.gate.test.ts` (`B33`–`B40`).

4. **`T9b.3`–`T9b.4` — Web Unit Gate, Playwright E2E Gate & Full Verification:**
   - Web unit gate suite `apps/web/src/test/m9b.gate.test.tsx` (`V121`–`V124`).
   - Playwright E2E gate `apps/web/e2e/m9b.dogfood.spec.ts` (`M91`–`M94` + `@axe-core/playwright` WCAG AA in EN LTR & AR RTL).
   - Full verification gate + fresh-Postgres Playwright E2E + `--repeat-each=2` flake check.
   - Update docs & write `docs/reviews/M9b.md`.

---

## Scenario IDs

- **Server (`B33`–`B40`):**
  - `B33`: `GET /meta/packages/starter-apps` returns all 4 starter apps in topological dependency order (`contacts`, `sales`, `inventory`, `accounting`) with accurate dependencies and model counts; `GET /meta/packages/starter-apps/:apiName` returns valid `SmappPackage` for `inventory` and `accounting`.
  - `B34`: Installing `inventory` before `sales` is blocked (`MISSING_DEPENDENCY`); installing `contacts` -> `sales` -> `inventory` -> `accounting` succeeds cleanly.
  - `B35`: `stock_move` allocates `MOV-{YYYY}-0001` via `stock_move_seq`; completing a `receipt` move creates/increments `stock_level.qty_on_hand`; completing a `delivery` move aborts when `qty_on_hand < quantity` and decrements when sufficient; low-stock threshold (`newQty <= reorder_level`) sends an `admin` notification (`Low Stock Alert`).
  - `B36`: `adjust_stock` action + `stock_adjustment_wizard` on `stock_level` creates and completes an adjustment move (or updates stock cleanly) and `stock_move` in `done` or `cancelled` is locked (`RECORD_STATE_LOCKED`).
  - `B37`: `journal_entry` allocates `JE-{YYYY}-0001`; `post_entry` aborts when `< 2` lines, zero total, or `totalDebit != totalCredit`; balanced `journal_entry` posts, writes `total_debit`/`total_credit`, and locks (`RECORD_STATE_LOCKED` on edit).
  - `B38`: `invoice` allocates `INV-{YYYY}-0001`, auto-fills `account_id` from `customer_id`, computes 14% VAT `tax_amount`, `total`, and `balance_due` in `before_create`/`before_update`; `field_change` on `sales_order_id` auto-fills `customer_id`, `account_id`, `subtotal`, and `tax_rate` and recomputes totals.
  - `B39`: `record_payment` wizard on `posted` invoice aborts on overpayment (`amount > balance_due`), creates `PAY-{YYYY}-0001` payment, updates `amount_paid` & `balance_due`; `mark_paid` transition is blocked while `balance_due > 0` (`guardExpr`) and succeeds when `balance_due <= 0`, locking the invoice (`paid`).
  - `B40`: `tax_invoice` print template renders bilingual EN/AR HTML with invoice & VAT breakdown; `accounting_overview` and `inventory_overview` dashboard aggregates return accurate KPI/Bar/Donut data.
- **Web Unit (`V121`–`V124`):**
  - `V121`: `StarterAppsCard` renders all 4 starter apps (`contacts`, `sales`, `inventory`, `accounting`) in topological order with accurate model counts and dependency labels.
  - `V122`: `StarterAppsCard` blocks `inventory` when `sales` is uninstalled and blocks `accounting` when `contacts` or `sales` is uninstalled, enabling them once dependencies are installed.
  - `V123`: Clicking "Plan & Install" for `inventory` and `accounting` calls `getStarterAppPackage` and passes `<apiName>-1.0.0.smapp` to `onSelectPackage`.
  - `V124`: `en.json` and `ar.json` maintain 100% key and interpolation placeholder parity.
- **Playwright E2E (`M91`–`M94`):**
  - `M91`: Admin opens `/builder/packages` and installs `Contacts`, `Sales`, `Inventory`, and `Accounting` via 1-click Starter Gallery (`Plan & Install` -> `Apply Package`).
  - `M92`: Inventory flow in browser: create Warehouse & Product, create Stock Move (`receipt`), complete move (`draft -> done`), verify `Stock Levels` `qty_on_hand`, run `Adjust Stock` wizard, and view `Inventory Overview` dashboard.
  - `M93`: Accounting flow in browser: create GL Accounts & balanced Journal Entry and post it; create Invoice (with live 14% VAT `field_change`), post it, run `Record Payment` wizard, transition `Mark Paid`, open `Tax Invoice` print preview, and view `Accounting Overview` dashboard.
  - `M94`: `@axe-core/playwright` WCAG AA accessibility audit on Inventory & Accounting runtime views in EN LTR and AR RTL.
