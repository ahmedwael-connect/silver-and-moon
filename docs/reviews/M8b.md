# Milestone Review — M8b: Ed25519 Signed & Locked Paid Apps, Safe Additive Extensions & Offline License Keys

**Date:** 2026-12-03  
**Verdict:** `accepted` (`b57f879` CI green)

---

## 1. Scope & Deliverables Verified

1. **Governance & Registry (`T8b.0`):**
   - Closed `M8a` (`4ab1934`) in `docs/reviews/M8a.md` (`accepted`); archived `docs/briefs/M8b.md`; updated `scripts/verify-gate.mjs` (`B01`–`B24`, `V01`–`V116`, `M01`–`M86`, `714/714` scenarios); updated `docs/PROJECT_MEMORY.md` & `docs/PROJECT_STATE.md`.
2. **Shared Signing, Lock & License Contracts (`T8b.1`):**
   - `packages/shared/src/packages.ts` (`SmappSignatureSchema`, `getSmappSigningPayload`, sealed `SmappScriptSchema`, `SmappLicensePayloadSchema`, `SmappLicenseTokenSchema`, `AppLicenseDtoSchema`, `UpsertAppLicenseInputSchema`, extended `PackagePlanResponseSchema`), `errors.ts` (`APP_LOCKED`, `PACKAGE_SIGNATURE_INVALID`, `PACKAGE_KEY_UNTRUSTED`, `PACKAGE_PUBLISHER_MISMATCH`, `PACKAGE_LICENSE_REQUIRED`, `PACKAGE_LICENSE_INVALID`, `PACKAGE_LICENSE_EXPIRED`), and optional lock/managed/sealed DTO fields across Builder contracts.
3. **Server: Migration `023`, Crypto/Licenses/Locks Engine & Publisher CLIs (`T8b.2`):**
   - `apps/server/src/db/migrations/023_signed_locked_packages.ts` (`_sys_app_licenses`, `_sys_apps` lock/publisher columns, `package_managed` on 12 metadata tables, `sealed` on `_sys_scripts`) registered in `migrate.ts` & `client.ts`.
   - `apps/server/src/config.ts` & `.env.example`: `PACKAGE_TRUSTED_PUBLIC_KEYS` JSON array.
   - `apps/server/src/packages/{crypto,licenses,locks}.ts`, updated `exporter.ts`, `planner.ts`, `applier.ts`, and `routes/packages.ts` (`GET /meta/packages/licenses`, `PUT /meta/apps/:appId/license`, `DELETE /meta/apps/:appId/license`).
   - Publisher CLIs in `apps/server/src/cli/package-{keygen,sign,license}.ts` + `apps/server/package.json` scripts.
   - Server gate tests `apps/server/test/m8b.signed-locked.gate.test.ts` (`B15`–`B24`).
4. **Web: Builder UI for Signed/Locked Apps & Offline Licenses (`T8b.3`):**
   - `apps/web/src/lib/api/packages.ts`, `query-keys.ts`, `PackageImportCard.tsx` (signature & locked badges + license token input), `PackageLicensesCard.tsx` (`role="region" tabIndex={0}` table + install/renew/remove), and locked/vendor-managed/sealed badges & read-only guards in Builder while keeping additive "+ Add …" controls enabled, with 100% `en.json` / `ar.json` parity.
   - Web unit gate tests `apps/web/src/test/m8b.gate.test.tsx` (`V113`–`V116`).
5. **E2E Gate & Accessibility (`T8b.4`):**
   - `apps/web/e2e/m8b.signed-locked.spec.ts` (`M83`–`M86`, including `@axe-core/playwright` WCAG AA in EN LTR & AR RTL).

---

## 2. Gate Command Evidence

- `pnpm format && pnpm format:check && pnpm typecheck && pnpm lint && pnpm verify:gate && pnpm build` — **PASSED** (`714/714` scenarios, `0` violations).
- `pnpm --filter @erp/shared test && pnpm --filter @erp/server exec vitest run --maxWorkers=2 && TZ=Pacific/Auckland pnpm --filter web test` — **PASSED** (`1` shared in `1` file, `572` server in `75` files, `128` web unit in `30` files).
- `docker compose down -v && docker compose up -d --wait && set -a && source .env && set +a && NODE_ENV=test SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test --workers=2 --fail-on-flaky-tests` — **PASSED** (`205 passed (7.2m)`, `0` flaky).
- `NODE_ENV=test SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test e2e/m8b.signed-locked.spec.ts --repeat-each=2 --workers=1 --fail-on-flaky-tests` — **PASSED** (`8 passed`, `0` flaky).
