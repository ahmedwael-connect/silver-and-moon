# Review of M5a — Sandboxed Scripting Runtime, Exact Decimal & Script Storage

- **Reviewed scope:** `T5a.0`–`T5a.6` (working tree / ready to commit on `main`)
- **Previous milestone commit:** `654ea71` (`M4.6`, CI confirmed green)
- **Reviewer:** Antigravity (CTO / Technical Project Manager hat)
- **Date:** 2026-11-26
- **Verdict:** **`accepted pending CI`** (all local gates, `T01`–`T16`, `pnpm verify:gate` `409/409`, `TZ=Pacific/Auckland` web unit `58/58`, and fresh-Postgres E2E `132/132` passed cleanly; formally closes when owner confirms GitHub Actions CI is green after push).

---

## 1. Evidence (Commands Run & Results)

1. `pnpm build` — **PASSED** (`@erp/shared`, `@erp/server` incl. `dist/scripting/worker.js`, `web` Vite bundle).
2. `pnpm typecheck` — **PASSED** (`packages/shared`, `apps/server`, `apps/web`).
3. `pnpm lint` — **PASSED** (`0` errors, `0` warnings).
4. `pnpm format:check` — **PASSED**.
5. `pnpm verify:gate` — **PASSED** (`409/409` registered scenario IDs verified; `0` skipped/focused/todo tests; `0` `any` / `eslint-disable`; `0` unconfined `fetch()`; `0` physical identifiers in `apps/web/src`; `0` physical CSS utilities in `apps/web/src`).
6. `pnpm --filter @erp/server test test/m5a.scripting.gate.test.ts` — **PASSED** (`16 passed (16)` in `3.13s`, including `T10` `SharedArrayBuffer` + `Atomics.wait` host-bridge spike in `147ms`, `T07` CPU timeout in `193ms`, `T08` memory limit in `120ms`, and `T16` production worker check).
7. `pnpm test` — **PASSED** (`409` server in `57` files, `1` shared in `1` file, `58` web unit in `11` files).
8. `TZ=Pacific/Auckland pnpm --filter web test` — **PASSED** (`58 passed (58)` in `11` files).
9. `docker compose down -v && docker compose up -d --wait && SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test --workers=2 --fail-on-flaky-tests` — **PASSED** (`132 passed (3.7m)`, `0` flaky).

### Totals Reconciliation

| Suite                      |  M4.6 Baseline | M5a New Scenarios | Expected |       Observed | Status      |
| -------------------------- | -------------: | ----------------: | -------: | -------------: | ----------- |
| Server (`apps/server`)     | 393 (56 files) | +16 (`T01`–`T16`) |      409 | 409 (57 files) | Exact match |
| Shared (`packages/shared`) |     1 (1 file) |                +0 |        1 |     1 (1 file) | Exact match |
| Web Unit (`apps/web`)      |  58 (11 files) |                +0 |       58 |  58 (11 files) | Exact match |
| Web E2E (`apps/web/e2e`)   | 132 (10 files) |                +0 |      132 | 132 (10 files) | Exact match |

---

## 2. Scenarios Verified

- **Scripting Runtime & Storage Gate (`apps/server/test/m5a.scripting.gate.test.ts`):**
  - `T01`–`T02`: Exact `BigInt` `Decimal` arithmetic (`0.1 + 0.2 === "0.3"`, rounding modes, errors) in `@erp/shared` and inside QuickJS.
  - `T03`: Migration `008_scripting.ts` (`_sys_scripts`, `_sys_script_versions` cascade, `_sys_script_logs` `SET NULL`).
  - `T04`: Restricted-subset TS compiler (`esbuild`) rejects `eval`, `Function`, `import`, `require`, `process`, `__proto__`, `constructor.constructor`, syntax errors, and >64 KiB sources.
  - `T05`–`T06`: Sandbox happy path (`ctx.record`, `Decimal`, `log.info`, deterministic `ctx.now()`) and `abort(code, message, fieldErrors)`.
  - `T07`–`T09`: CPU timeout rail, 2 MiB memory limit rail, blocked globals (`process`, `require`, `fetch`, `eval`), and frozen prototypes.
  - `T10`: `SharedArrayBuffer` + `Atomics.wait` synchronous host-call bridge spike (`147ms` round-trip).
  - `T11`: Log redaction (`[REDACTED]`) and 50-entry cap.
  - `T12`–`T16`: `/meta/scripts` CRUD, `baseRevision` concurrency (`409 PLAN_STALE`), immutable version history, dry-run `/test`, redacted `/logs`, `DELETE` preserving historical logs, and compiled production worker execution.

---

## 3. Open Items for the Owner

1. **Approve commit & push** of `M5a` and confirm GitHub Actions CI is green.
2. **Next milestone:** `M5b` — Data Engine SDK (`db.get`, `db.getMany`, `db.query`, `db.create`, `db.update`, `db.delete` over `SharedArrayBuffer`) + transactional lifecycle hooks (`before_*`/`after_*`).
