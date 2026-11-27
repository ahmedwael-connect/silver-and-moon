# Milestone Brief: M6b — Transient Wizard Modals & Server `field_change` Events

- **Status:** Approved by CTO/Orchestrator on 2026-11-27
- **Prerequisites:** `M6a` (`41b70eb`) accepted and CI green
- **Scenario Prefixes:** `M` (`M13`–`M24`), `V` (`V51`–`V52`)

---

## Goal

Extend the M6a UI Effect Protocol with transient wizard modals (`ui.openWizard`, `_sys_wizards`, `/meta/wizards`, `POST /data/:app/wizards/:wizardName/submit`, `WizardModal`) and server-authoritative read-only `field_change` events (`watch_fields` on `_sys_scripts`, `POST /data/:app/:model/field-change`, debounced `RecordFormEditor` integration).

---

## Locked M6b Decisions

1. **Shared Wizard, `openWizard` & `field_change` Contracts (`packages/shared`):**
   - Extend `UI_EFFECT_TYPES` and `UiEffectSchema` with `openWizard` (`{ type: "openWizard", wizard: ApiNameSchema, initialValues?: Record<string, unknown> }`).
   - New `packages/shared/src/wizards.ts`: `WizardFieldSchema` (8 field types, no duplicate `apiName` across fields, no system column names), `WizardDtoSchema`, `CatalogWizardSchema` (zero internal IDs), `CreateWizardInputSchema`, `UpdateWizardInputSchema`, `WizardSubmitInputSchema`, `FieldChangeInputSchema`, `FieldChangeResponseSchema`.
   - Extend `ScriptDtoSchema`, `CreateScriptInputSchema`, `UpdateScriptInputSchema` with optional `watchFields: string[] | null`.
   - Extend `CatalogAppSchema` with optional `wizards?: CatalogWizard[]` and `CatalogModelSchema` with optional `fieldChangeFields?: string[]`.
   - Error codes: `WIZARD_NOT_FOUND`, `WIZARD_NAME_TAKEN`, `SCRIPT_READ_ONLY` (with EN/AR i18n parity + `wizards.*` UI copy).
2. **Storage & Admin API (`011_wizards.ts`, `/meta/wizards`):**
   - `_sys_wizards` table with unique `(app_id, name)`, FK `app_id -> _sys_apps(id) on delete cascade`, FK `script_id -> _sys_scripts(id) on delete restrict`.
   - Alter `_sys_scripts` adding nullable `watch_fields jsonb`.
   - `/meta/wizards` (`GET`, `POST`, `GET /:wizardId`, `PATCH /:wizardId`, `DELETE /:wizardId`) behind `adminPreHandlers`, validating `appId`, `scriptId` belongs to `appId` and has `trigger === "action"`, field configs, duplicate field names, and `baseRevision` concurrency (`409 PLAN_STALE`).
3. **Runtime Execution & `/catalog` (`worker.ts`, `sdk-handlers.ts`, `wizards/executor.ts`, `catalog.ts`):**
   - `ui.openWizard(wizard, initialValues)` in QuickJS worker (up to 20-effect cap).
   - `readOnly?: boolean` on `createSdkHostHandlers`: when `true`, `db.create`, `db.update`, `db.delete` throw `ScriptError("SCRIPT_READ_ONLY", ..., 400)`.
   - `WizardExecutor.submitWizard`: validates `allowedRoles`, validates `input.values` against `wizard.fields` via `@erp/shared` validators BEFORE spawning QuickJS (`400 VALIDATION_FAILED`), runs inside `db.transaction()` with `ScriptDispatcher`, rolls back on non-`"ok"` status, flushes `_sys_script_logs` in `finally`.
   - `WizardExecutor.runFieldChange`: resolves `runtime`, enforces `read` permission and `companyId`, runs enabled `field_change` scripts matching `watch_fields === null || watch_fields.includes(input.field)` in `readOnly: true` SDK mode, merges plain-object return values (blocking system fields), collects `uiEffects`, logs to `_sys_script_logs`.
   - `CatalogService.getCatalog`: aggregates enabled `_sys_wizards` in Query 1 (`_sys_apps`) and `field_change` `watch_fields` in Query 2 (`_sys_models`), preserving `K10` (`<= 4` SQL queries).
4. **Web UI (`WizardModal` & Debounced `field_change`):**
   - `WizardModal` builds a synthetic `CatalogModel` from `CatalogWizard` using `FIELD_WIDGETS` + `buildFormSchema`, renders in Radix `Dialog`, maps `VALIDATION_FAILED` details inline, and runs returned `uiEffects`.
   - `ActionBar` & `effect-runner.ts` wire `openWizard` on both `record-form.tsx` and `record-list.tsx`.
   - `record-form.tsx` debounces (`300ms`) `triggerFieldChange` only when `shouldTriggerFieldChange(model.fieldChangeFields, changedField)` is true, ignores stale out-of-order responses via `requestSeqRef`, merges returned values via `mergeFieldChangeValues`, and runs returned `uiEffects`.

---

## Acceptance Checklist (`M13`–`M24`, `V51`–`V52`)

- `M13`: Admin `/meta/wizards` CRUD, `scriptId` validation (`trigger === "action"` and same `appId`), field config & duplicate field name validation, `WIZARD_NAME_TAKEN` (`409`), and `baseRevision` conflict (`409 PLAN_STALE`).
- `M14`: `/catalog` exposes permitted `wizards` on apps (no internal IDs, filtered by `allowedRoles`) and `fieldChangeFields` on models, preserving `K10` (`<= 4` SQL queries).
- `M15`: Action script emits `ui.openWizard(wizard, initialValues)` (up to 20-effect cap).
- `M16`: `POST /data/:app/wizards/:wizardName/submit` validates `input.values` against `wizard.fields` (`400 VALIDATION_FAILED`) before spawning QuickJS, executes script transactionally, and returns `{ data: null, result, uiEffects }`.
- `M17`: `submitWizard` enforces `allowedRoles`, disabled wizard (`404 WIZARD_NOT_FOUND`), and rolls back `db.*` writes on `abort()` while flushing `_sys_script_logs`.
- `M18`: `POST /data/:app/:model/field-change` runs matching `field_change` scripts (`watch_fields` filter), merges returned field updates (blocking system fields), and returns `{ values, uiEffects }`.
- `M19`: `field_change` scripts run in read-only SDK mode (`db.create`/`update`/`delete` throw `SCRIPT_READ_ONLY`), while `db.get`/`getMany`/`query` work normally under user permissions & company isolation.
- `M20`: `field_change` enforces `read` permission and `companyId` (`NO_COMPANY_ACCESS`) on `company`-scoped models, and logs runs to `_sys_script_logs`.
- `M21`: `field_change` `watch_fields` `null` (wildcard) vs explicit array filtering and `name ASC` execution order.
- `M22`: `WizardModal` / `submitWizard` handles `confirm` re-submission (`{ confirmed: true }`) and `uiEffects`.
- `M23`: E2E action button opens `WizardModal` (`openWizard`), validates/submits wizard, mutates target record, shows toast/refresh + `@axe-core/playwright` 0 violations.
- `M24`: E2E `field_change` in `RecordFormEditor` auto-computes dependent field & shows `toast`/`highlightField` on debounced change + `@axe-core/playwright` 0 violations.
- `V51`: Pure web unit tests for `shouldTriggerFieldChange` and `mergeFieldChangeValues`.
- `V52`: Pure web unit tests for `executeUiEffects` `openWizard` handling and `WizardModal` synthetic model/validation.
