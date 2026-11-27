# Milestone Brief: M7a — Script Editor

- **Status:** Approved by CTO/Orchestrator on 2026-11-27
- **Prerequisites:** `M6b` (`a0eed90`) accepted and CI green
- **Scenario Prefixes:** `T` (`T40`–`T49`), `V` (`V53`–`V56`)

---

## Goal

Provide an offline-capable, TypeScript-aware Monaco Script Editor inside the Admin Builder (`/builder/scripts` and `/builder/scripts/:scriptId`) with live catalog `.d.ts` IntelliSense, unsaved in-memory test/dry-run execution, side-by-side version diffing with 1-click restore, execution log inspection, and a Model Detail scripts shortcut.

---

## Locked M7a Decisions

1. **M7a / M7b Split:**
   - `M7a` delivers the **Script Editor** (Monaco integration, live catalog `.d.ts` generation, unsaved dry-run, scripts list, script editor workspace, version diff, execution logs, model detail shortcut).
   - `M7b` delivers the **Builder UI for Rules, Actions & Wizards**.
2. **Offline-First Local Monaco (`monaco-editor` + `@monaco-editor/react`):**
   - Lazy-loaded via `React.lazy` + `Suspense` so non-builder routes pay zero bundle cost.
   - Locally configured via `loader.config({ monaco })` and Vite `?worker` imports (`editor.worker?worker`, `ts.worker?worker`). Zero external CDN requests.
   - Code and diff surfaces are wrapped in `dir="ltr"` so TypeScript code always renders LTR in Arabic RTL mode.
3. **Navigation & Access:**
   - Builder sidebar "Scripts" link (`/builder/scripts`, `/builder/scripts/:scriptId`) plus a "Scripts" shortcut section on each Model detail page (`/builder/apps/:app/models/:model`) with a pre-filled "New script" trigger.
   - Admin-only (`RequireAdmin` on web, `adminPreHandlers` on server).
4. **Live Catalog `.d.ts` & Unsaved Dry-Run (`T7a.1`–`T7a.2`):**
   - `GET /meta/scripts/types` (`adminPreHandlers`, registered before `/meta/scripts/:scriptId`) accepts optional `appId`, `modelId`, `trigger` and returns `{ dts, generatedAt }`.
   - Pure `generateScriptTypeDefinitions` maps active apps/models/fields using **logical API names only** (never physical `a_`/`m_`/`f_` names — Invariant #5), narrows `ctx.record` and `ctx.previous` when `modelId` is provided, includes `ctx.changedField` for `field_change`, and safely escapes/quotes identifiers and literals.
   - `POST /meta/scripts/:id/test` accepts optional unsaved `sourceTs` (compiled and executed in-memory without mutating `_sys_scripts` or `_sys_script_versions`).
5. **Test Panel & Version Diff (`T7a.4`):**
   - Test Runner accepts JSON `record` and `previous` inputs (`parseSampleJsonObject` rejects malformed JSON, arrays, primitives).
   - Versions & Diff tab uses side-by-side Monaco `DiffEditor` with 1-click "Load into editor" restore into the dirty editor buffer.

---

## Acceptance Checklist (`T40`–`T49`, `V53`–`V56`)

- `T40`: `generateScriptTypeDefinitions` & `GET /meta/scripts/types` emits ambient SDK (`Decimal`, `log`, `abort`, `ui`, `db`, `ctx`), logical API names only (zero `a_`/`m_`/`f_` physical names), field type mappings, nullable optional fields, system fields (`company_id` only when `scope === "company"`), and safe escaping.
- `T41`: `GET /meta/scripts/types` narrows `ctx.record`/`ctx.previous` when `modelId` is provided, includes `changedField` for `field_change`, and rejects non-admin callers (`403`).
- `T42`: `POST /meta/scripts/:id/test` with unsaved `sourceTs` compiles and executes the unsaved source in-memory without mutating `_sys_scripts` or `_sys_script_versions`.
- `T43`: `POST /meta/scripts/:id/test` with invalid unsaved `sourceTs` returns `400 SCRIPT_SYNTAX_ERROR` or `SCRIPT_FORBIDDEN_CONSTRUCT` without persisting changes.
- `T44`: E2E Builder Scripts list (`/builder/scripts`) filters by app/model/trigger/enabled, creates a new script via dialog, and navigates to `/builder/scripts/:scriptId`.
- `T45`: E2E Script Editor edits code in Monaco, tests unsaved code in Test Runner (`POST /meta/scripts/:id/test`), saves (`Cmd/Ctrl+S` or Save button), and verifies persistence + dirty-navigation guard.
- `T46`: E2E Versions & Diff tab renders side-by-side Monaco `DiffEditor` between versions and restores an older version via 1-click "Load into editor".
- `T47`: E2E Execution Logs tab displays script run logs and Model Detail page (`/builder/apps/:app/models/:model`) shows the "Scripts" shortcut card with pre-filled "New script" creation.
- `T48`: E2E `@axe-core/playwright` WCAG AA check (0 violations) on `/builder/scripts` and `/builder/scripts/:scriptId` + zero external CDN requests during Monaco load.
- `T49`: E2E Arabic RTL check on `/builder/scripts/:scriptId` verifying `dir="rtl"` shell with `dir="ltr"` Monaco code canvas + `@axe-core/playwright` 0 violations.
- `V53`: Pure unit tests for `SCRIPT_STARTER_TEMPLATES` and `parseSampleJsonObject` (rejects malformed JSON, arrays, primitives).
- `V54`: Pure unit tests for `parseWatchFieldsInput`, `isScriptDirty`, and `MONACO_TS_DIAGNOSTICS_OPTIONS`.
- `V55`: Web API client tests for `apps/web/src/lib/api/scripts.ts` Zod validation.
- `V56`: Web component tests for `ScriptTestPanel` / `CreateScriptDialog` / `ScriptVersionsPanel` validation & interactions.
