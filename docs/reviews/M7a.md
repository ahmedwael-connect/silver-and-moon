# Review of M7a — Script Editor

- **Reviewed scope:** `T7a.0`–`T7a.5` (working tree / ready to commit on `main`)
- **Previous milestone commit:** `a0eed90` (`M6b`, CI confirmed green)
- **Reviewer:** Antigravity (CTO / Technical Project Manager hat)
- **Date:** 2026-11-27
- **Verdict:** **`accepted pending CI`** (all local gates, `T40`–`T49`, `V53`–`V56`, `pnpm verify:gate` `476/476`, `TZ=Pacific/Auckland` web unit `68/68`, fresh-Postgres E2E `143/143`, and `m7a.script-editor.spec.ts --repeat-each=2` `12/12` passed cleanly; formally closes when owner confirms GitHub Actions CI is green after push).

---

## 1. Evidence (Commands Run & Results)

1. `pnpm format && pnpm format:check && pnpm typecheck && pnpm lint && pnpm verify:gate` — **PASSED** (`476/476` registered scenario IDs verified; `0` violations; `0` lint errors).
2. `pnpm build` — **PASSED** (`@erp/shared`, `@erp/server`, `web` Vite bundle with local `editor.worker` & `ts.worker`).
3. `pnpm test` — **PASSED** (`455` server in `62` files, `1` shared in `1` file, `68` web unit in `15` files).
4. `TZ=Pacific/Auckland pnpm --filter web test` — **PASSED** (`68 passed (68)` in `15` files).
5. `docker compose down -v && docker compose up -d --wait && SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test --workers=2 --fail-on-flaky-tests` — **PASSED** (`143 passed`, `0` flaky).
6. `SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test e2e/m7a.script-editor.spec.ts --repeat-each=2 --fail-on-flaky-tests` — **PASSED** (`12 passed (40.4s)`, `0` flaky).

### Totals Reconciliation

| Suite                      |   M6b Baseline | M7a New Scenarios | Expected |       Observed | Status      |
| -------------------------- | -------------: | ----------------: | -------: | -------------: | ----------- |
| Server (`apps/server`)     | 451 (61 files) |  +4 (`T40`–`T43`) |      455 | 455 (62 files) | Exact match |
| Shared (`packages/shared`) |     1 (1 file) |                +0 |        1 |     1 (1 file) | Exact match |
| Web Unit (`apps/web`)      |  64 (14 files) |  +4 (`V53`–`V56`) |       68 |  68 (15 files) | Exact match |
| Web E2E (`apps/web/e2e`)   | 137 (13 files) |  +6 (`T44`–`T49`) |      143 | 143 (14 files) | Exact match |

---

## 2. Scenarios Verified

- **Server Gate (`apps/server/test/m7a.script-editor.gate.test.ts`):**
  - `T40`: `generateScriptTypeDefinitions` & `GET /meta/scripts/types` emit ambient SDK (`Decimal`, `log`, `abort`, `ui`, `db`, `ctx`), logical API names only (zero physical `a_`/`m_`/`f_` names), field types, nullable optional fields, system fields (`company_id` only when `scope === "company"`), and safe escaping.
  - `T41`: `GET /meta/scripts/types` narrows `ctx.record`/`ctx.previous` when `modelId` is supplied, includes `changedField` for `field_change`, and rejects non-admin callers (`403`).
  - `T42`: `POST /meta/scripts/:id/test` with unsaved `sourceTs` executes in-memory without mutating `_sys_scripts` or `_sys_script_versions`.
  - `T43`: `POST /meta/scripts/:id/test` with invalid unsaved `sourceTs` returns `400 SCRIPT_SYNTAX_ERROR` / `SCRIPT_FORBIDDEN_CONSTRUCT` without persisting.
- **Web Unit (`apps/web/src/test/m7a.gate.test.tsx`):**
  - `V53`: `SCRIPT_STARTER_TEMPLATES` and `parseSampleJsonObject` (rejects malformed JSON, arrays, primitives).
  - `V54`: `parseWatchFieldsInput`, `isScriptDirty`, and `MONACO_TS_DIAGNOSTICS_OPTIONS`.
  - `V55`: `apps/web/src/lib/api/scripts.ts` Zod boundary validation.
  - `V56`: `ScriptTestPanel` validation and dry-run rendering.
- **Web E2E (`apps/web/e2e/m7a.script-editor.spec.ts`):**
  - `T44`: `/builder/scripts` filters by app/model, creates a new script via dialog, navigates to `/builder/scripts/:scriptId`.
  - `T45`: Monaco code editing, unsaved Test Runner execution, Save persistence across reload, and dirty-navigation guard.
  - `T46`: Versions & Diff tab with Monaco `DiffEditor` and 1-click "Load into editor" restore.
  - `T47`: Execution Logs tab and Model Detail "Scripts" shortcut card with pre-filled "New script" dialog.
  - `T48`: `@axe-core/playwright` 0 violations on `/builder/scripts` and `/builder/scripts/:scriptId` + zero external CDN requests during Monaco load.
  - `T49`: Arabic RTL (`dir="rtl"`) shell with `dir="ltr"` Monaco code canvas + `@axe-core/playwright` 0 violations.
