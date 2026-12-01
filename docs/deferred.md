# Deferred Ideas & Milestone Status

## Done

- **M1:** Metadata catalog tables (`_sys_apps`, `_sys_models`, `_sys_fields`, `_sys_relations`) and dynamic PostgreSQL schema/table creation engine.
- **M1 / CI:** GitHub remote connected and GitHub Actions CI pipeline running `typecheck`, `lint`, `format:check`, `test`, `web build`, and Playwright E2E.
- **M2:** Editing, renaming, dropping/archiving, and rebuilding models/fields (`planModelChange`, `applyModelChange`, `planArchiveModel`, `applyArchiveModel`, `renameApp`).
- **M2:** Circular / cross-model relation creation via `addField` in `applyModelChange`.
- **M3:** Generic Data API (`/data/:app/:model` CRUD, filter AST, sort, offset paging, `fields`, `expand`), runtime field registry, per-model role permissions (`_sys_permissions`, `PUT`/`GET`/`DELETE /meta/permissions`, `DEV_USERS`), and `select` option validation at runtime in `FIELD_RUNTIME_REGISTRY` (replacing SQL `CHECK` constraints so historical values remain readable).
- **M3.5:** Real authentication (`_sys_users`, `_sys_user_roles`, `_sys_sessions`, `_sys_login_attempts`, `_sys_auth_events`, `scrypt` password hashing, CSRF, throttling, Pino redaction, and `admin:create` CLI).
- **M3.6:** Multi-company foundation (`_sys_companies`, `_sys_user_companies`, `_sys_models.scope`, composite per-company uniqueness, `X-Company-Id` resolution, `applyCompanyScope` choke point, M2 rebuild parity) and auth hardening (`TRUST_PROXY`, `scrypt` concurrency cap, per-IP login rate limit).
- **M4.1:** Frontend foundation (`GET /catalog`, shared `ERROR_CODES`, typed API client, `HttpOnly` cookie session flow, `/c/:companyCode` switcher, catalog-driven app shell, state kit, and Playwright + axe-core E2E suite).
- **M4.2:** Record list views (`FILTER_OPERATORS_BY_FIELD_TYPE` shared contract, `getDisplayField` heuristic, exhaustive `CELL_RENDERERS` and `FILTER_VALUE_EDITORS`, string-exact decimal formatting, timezone-safe calendar date formatting, URL-driven list state with Zod + catalog validation, `@tanstack/react-table` manual-mode `DataTable`, quick search, filter builder with 20-result relation picker, column chooser with `localStorage` persistence, and single-shot stale-catalog recovery).
- **M4.3:** Record form views (`packages/shared/src/validators.ts` shared pure validators, `If-Match` optimistic concurrency + monotonic `updated_at`, exhaustive `FIELD_WIDGETS`, timezone-safe DST datetime conversion, searchable relation picker, `UnsavedChangesContext` guards, conflict dialog, and collapsible system info panel).
- **M4.4a–M4.4c:** Builder UI & Model Settings (`M4.4a` apps/models/wizard/structure/verify, `M4.4b` edit structure/remedies/rebase/hardening, `M4.4c` per-model `displayFieldId` and `defaultColumnIds` stored by field ID with rebuild `clear_setting` cleanup and `/catalog` exposure).
- **M4.5a:** Admin screens, Part 1 (shared Postgres Testcontainer + template DB harness, `GET /admin/users`, `GET /admin/users/:id`, `GET /admin/companies` `memberCount`, `GET /admin/companies/:id/members`, Settings shell, Users list/create/detail/reset-password/self-protection, Companies list/create/edit/members drawer).
- **M4.5b:** Admin screens, Part 2 (`GET /admin/roles`, `PUT /admin/roles/:role/permissions` atomic matrix replacement with `admin` protection & `permissions_updated` audit log, Effective Access on `/settings/users/:id`, `GET /admin/change-log`, `GET /admin/auth-events` with allow-list detail sanitization).
- **M4.5c:** Arabic translations (`ar.json` with 100% key/placeholder parity), `erp:lang` language switcher, `ar-EG-u-nu-latn` formatting, and full-app RTL QA (`V42`–`V46`, `I01`–`I08`, physical-CSS guard in `verify:gate`).
- **M4.6:** Self-hosting package (multi-stage `Dockerfile`, `deploy/Caddyfile`, `docker-compose.prod.yml`, `scripts/init-prod-env.mjs`, `scripts/backup.sh`, `scripts/restore.sh`, `docs/DEPLOY.md`, `LICENSE` AGPL-3.0, `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `O01`–`O06`, and live Docker smoke test).
- **M5a:** Sandboxed QuickJS scripting runtime, exact `BigInt` `Decimal`, migration `008_scripting.ts`, `esbuild` TS subset guard, `SharedArrayBuffer` host-call bridge (`T10`), and `/meta/scripts` CRUD/versions/logs/dry-run API (`T01`–`T16`).
- **M5b:** In-sandbox synchronous `db` SDK (`get`, `getMany`, `query`, `create`, `update`, `delete`), structured `__HOST_ERR__:` error bridge, transactional `ScriptDispatcher` (`before_*` / `after_*` hooks wired into `/data/:app/:model`), out-of-band log persistence, and recursion/DB/hook budgets (`T17`–`T28`).
- **M5c:** Declarative rules engine (`packages/shared/src/expression.ts` AST + `Decimal`, `_sys_rules`, `/meta/rules`, `ScriptDispatcher` pre-hook evaluation, `/catalog` `uiRules`, live `RecordFormEditor` UI conditions, `T29`–`T39`, `V47`–`V48`).
- **M6a:** UI Effect Protocol & Custom Action Buttons (`packages/shared/src/actions.ts`, `_sys_actions` migration `010`, `/meta/actions`, in-sandbox `ui` helper, `ActionExecutor`, `/data/.../actions/:actionName`, `/catalog` `actions`, `effect-runner.ts` + `ActionBar.tsx`, `M01`–`M12`, `V49`–`V50`).
- **M6b:** Transient Wizard Modals & Server `field_change` Events (`_sys_wizards` migration `011`, `/meta/wizards`, `WizardModal`, `openWizard`, read-only `field_change`, `M13`–`M24`, `V51`–`V52`).
- **M7a:** Script Editor (offline-capable lazy Monaco editor & diff viewer, live catalog `.d.ts` generator `GET /meta/scripts/types`, unsaved dry-run `POST /meta/scripts/:id/test`, `/builder/scripts`, `/builder/scripts/:scriptId`, Model Detail shortcut card, `T40`–`T49`, `V53`–`V56`).
- **M7b:** Builder UI for Declarative Rules (`ModelRulesCard`, `RuleEditorDialog`, `ExpressionInput`), Custom Actions (`ModelActionsCard`, `ActionEditorDialog`), and Transient Wizards (`/builder/wizards`, `/builder/wizards/:wizardId`, `WizardPreviewModal`, `V57`–`V60`, `M25`–`M30`).
- **M7.5a:** Persistent field `defaultValue` across all 7 non-relation field types, blank-required-text guard on `POST`/`PATCH`, M2 `metadata_only` classification, race-safe sequences (`012_sequences.ts`, `/meta/sequences`, `seq.next`), `/catalog` `defaultValue` & `autoSequence`, and `/builder/sequences` UI (`D37`–`D46`, `V61`–`V64`, `M31`–`M34`).
- **M7.5b:** Record History (Audit Trail) & Soft Delete (Archive & Restore): `_sys_record_history` & `_sys_record_archives` (`013_history_and_archives.ts`), logical `apiName` field diffs, `GET /data/:app/:model/:id/history`, `softDelete` model setting preserved across M2 rebuilds, `DELETE`/`POST /archive`/`POST /restore` with `If-Match`, `?archived=active|all|only`, `RecordHistoryPanel`, and archived read-only UX (`D47`–`D56`, `V65`–`V68`, `M35`–`M38`).
- **M7.5c:** Status Workflows (State Machines, Guards, Locked States & Transition Actions): `_sys_workflows` (`014_workflows.ts`), `/meta/models/:modelId/workflow`, `POST /data/:app/:model/:id/transitions/:transitionName` with `allowedRoles`/`guardExpr`/`confirm` round-trip/transactional `action` scripts, `initialState`/`WORKFLOW_STATE_PROTECTED`/`RECORD_STATE_LOCKED` enforcement in `RecordService` & SDK, role-filtered `/catalog` `workflow`, `WorkflowStatusBar`, locked-state read-only UX, and Builder `ModelWorkflowCard` (`D57`–`D66`, `V69`–`V72`, `M39`–`M42`).
- **M7.5d:** Transactional Outbox, Background Jobs & Scheduled Scripts: `_sys_scheduled_jobs` & `_sys_jobs` (`015_jobs_and_schedules.ts`), pure 5-field UTC cron parser in `@erp/shared`, `JobService` (`SKIP LOCKED` + `dedupeKey` idempotency + `retry`/`cancel`), `JobWorker` (lease reclamation, cron `tickScheduler`, exponential backoff & dead-lettering), `/meta/schedules` & `/admin/jobs` routes, `jobs.enqueue` in QuickJS SDK + `typegen.ts`, `/builder/schedules`, and `/settings/jobs` (`T50`–`T59`, `V73`–`V76`, `M43`–`M46`).

## Still deferred

- **Deferred from M4.4a/M4.4b/M4.4c:** Multi-field display templates (`"{number} - {customer}"`), per-user or per-role default columns, default sort or default filters, system columns (`createdAt`, `updatedAt`, etc.) in model default columns, settings import/export (`M8`), drag-and-drop field reordering (keyboard Move up / Move down buttons only), changing a model's scope (immutable), moving a model between apps, restoring/purging archived fields, rename-impact analysis for scripts/integrations (M5; M4.4b shows a warning only), translating server-generated English plan descriptions (displayed as sent), bulk data fixes/editing record data from blocked remedies, and visual layout of forms, views, or workflows.
- **Lazy (on-demand) total counts for very large tables:** `M4.2` list views always pass `withTotal=true`; lazy or estimated counts for massive tables and virtualized rows (beyond the 100-row page cap) are deferred.
- **Bulk list actions & alternative views:** Bulk selection/actions, CSV/Excel import/export, saved views, group by, aggregates, and kanban views are deferred.
- **Deferred from M4.3:** Builder-configured form layouts/sections/tabs and text widget variants (multi-line, rich text, toggles vs radio), "Save and new", duplicate record, inline create in relation picker, and internal identifier renaming (`@erp/*`, `erp_session`, `erp:` localStorage prefix, Docker names — deferred to M4.6/M8).
- **Known M4.1 UI limitation:** A user with **no company memberships** can still access `shared` models via the HTTP Data API, but the UI routes company views under `/c/:companyCode/...` and displays a "no company access, ask an administrator" page. Shared-model-only UI without a company is deferred.
- **i18n / RTL & Dark Mode:** Groundwork (`i18next` `t()` keys and logical CSS utilities + `dir` attribute plumbing) lands in M4.1; Arabic translation, RTL visual QA, and dark mode are deferred.
- **M5c:** Declarative rules engine (field validations, defaults, computed expressions).
- **Beyond M3.6:**
  - Per-company roles (roles remain global in v1), consolidated multi-company views, and intercompany transactions.
  - Company hierarchy (`_sys_companies.parent_id` is reserved and unused) and hard-deleting companies (deactivate only).
  - Changing a model's `scope` after creation (`SCOPE_IMMUTABLE`).
  - PostgreSQL Row-Level Security (RLS) and composite foreign keys `(company_id, target_id)` (deferred to a hardening pass).
  - Multi-factor authentication (MFA), SSO / OAuth / OIDC / SAML.
  - Email flows (verification, "forgot password" links, invitations).
  - API keys / personal access tokens, self-registration, breached-password lists, CAPTCHA, IP allow lists.
  - Security headers (`helmet`) hardening pass and per-user session management UI.
  - `created_by` / `updated_by` UUID foreign keys to `_sys_users` (kept as `text` to preserve compatibility with M0–M3 dev-user records).
  - Field-level and row-level permissions.
  - Filtering through relations (`customer.country = "EG"`), full-text search, aggregates, and `GROUP BY`.
  - Bulk create/update/delete and import/export.
  - User-defined indexes and keyset (cursor) pagination.
  - Restoring or purging archived `z_` columns and `zm_` tables.
  - Zero-downtime rewrites for very large tables (M2 emits a `> 1,000,000` row warning only).
  - Moving a model to another app, app archive, and merging models.
  - Production-grade `node` version switching / CI matrix if multiple Node versions are supported later.
