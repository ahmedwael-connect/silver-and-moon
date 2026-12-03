# Milestone Brief — M8a: App Packaging, Export/Import & Safe Versioned Upgrades

**Status:** In Progress  
**Depends on:** `M7.5l` (`8fa0fa9`), `M2` (`planModelChange`/`applyModelChange`), `M4.4a` (`BuilderShell`), `M7.5k` (`_sys_indexes`, `_sys_dashboards`)  
**Scenario IDs:** `B05`–`B14` (Server integration), `V109`–`V112` (Web unit), `M79`–`M82` (E2E UI & accessibility verification)  
**DB Migration:** `022_packages.ts` (`_sys_package_installs`)  
**New npm dependencies:** None (zero new dependencies)

---

## 1. Locked Decisions

1. **Zero new npm dependencies:**
   - Canonical JSON serialization, semver comparison, SHA-256 checksums (`node:crypto`), package export/plan/apply engine, and `.smapp` UI all use existing `@erp/shared`, Fastify, Kysely, Zod, and React primitives.
2. **Canonical `.smapp` Package Format (`SMAPP_FORMAT_VERSION = 1`):**
   - Pure logical representation (`apiName`, `label`, `scope`, `fields`, `settings`, `indexes`, `sequences`, `workflows`, `rules`, `scripts`, `actions`, `wizards`, `printTemplates`, `dashboards`, `schedules`, optional `permissions`, and optional `signature` metadata slot reserved for `M8b`).
   - Zero physical `a_`/`m_`/`f_`/`ixu_` names, zero internal UUIDs, zero record data, zero users, zero API keys, and zero webhook secrets.
   - `canonicalizeSmappJson(pkg)` produces deterministic key-sorted JSON; `compareSemver(incoming, current)` returns `"upgrade" | "same" | "downgrade"`.
3. **Migration `022_packages.ts`:**
   - `_sys_package_installs`: `id` uuid PK default `gen_random_uuid()`, `app_id` text NOT NULL FK `_sys_apps(id)` ON DELETE CASCADE, `app_api_name` text NOT NULL, `package_version` text NOT NULL, `previous_version` text NULL, `mode` text NOT NULL, `checksum_sha256` text NOT NULL, `summary_json` jsonb NOT NULL DEFAULT `'{}'::jsonb`, `installed_by` text NULL, `installed_at` timestamptz NOT NULL DEFAULT now(); index on `(app_id, installed_at DESC)`.
4. **Additive-Only Safe Upgrades & TOCTOU Protection:**
   - `planner.ts` validates the package, checks cross-app dependencies (`PACKAGE_MISSING_DEPENDENCY`), detects `install` vs `upgrade`, compares semver (`same` -> warning; `downgrade` -> blocker unless `allowDowngrade: true`), checks model scope (`PACKAGE_SCOPE_CONFLICT`), builds **additive** `DesiredModelSpec` per existing model (preserving customer-added fields and settings), and runs real M2 `planModelChange` to collect schema steps & warnings.
   - `applier.ts` re-runs `planAppPackage` inside the apply flow to prevent TOCTOU drift, enforces blockers / `allowDowngrade` / `confirmWarnings`, applies in dependency-safe order (app, 2-pass new models + M2 `applyModelChange` for existing models, settings, indexes, sequences, scripts with `_sys_script_versions` snapshot on update, workflows, rules, actions, wizards, print templates, dashboards, schedules, optional non-destructive role permissions, `_sys_package_installs` audit row, catalog cache invalidation).
5. **Admin Routes (`routes/packages.ts`):**
   - All `adminPreHandlers`: `POST /meta/apps/:appId/export`, `POST /meta/packages/plan`, `POST /meta/packages/apply`, `GET /meta/packages/history`.
6. **Builder Packages UI (`/builder/packages`):**
   - `PackageExportCard`, `PackageImportCard`, `PackageHistoryTable` inside `BuilderShell`, with 100% EN/AR i18n parity, logical Tailwind CSS only, and `@axe-core/playwright` WCAG AA compliance in EN LTR & AR RTL.

---

## 2. Scenario Matrix (`B05`–`B14`, `V109`–`V112`, `M79`–`M82`)

| ID     | Surface    | Description                                                                                                                                                                                                                                         |
| ------ | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `B05`  | Server     | `POST /meta/apps/:appId/export`: canonical `.smapp` JSON, zero physical `a_`/`m_`/`f_`/`ixu_` names, zero UUIDs/records/secrets, deterministic SHA-256, auto-detected dependencies                                                                  |
| `B06`  | Server     | `POST /meta/packages/plan` (fresh install): detects `install` mode, reports models/fields/automation counts, zero blockers                                                                                                                          |
| `B07`  | Server     | `POST /meta/packages/apply` (fresh install): creates app, 2-pass models with intra-package relations, indexes, sequences, scripts, workflows, rules, actions, wizards, print templates, dashboards, schedules, permissions, `_sys_package_installs` |
| `B08`  | Server     | Dependency & scope checks: missing cross-app dependency -> `PACKAGE_MISSING_DEPENDENCY` blocker; model scope mismatch -> `PACKAGE_SCOPE_CONFLICT` blocker                                                                                           |
| `B09`  | Server     | Semver upgrade & downgrade policy: `same` emits warning (`PACKAGE_CONFIRMATION_REQUIRED` if unconfirmed); `downgrade` blocks (`PACKAGE_DOWNGRADE_BLOCKED`) unless `allowDowngrade: true`                                                            |
| `B10`  | Server     | Additive-only upgrade preserves customer-added fields/data and runs real M2 `planModelChange`/`applyModelChange` for incoming field additions & safe updates                                                                                        |
| `B11`  | Server     | Script version snapshot on upgrade: updating an existing script creates a `_sys_script_versions` snapshot before updating `source_ts`                                                                                                               |
| `B12`  | Server     | Non-destructive permissions & `GET /meta/packages/history`: `applyPermissions: true` inserts missing role permissions without overwriting existing ones; history returns audit rows                                                                 |
| `B13`  | Server     | TOCTOU & rollback safety: failing mid-apply rolls back cleanly with zero partial app/model/install rows                                                                                                                                             |
| `B14`  | Server     | Invalid package & auth guard: malformed `.smapp` -> `400 PACKAGE_INVALID`; non-admin receives `403 FORBIDDEN`                                                                                                                                       |
| `V109` | Web unit   | `@erp/shared` `SmappPackageSchema`, `canonicalizeSmappJson`, `compareSemver`, and M8a error codes                                                                                                                                                   |
| `V110` | Web unit   | `PackageExportCard`: app selector, semver validation, permissions toggle, export download trigger                                                                                                                                                   |
| `V111` | Web unit   | `PackageImportCard`: file upload -> auto dry-run plan preview, blockers/warnings display, confirmation checkboxes, apply trigger                                                                                                                    |
| `V112` | Web unit   | `PackageHistoryTable` (`role="region" tabIndex={0}`) & 100% `en.json` / `ar.json` parity (`errors.*` + `builder.packages.*`)                                                                                                                        |
| `M79`  | E2E        | Admin exports an app from `/builder/packages` as `.smapp` JSON                                                                                                                                                                                      |
| `M80`  | E2E        | Admin imports `.smapp` into a clean target (or new app), inspects dry-run plan, and applies install; records work at runtime                                                                                                                        |
| `M81`  | E2E        | Admin upgrades app with v1.1.0 package while preserving customer-added field and views `_sys_package_installs` history                                                                                                                              |
| `M82`  | E2E (a11y) | `@axe-core/playwright` WCAG AA passes on `/builder/packages` in EN LTR & AR RTL                                                                                                                                                                     |
