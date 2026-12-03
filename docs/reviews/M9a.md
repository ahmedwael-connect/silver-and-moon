# Milestone Review — M9a: Official Dogfood Apps (`Contacts` + `Sales`) & 1-Click Starter Gallery

**Date:** 2026-12-03  
**Verdict:** `accepted` (`e633c31` CI green)

---

## 1. Scope & Deliverables Verified

1. **Governance & Registry (`T9a.0`):**
   - Closed `M8b` (`b57f879` CI green) in `docs/reviews/M8b.md` (`accepted`); archived `docs/briefs/M9a.md`; updated `scripts/verify-gate.mjs` (`B01`–`B32`, `V01`–`V120`, `M01`–`M90`, `730/730` scenarios); updated `docs/PROJECT_MEMORY.md`, `docs/PROJECT_STATE.md`, `docs/deferred.md`, `docs/decisions.md`, and `docs/progress.md`.
2. **Official Canonical `.smapp` Dogfood Packages (`T9a.1`):**
   - `starter-apps/contacts-1.0.0.smapp`: `company_account` & `contact` (company-scoped, `softDelete: true`), `ix_account_name_industry` index, `quick_create_order` action + `quick_order_wizard` (`open_quick_order_wizard` & `submit_quick_order_wizard`), and `user`/`viewer` role permission templates.
   - `starter-apps/sales-1.0.0.smapp`: depends on `contacts` (`company_account`, `contact`); `sales_order_seq` (`SO-{YYYY}-`, 4-digit yearly reset); `product` & `sales_order` models; `ix_sales_order_status_date` index; `sales_order` workflow (`draft -> quoted -> confirmed -> invoiced` + `cancelled`, `lockedStates: ["invoiced", "cancelled"]`); 3 declarative validation rules; `before_create`, `before_update`, and `field_change` scripts using exact `Decimal` arithmetic & 14% VAT; `apply_discount` action + `apply_discount_wizard` + `duplicate_order`; bilingual EN/AR A4 `sales_order_invoice` print template; `sales_overview` dashboard (3 KPIs, Bar, Donut); and `user`/`viewer` role permission templates.
   - `Dockerfile`: copies `starter-apps/` into the `server` runtime stage.
3. **Starter Gallery API & Server Dogfood Gate (`T9a.2`):**
   - `packages/shared/src/packages.ts`: `StarterAppSummarySchema`, `StarterAppListResponseSchema`.
   - `apps/server/src/packages/starter-apps.ts` & `apps/server/src/routes/packages.ts`: admin-only `GET /meta/packages/starter-apps` and `GET /meta/packages/starter-apps/:apiName`.
   - `apps/server/test/m9a.dogfood.gate.test.ts` (`B25`–`B32`).
4. **Builder Starter Gallery UI & EN/AR RTL (`T9a.3`):**
   - `apps/web/src/lib/api/packages.ts` (`listStarterApps`, `getStarterAppPackage`) & `query-keys.ts` (`starterApps`).
   - `apps/web/src/features/builder/packages/StarterAppsCard.tsx`, `PackageImportCard.tsx` (`selectedStarter` dry-run integration), and `apps/web/src/routes/builder-packages.tsx`.
   - 100% `en.json` / `ar.json` parity, logical Tailwind CSS only, `apps/web/src/test/m9a.gate.test.tsx` (`V117`–`V120`).
5. **Playwright E2E & Accessibility (`T9a.4`):**
   - `apps/web/e2e/m9a.dogfood.spec.ts` (`M87`–`M90`, including `@axe-core/playwright` WCAG AA in EN LTR & AR RTL).

---

## 2. Gate Command Evidence

- `pnpm format && pnpm format:check && pnpm typecheck && pnpm lint && pnpm verify:gate && pnpm build` — **PASSED** (`730/730` scenarios, `0` violations).
- `pnpm --filter @erp/shared test && pnpm --filter @erp/server exec vitest run --maxWorkers=2 && TZ=Pacific/Auckland pnpm --filter web test` — **PASSED** (`1` shared in `1` file, `580` server in `76` files, `132` web unit in `31` files).
- `docker compose down -v && docker compose up -d --wait && set -a && source .env && set +a && NODE_ENV=test SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test --workers=2 --fail-on-flaky-tests` — **PASSED** (`209 passed (7.4m)`, `0` flaky).
- `set -a && source .env && set +a && NODE_ENV=test SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test e2e/m9a.dogfood.spec.ts --repeat-each=2 --workers=1 --fail-on-flaky-tests` — **PASSED** (`8 passed (50.5s)`, `0` flaky).
