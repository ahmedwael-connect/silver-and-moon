# Milestone Review — M8a: App Packaging, Export/Import & Safe Versioned Upgrades

**Date:** 2026-12-03  
**Verdict:** `accepted` (CI green on `4ab1934`)

---

## 1. Scope & Deliverables Verified

1. **Brief, Registry & Memory (`T8a.0`):**
   - Closed `M7.5l` (`8fa0fa9`) in `docs/reviews/M7.5l.md` (`accepted`); archived `docs/briefs/M8a.md`; updated `scripts/verify-gate.mjs` (`B01`–`B14`, `V01`–`V112`, `M01`–`M82`, `696/696` scenarios); updated `docs/PROJECT_MEMORY.md` & `docs/PROJECT_STATE.md`.
2. **Shared Package Contracts (`T8a.1`):**
   - `packages/shared/src/packages.ts` (`SMAPP_FORMAT_VERSION = 1`, `SmappPackageSchema` with reserved `signature` slot for `M8b`, `canonicalizeSmappJson`, `compareSemver`, Export/Plan/Apply/History DTOs), re-exported via `index.ts`, and `errors.ts` (`PACKAGE_INVALID`, `PACKAGE_MISSING_DEPENDENCY`, `PACKAGE_DOWNGRADE_BLOCKED`, `PACKAGE_CONFIRMATION_REQUIRED`, `PACKAGE_SCOPE_CONFLICT`, `PACKAGE_NOT_FOUND`).
3. **Server: Migration `022` & Packaging Engine (`T8a.2`):**
   - `apps/server/src/db/migrations/022_packages.ts` (`_sys_package_installs`) registered in `migrate.ts` & `client.ts`.
   - `apps/server/src/packages/{errors,exporter,planner,applier,history}.ts` and `apps/server/src/routes/packages.ts` wired into `app.ts` (`POST /meta/apps/:appId/export`, `POST /meta/packages/plan`, `POST /meta/packages/apply`, `GET /meta/packages/history`).
   - Reused `applyModelChangeInTrx` (`metadata/rebuild/executor.ts`) and `createIndexInTrx` (`metadata/indexes.ts`) inside a single atomic transaction so `C38` and `B13` rollback guarantees hold.
   - Server gate tests `apps/server/test/m8a.packages.gate.test.ts` (`B05`–`B14`).
4. **Web: Builder → Packages UI (`T8a.3`):**
   - `apps/web/src/lib/api/packages.ts`, `query-keys.ts`, `PackageExportCard.tsx`, `PackageImportCard.tsx`, `PackageHistoryTable.tsx`, and `builder-packages.tsx`.
   - Wired into `BuilderShell.tsx`, `router.tsx`, and `en.json` / `ar.json` (100% key/placeholder parity).
   - Web unit gate tests `apps/web/src/test/m8a.gate.test.tsx` (`V109`–`V112`).
5. **E2E Gate & Accessibility (`T8a.4`):**
   - `apps/web/e2e/m8a.packages.spec.ts` (`M79`–`M82`, including `@axe-core/playwright` WCAG AA in EN LTR & AR RTL).

---

## 2. Gate Command Evidence

- `pnpm format && pnpm format:check && pnpm typecheck && pnpm lint && pnpm verify:gate && pnpm build` — **PASSED** (`696/696` scenarios, `0` violations, `0` lint errors).
- `pnpm --filter @erp/shared test && pnpm --filter @erp/server exec vitest run --maxWorkers=2 && TZ=Pacific/Auckland pnpm --filter web test` — **PASSED** (`1` shared in `1` file, `562` server in `74` files, `124` web unit in `29` files).
- `NODE_ENV=test SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test e2e/m8a.packages.spec.ts --repeat-each=2 --workers=1 --fail-on-flaky-tests` — **PASSED** (`8 passed (29.8s)`, `0` flaky).
- `docker compose down -v && docker compose up -d --wait && set -a && source .env && set +a && NODE_ENV=test SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test --workers=2 --fail-on-flaky-tests` — **PASSED** (`201 passed (7.7m)`, `0` flaky).
