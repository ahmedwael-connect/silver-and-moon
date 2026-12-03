# Milestone Brief — M9a: Official Dogfood Apps (`Contacts` + `Sales`) & 1-Click Starter Gallery

**Status:** Active  
**Predecessor:** `M8b` (`b57f879`, CI green)  
**Next DB Migration:** `024` (M9a requires **zero** new DB migrations and **zero** new npm dependencies)

---

## Goal

Prove that Silver & Moon's blank-canvas metadata engine, QuickJS scripting SDK, declarative rules, sequences, workflows, wizards, print templates, dashboards, and `.smapp` packaging work together seamlessly on real-world business apps — without a single line of hard-coded ERP logic in the engine.

Deliver two official canonical `.smapp` starter packages (`Contacts` and `Sales`) bundled in `starter-apps/`, expose them through an admin-only Starter Gallery API, and wire a 1-click **Starter Gallery** into `/builder/packages` so admins can plan and install them into the existing `PackageImportCard` dry-run flow.

---

## Scope & Tasks

1. **`T9a.0` — Governance & Registry:**
   - Close `M8b` (`accepted`, `b57f879` CI green) in `docs/reviews/M8b.md`.
   - Update `docs/PROJECT_MEMORY.md` and `docs/PROJECT_STATE.md` (`M9a` active).
   - Register 16 new scenario IDs in `scripts/verify-gate.mjs`:
     - Server: `B25`–`B32`
     - Web Unit: `V117`–`V120`
     - Playwright E2E: `M87`–`M90`

2. **`T9a.1` — Official Canonical `.smapp` Dogfood Packages (`starter-apps/`):**
   - `starter-apps/contacts-1.0.0.smapp` (`company_account`, `contact`, `quick_create_order` action + `quick_order_wizard`, role permission templates).
   - `starter-apps/sales-1.0.0.smapp` (depends on `contacts` `["company_account", "contact"]`, `sales_order_seq`, `product`, `sales_order`, workflow `draft -> quoted -> confirmed -> invoiced` + `cancelled` with `lockedStates`, declarative validation rules, `before_create` / `before_update` / `field_change` scripts using exact `Decimal` arithmetic & 14% VAT, `apply_discount` action + `apply_discount_wizard`, `duplicate_order` action, bilingual EN/AR A4 `sales_order_invoice` print template, `sales_overview` dashboard, role permission templates).
   - Update `Dockerfile` to copy `starter-apps` into the `server` runtime stage.
   - Log M9a decisions in `docs/decisions.md`.

3. **`T9a.2` — Starter Gallery API & Dogfood Server Gate:**
   - `StarterAppSummarySchema` and `StarterAppListResponseSchema` in `packages/shared/src/packages.ts`.
   - `apps/server/src/packages/starter-apps.ts` loader + admin-only `GET /meta/packages/starter-apps` and `GET /meta/packages/starter-apps/:apiName` in `apps/server/src/routes/packages.ts`.
   - Server gate suite `apps/server/test/m9a.dogfood.gate.test.ts` (`B25`–`B32`).

4. **`T9a.3` — Builder Starter Gallery UI & EN/AR RTL:**
   - `listStarterApps` & `getStarterAppPackage` in `apps/web/src/lib/api/packages.ts` and `query-keys.ts`.
   - `apps/web/src/features/builder/packages/StarterAppsCard.tsx` wired into `apps/web/src/routes/builder-packages.tsx` and `PackageImportCard.tsx`.
   - Full EN/AR translations (`en.json`, `ar.json`, 100% key/placeholder parity), logical Tailwind CSS only.
   - Web unit gate suite `apps/web/src/test/m9a.gate.test.tsx` (`V117`–`V120`).

5. **`T9a.4` — Playwright E2E, Full Verification & Docs:**
   - `apps/web/e2e/m9a.dogfood.spec.ts` (`M87`–`M90` + `@axe-core/playwright` WCAG AA in EN LTR & AR RTL).
   - Full verification gate + fresh-Postgres Playwright E2E + `--repeat-each=2` flake check.
   - Update docs & write `docs/reviews/M9a.md`.

---

## Scenario IDs

- **Server (`B25`–`B32`):**
  - `B25`: `GET /meta/packages/starter-apps` lists `contacts` and `sales` with accurate counts, dependencies, and install status; `GET /meta/packages/starter-apps/:apiName` returns valid `SmappPackage` (and 404 on unknown).
  - `B26`: Installing `sales` before `contacts` is blocked by dependency check (`MISSING_DEPENDENCY`); installing `contacts` first succeeds and unblocks `sales`.
  - `B27`: Creating a `sales_order` allocates `SO-{YYYY}-0001` via `sales_order_seq`, auto-fills `account_id` from `customer_id`, and computes exact `Decimal` `subtotal`, 14% `tax_amount`, and `total` in `before_create` + `before_update`.
  - `B28`: `field_change` script on `sales_order` auto-fills `unit_price` and `tax_rate` from `product_id`, `account_id` from `customer_id`, and recalculates `subtotal`, `tax_amount`, and `total` live.
  - `B29`: Workflow transitions `draft -> quoted -> confirmed -> invoiced` enforce confirmation/rules and lock the record (`RECORD_STATE_LOCKED` on edit/delete in `invoiced` or `cancelled`).
  - `B30`: `apply_discount` wizard updates `discount_pct` and appends approval reason to `notes` (recomputing totals); `duplicate_order` creates a new `draft` order with a fresh sequence number.
  - `B31`: `sales_order_invoice` print template renders bilingual EN/AR HTML with VAT breakdown; `sales_overview` dashboard aggregate queries return accurate KPI/Bar/Donut data.
  - `B32`: Non-admin user receives `403` on `GET /meta/packages/starter-apps` and `GET /meta/packages/starter-apps/:apiName`.
- **Web Unit (`V117`–`V120`):**
  - `V117`: `StarterAppsCard` renders bundled starter apps with version, model count, dependencies, and install badge.
  - `V118`: Clicking "Plan & Install" / "Re-sync" fetches the starter package and invokes `onSelectPackage` to load it into `PackageImportCard`.
  - `V119`: `StarterAppsCard` disables `sales` install action or shows dependency hint when `contacts` is not yet installed (or renders dependency badge clearly).
  - `V120`: `en.json` and `ar.json` maintain 100% key and interpolation placeholder parity for all `M9a` starter gallery keys.
- **Playwright E2E (`M87`–`M90`):**
  - `M87`: Admin opens `/builder/packages`, installs `Contacts` then `Sales` via 1-click Starter Gallery (`Plan & Install` -> `Apply Package`).
  - `M88`: End-to-end CRM -> Sales flow: create Account & Contact, trigger `quick_create_order` or create Sales Order, verify live `field_change` VAT calculation, transition workflow `draft -> quoted -> confirmed`, run `apply_discount` wizard, verify Kanban/Calendar views.
  - `M89`: Open Print Preview (`sales_order_invoice`) and `sales_overview` Dashboard and verify rendered totals and charts.
  - `M90`: `@axe-core/playwright` WCAG AA accessibility audit on `/builder/packages` Starter Gallery and Sales/Contacts runtime views in EN LTR and AR RTL.
