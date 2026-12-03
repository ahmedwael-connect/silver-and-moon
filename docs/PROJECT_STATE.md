# Project State — Silver & Moon

**Product:** **Silver & Moon** — open-source, self-hosted, blank-canvas metadata-driven ERP platform. Single tenant per deployment (one Postgres database per customer), with multiple companies per deployment (`M3.6`). Customers customize through apps and scripts, never by editing engine code.

## Stack

- **Language:** TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`, no `any`)
- **Runtime & Monorepo:** Node 22 LTS, `pnpm` workspaces (`apps/server`, `apps/web`, `packages/shared`)
- **Backend:** Fastify, Zod, Kysely, PostgreSQL 17
- **Frontend:** React, Vite, Tailwind CSS v4, TanStack Query, TanStack Table
- **Testing & CI:** Vitest + Testcontainers (`TZ=Pacific/Auckland`), Playwright, GitHub Actions

## Repository Layout

- `packages/shared/src/`: Shared Zod schemas, validators, and DTOs (`index.ts`, `routes.ts`, `validators.ts`, `metadata.ts`, `rebuild.ts`, `data.ts`, `companies.ts`, `catalog.ts`, `admin.ts`, `errors.ts`)
- `apps/server/src/db/`: Kysely client and migrations (`001`–`008`)
- `apps/server/src/metadata/`: M1 catalog, ID-based DDL planner (`settings.ts`), drift verifier, and `rebuild/` (M2 diff, preflight, planner, executor)
- `apps/server/src/data/`: M3/M3.6/M4.1 generic data engine (`runtime.ts`, `field-runtime.ts`, `validate.ts`, `filter.ts`, `service.ts`, `query.ts`, `permissions.ts`, `scope.ts`, `company-context.ts`, `catalog.ts`)
- `apps/server/src/auth/`: M3.5/M3.6/M4.5a authentication & admin (`password.ts`, `users.ts`, `sessions.ts`, `provider.ts`, `throttle.ts`, `events.ts`, `login.ts`, `csrf.ts`, `companies.ts`, `admin-query.ts`, `stub.ts`)
- `apps/server/src/routes/`: HTTP routes (`/health`, `/me`, `/auth/*`, `/admin/users/*`, `/admin/companies/*`, `/meta/*`, `/data/*`, `/catalog`)
- `apps/server/test/`: Unit, integration, and gate tests (`S01`–`S34`, `D01`–`D36`, `A01`–`A30`, `C01`–`C40`, `H01`–`H05`, `K01`–`K11`, `B01`–`B04`, `P01`–`P07`, `N01`–`N04`, `Y01`–`Y08`, `U01`–`U05`, `X02`, `X03`), powered by shared Postgres Testcontainer + template DB (`helpers/global-setup.ts`, `helpers/pg.ts`)
- `apps/web/src/`: React 19 + Vite + React Router v7 + TanStack Query + TanStack Table + shadcn/ui + i18next (`app/`, `features/`, `components/`, `lib/`, `routes/`, unit tests incl. `V20`–`V36`)
- `apps/web/e2e/`: Playwright + `@axe-core/playwright` E2E tests (`health.spec.ts`, `m4-1.gate.spec.ts`, `m4-2.gate.spec.ts`, `m4-3.gate.spec.ts`, `m4-4a.gate.spec.ts`, `m4-4b.gate.spec.ts`, `m4-4c.gate.spec.ts`, `m4-5a.gate.spec.ts`, incl. `J01`–`J18`, `Q01`–`Q10`, `Z01`–`Z14`)
- `docs/`: `PROJECT_STATE.md`, `decisions.md`, `deferred.md`, `progress.md`, `m2-scenario-matrix.md`, `m3.6-test-edit-audit.md`

## Run & Test

```bash
docker compose up -d --wait
pnpm dev
# Full gate:
pnpm typecheck && pnpm lint && pnpm format:check && pnpm test && pnpm --filter web build && pnpm test:e2e
```

## Milestone Status

| Milestone | Status | Summary                                                                                                                                                                                                                                                                                                                                                                   |
| --------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M0        | Done   | Monorepo, CI, health route, config, migrations runner                                                                                                                                                                                                                                                                                                                     |
| M1        | Done   | Catalog (`_sys_apps/models/fields/relations`), ID-based physical names, pure DDL planner, drift verifier                                                                                                                                                                                                                                                                  |
| M2        | Done   | Desired-state diff, classified rebuild planner, conversions, preflight, atomic executor, archive-only drops                                                                                                                                                                                                                                                               |
| M3        | Done   | Generic Data API `/data/:app/:model`, filter AST, sort, paging, expand, per-model role permissions                                                                                                                                                                                                                                                                        |
| M3.5      | Done   | Users, scrypt passwords, opaque hashed sessions, throttling, CSRF, auth events, `/admin/users`, CLI                                                                                                                                                                                                                                                                       |
| M3.6      | Done   | Multi-company foundation (`_sys_companies`, memberships, model scope, `applyCompanyScope`) + auth hardening                                                                                                                                                                                                                                                               |
| M4.1      | Done   | Frontend foundation: runtime catalog (`GET /catalog`), login, company switcher, app shell, state kit                                                                                                                                                                                                                                                                      |
| M4.2      | Done   | Record list views: shared filter contract, typed cells, manual DataTable, URL state, filters, column choice                                                                                                                                                                                                                                                               |
| M4.3      | Done   | Record forms: shared validators, `If-Match` concurrency, all 8 widgets, relation picker, unsaved-changes guard                                                                                                                                                                                                                                                            |
| M4.4a     | Done   | Builder UI Part 1: overview API, apps, create-model wizard + field editor, structure, verify, plan-review                                                                                                                                                                                                                                                                 |
| M4.4b     | Done   | Builder UI Part 2: edit structure, field conversions, backfill remedies, two-admin rebase, security hardening                                                                                                                                                                                                                                                             |
| M4.4c     | Done   | Model settings: explicit display field and default list columns, rebuild cleanup, runtime exposure                                                                                                                                                                                                                                                                        |
| M4.5a     | Done   | Admin screens Part 1: shared PG test harness, settings shell, users, companies, members drawer                                                                                                                                                                                                                                                                            |
| M4.5b     | Done   | Admin screens Part 2: roles & permission matrix, effective access, global change log, security log                                                                                                                                                                                                                                                                        |
| M4.5c     | Done   | Arabic translations (`ar.json`), `erp:lang` switcher, `ar-EG-u-nu-latn` formatting, full-app RTL QA                                                                                                                                                                                                                                                                       |
| M4.6      | Done   | Self-hosting package: Dockerfile, Caddyfile, prod compose, init-prod-env, backup/restore, DEPLOY.md, AGPL-3.0                                                                                                                                                                                                                                                             |
| M5a       | Done   | Scripting runtime & storage: BigInt Decimal, migration 008, esbuild guard, QuickJS sandbox, SAB bridge, API                                                                                                                                                                                                                                                               |
| M5b       | Done   | Data Engine SDK (`db.get/getMany/query/create/update/delete`) & transactional `ScriptDispatcher` hooks                                                                                                                                                                                                                                                                    |
| M5c       | Done   | Declarative Rules Engine (`@erp/shared` expression AST + `Decimal`, `_sys_rules`, `/meta/rules`, live UI rules)                                                                                                                                                                                                                                                           |
| M6a       | Done   | UI Effect Protocol (`toast`/`navigate`/`refresh`/`highlightField`/`confirm`), `_sys_actions`, `ActionBar`                                                                                                                                                                                                                                                                 |
| M6b       | Done   | Transient wizard modals (`_sys_wizards`, `WizardModal`, `openWizard`) & read-only server `field_change` events                                                                                                                                                                                                                                                            |
| M7a       | Done   | Offline-capable Monaco Script Editor (`/builder/scripts`), live catalog `.d.ts` (`GET /meta/scripts/types`), unsaved dry-run, version diff & logs                                                                                                                                                                                                                         |
| M7b       | Done   | Builder UI for Declarative Rules (`ModelRulesCard`), Custom Actions (`ModelActionsCard`), and Transient Wizards (`/builder/wizards` + Live Preview)                                                                                                                                                                                                                       |
| M7.5a     | Done   | Persistent field defaults, blank-required-text guard, race-safe sequences (`_sys_sequences`/`_sys_sequence_counters`, `seq.next`), & Builder Sequences UI                                                                                                                                                                                                                 |
| M7.5b     | Done   | Record History (`_sys_record_history` with logical `apiName` diffs) & Soft Delete (`_sys_record_archives`, `softDelete` setting, archive/restore, & UI)                                                                                                                                                                                                                   |
| M7.5c     | Done   | Status Workflows (`_sys_workflows`, state machine transitions, `guardExpr`, `allowedRoles`, locked states, confirm + script actions, & `WorkflowStatusBar`)                                                                                                                                                                                                               |
| M7.5d     | Done   | Transactional Outbox, Background Jobs & Scheduled Scripts (`_sys_jobs`/`_sys_scheduled_jobs`, UTC cron parser, `JobWorker`, `jobs.enqueue`, UI)                                                                                                                                                                                                                           |
| M7.5e     | Done   | Notifications: In-App Inbox (`_sys_notifications`, `NotificationBell`) & Transactional Outbox SMTP Email (`nodemailer`, `notify.send`/`notify.email`, UI)                                                                                                                                                                                                                 |
| M7.5f     | Done   | Record Attachments: `_sys_attachments`, `LocalDiskStorage` & `S3Storage`, `@fastify/multipart`, `MalwareScanner`, security limits & `RecordAttachmentsPanel`                                                                                                                                                                                                              |
| M7.5g     | Done   | Print Templates & PDF Generation (Arabic & RTL Ready): `_sys_print_templates`, Mustache renderer, `ChromiumPdfRenderer`, Builder editor & `RecordPrintMenu`                                                                                                                                                                                                               |
| M7.5h     | Done   | CSV Import & Export: shared RFC 4180 engine, streaming UTF-8 BOM export, transactional `SAVEPOINT` dry-run/commit import & `CsvImportDialog`                                                                                                                                                                                                                              |
| M7.5i     | Done   | Kanban & Calendar Views: URL-synced `Table                                                                                                                                                                                                                                                                                                                                | Kanban | Calendar` switcher, workflow-aware + keyboard-accessible Kanban, pure UTC Calendar month grid |
| M7.5j     | Done   | Arabic-Aware Full-Text & Fuzzy Search + Global Search (`Cmd/Ctrl+K`): `pg_trgm` + `unaccent`, `sm_normalize_search`, `?q=`, `GET /data/search`, palette                                                                                                                                                                                                                   |
| M7.5k     | Done   | User-Defined Indexes (`ixu_<16hex>`), Aggregates / Group By (`POST /data/:app/:model/aggregate`) & Builder/Runtime Dashboards with accessible SVG Bar & Donut charts                                                                                                                                                                                                      |
| M7.5l     | Done   | Webhooks (Transactional Outbox + HMAC-SHA256 + SSRF protection), Scoped `smk_` API Keys, Generated OpenAPI 3.1.0 (`/meta/openapi.json`, `/data/openapi.json`) & `/settings/integrations` UI                                                                                                                                                                               |
| M8a       | Done   | App Packaging, Export/Import & Safe Versioned Upgrades (`.smapp` canonical format, `_sys_package_installs`, additive M2 plan/apply, `/builder/packages`)                                                                                                                                                                                                                  |
| M8b       | Done   | Ed25519 Signed & Locked Paid Apps, Safe Additive Extensions & Offline License Keys (`023_signed_locked_packages.ts`, `node:crypto` Ed25519, `package_managed`, `_sys_app_licenses`)                                                                                                                                                                                       |
| M9a       | Done   | Official Dogfood Apps (`Contacts` + `Sales`) & 1-Click Starter Gallery (`starter-apps/*.smapp`, `GET /meta/packages/starter-apps`, `StarterAppsCard`, zero new migrations/deps)                                                                                                                                                                                           |
| M9b       | Done   | Official Dogfood Apps Part 2 (`Inventory` + Lightweight Double-Entry `Accounting`): topological Starter Gallery order, `inventory-1.0.0.smapp`, `accounting-1.0.0.smapp`, zero new migrations/deps                                                                                                                                                                        |
| M10       | Done   | v1.0.0 Launch Readiness, Security Hardening, Dark Mode & Self-Service Account Security (`onSend` security headers + `PRINT_DOCUMENT_CSP` preservation, `/me/sessions*` & `/me/password` with cookie rotation, WCAG AA Dark Mode + `erp:theme` pre-paint script, `/account` UI, `1.0.0` version bump, `SUPPORT.md` zero telemetry, `CHANGELOG.md`, live Docker smoke test) |

**Current Test Totals:** 594 tests in 78 files (`apps/server`), 1 test in 1 file (`packages/shared`), 140 unit tests in 33 files (`apps/web`), 217 Playwright E2E tests in 32 files (`apps/web`).

## Architectural Invariants

1. User input never becomes SQL text; values are bound parameters; names resolve through the catalog.
2. Physical names derive from immutable IDs; renames are metadata-only.
3. Schema changes happen only through plan, acknowledge, apply. A rebuild never deletes user data (it archives).
4. All record access goes through the data engine. (From M3.6: that engine is the **only** enforcement point for company isolation.)
5. Clients never see raw Postgres errors, SQL, or physical names on any non-admin surface. In the admin builder, physical identifiers and SQL may appear **only** inside a collapsed `"Technical details"` section; nowhere else.
6. Secrets (passwords, tokens, cookies, hashes) never appear in logs, events, responses, or git.
7. Dev auth can never run in production.
8. One named test per scenario ID; tests are never skipped, weakened, or deleted to get green.
9. Every decision is logged in `docs/decisions.md` in the same task that makes it.

## Roadmap

- `M4.1` — Foundation (done)
- `M4.2` — Record lists (done)
- `M4.3` — Record forms: create, edit, delete, all field types, relation picker (done)
- `M4.4a` — Builder UI, Part 1: apps, create-model wizard, field editor, model structure, integrity check, change log, plan-review rename/archive (done)
- `M4.4b` — Builder UI, Part 2: evolving existing models, field conversions, backfill remedies, two-admin rebase (done)
- `M4.4c` — Model settings: explicit display field and default list columns (done)
- `M4.5a` — Admin screens, Part 1: settings shell, users, companies (done)
- `M4.5b` — Admin screens, Part 2: roles and permission matrix, effective-access view, global change log, security log
- `M4.5c` — Arabic translations, language switcher, and full-app RTL QA
- `M4.6` — Self-hosting package (renamed from M4.5)
- `M5` — Scripting + declarative rules
- `M6` — UI effects/wizards
- `M7` — Script editor
- `M7.5` — ERP platform features
- `M8` — Packaging + locked paid apps
- `M9` — Dogfood apps
- `M10` — v1.0.0 Launch Readiness, Security Hardening, Dark Mode & Self-Service Account Security (done, `475e2a4` CI green)
