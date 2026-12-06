# 01 — Product, Stack & Technical Architecture

## 1. Product Vision & Differentiation (vs. Odoo)

**Silver & Moon** is an open-source, self-hosted, blank-canvas metadata-driven business application platform (with ERP as its flagship use).

- **No hard-coded ERP modules in the engine:** Apps (Contacts, Sales, Inventory, Accounting, or custom apps) are built as metadata + sandboxed scripts on top of a generic engine and stored as canonical `.smapp` packages.
- **Real PostgreSQL tables, not EAV:** Each app gets its own PostgreSQL schema (`a_<16hex>`), and each model gets its own real table (`m_<16hex>`) with typed columns (`f_<16hex>`), foreign keys (`fk_<16hex>`), unique constraints (`uq_<16hex>`), and indexes (`ix_<16hex>` / `ixu_<16hex>`).
- **Why this beats Odoo's `_inherit` / XPath model:**
  - Odoo modules monkey-patch core Python models and XML views, turning upgrades into rewrite projects.
  - Silver & Moon separates **engine** from **apps**: customization happens through apps, declarative rules, workflows, and sandboxed TypeScript scripts over a stable engine.
  - Structural edits go through a **Plan → Acknowledge → Apply** rebuild pipeline with preflight checks and archive-only drops (`z_` columns / `zm_` tables) — never silent data loss.
  - Multi-company isolation is enforced at a single server choke point (`applyCompanyScope`), not scattered ORM filters.

---

## 2. Dual Licensing & Business Model

- **Open-source core (`LICENSE`):** **AGPL-3.0**. Anyone can self-host, inspect, build custom apps, and contribute.
- **Commercial paid apps (`M8b`):** Official or third-party `.smapp` packages can be **Ed25519-signed**, **locked** (`is_locked`, `package_managed`), have **sealed scripts** (`sealed`), and require an **offline Ed25519 license token** (`_sys_app_licenses`).
  - Customers can still add non-destructive additive extensions (`package_managed = false` fields, rules, actions, etc.) on locked apps without modifying vendor-managed items (`403 APP_LOCKED`).
- **Zero phone-home telemetry (`SUPPORT.md`):** Silver & Moon makes zero outbound telemetry, analytics, or update-check calls. Outbound network traffic occurs only for user-configured SMTP and webhooks.

---

## 3. The 11 Non-Negotiable Architectural Invariants

1. **No SQL injection:** User input never becomes SQL text; values are bound parameters; identifiers resolve through the metadata catalog.
2. **Immutable IDs:** Physical names (`a_`, `m_`, `f_`, `fk_`, `uq_`, `ix_` + 16 hex chars) derive from immutable IDs; renaming labels or `apiName`s is metadata-only.
3. **Plan-based schema changes:** Structural changes happen only through plan, acknowledge, apply; rebuilds never delete user data (they archive as `z_`/`zm_`).
4. **Single multi-company choke point:** All dynamic record access goes through the data engine (`applyCompanyScope`); cross-company records return `404`, not `403`.
5. **No leaked internals:** Clients never see raw Postgres errors, SQL, or physical names on non-admin surfaces; in the admin builder they appear only inside a collapsed `"Technical details"` section.
6. **Secret hygiene:** Secrets (passwords, tokens, cookies, hashes, private keys) never appear in logs, events, responses, browser storage, URLs, or git.
7. **Dev auth isolation:** `DEV_API_TOKEN` / `ENABLE_DEV_AUTH` / `DEV_USERS` can never run when `NODE_ENV=production` and are off by default.
8. **Scenario-driven tests:** One named test per registered scenario ID; tests are never skipped, focused, weakened, or deleted to get green.
9. **Decision logging:** Every new architectural, dependency, or contract decision is logged in `docs/decisions.md` in the same task that makes it.
10. **Exact `decimal` & `date` strings:** `decimal` and calendar `date` (`YYYY-MM-DD`) values are always strings; never convert them to JS floats or `Date` objects; never call `pg.types.setTypeParser` globally.
11. **Strict route prefix separation:** Browser route prefixes (`BROWSER_ROUTE_PREFIXES`) never collide with `API_PREFIXES` (`X01`, `X03`).

---

## 4. Complete Monorepo Layout

- `packages/shared/src/` (`@erp/shared`): Shared Zod schemas, validators, pure expression AST, `Decimal`, CSV parser, UTC cron parser, Mustache print types, `.smapp` canonical schema, `API_PREFIXES`, `ERROR_CODES`:
  - `actions.ts`, `admin.ts`, `analytics.ts`, `attachments.ts`, `catalog.ts`, `companies.ts`, `csv.ts`, `data.ts`, `decimal.ts`, `errors.ts`, `expression.ts`, `index.ts`, `integrations.ts`, `jobs.ts`, `metadata.ts`, `notifications.ts`, `packages.ts`, `print-templates.ts`, `rebuild.ts`, `routes.ts`, `rules.ts`, `scripting.ts`, `search.ts`, `sequences.ts`, `validators.ts`, `wizards.ts`, `workflows.ts`.
- `apps/server/src/` (`@erp/server`): Fastify + Kysely + PostgreSQL 17 backend:
  - `app.ts`, `config.ts`, `index.ts`
  - `db/`: `client.ts`, `migrate.ts`, `migrations/001`–`023`
  - `metadata/`: catalog, ID-based DDL planner, drift verifier, `rebuild/`
  - `data/`: `runtime.ts`, `field-runtime.ts`, `validate.ts`, `filter.ts`, `service.ts`, `query.ts`, `permissions.ts`, `scope.ts` (`applyCompanyScope`), `company-context.ts`, `catalog.ts`
  - `auth/`: scrypt passwords, opaque hashed sessions (`_sys_sessions`), throttling, `csrf.ts`, `events.ts`, `companies.ts`, `provider.ts`
  - `scripting/`: QuickJS WASM sandbox (`quickjs-emscripten`), `esbuild` TS subset compiler, `SharedArrayBuffer` host bridge, `Decimal`, `dispatcher.ts`, `typegen.ts`
  - `rules/`, `actions/`, `wizards/`, `sequences/`, `workflows/`, `jobs/`, `notifications/`, `attachments/`, `print/`, `dashboards/`, `integrations/`, `packages/`
  - `routes/`: HTTP route plugins for `/health`, `/me`, `/auth`, `/admin/*`, `/catalog`, `/meta/*`, `/data/*`
  - `cli/`: `admin-create.ts`, `package-keygen.ts`, `package-sign.ts`, `package-license.ts`
- `apps/web/src/` (`web`): React 19 + Vite + React Router v7 + TanStack Query & Table + shadcn/ui + Tailwind CSS v4 + i18next + Monaco Editor:
  - `app/` (`router.tsx`, `guards.tsx`), `components/`, `features/`, `lib/` (`api/`, `theme.ts`, `i18n`), `routes/`, `test/`
  - `apps/web/e2e/`: 32 Playwright + `@axe-core/playwright` E2E specs
- `starter-apps/`: `contacts-1.0.0.smapp`, `sales-1.0.0.smapp`, `inventory-1.0.0.smapp`, `accounting-1.0.0.smapp`
- `docs/course/`: 12-lesson Developer Course + `README.md` + `REFERENCE.md` + `solutions/service_desk-1.0.0.smapp`
- `deploy/`: `Caddyfile` (paired with root `Dockerfile` and `docker-compose.prod.yml`)
- `scripts/`: `verify-gate.mjs`, `init-prod-env.mjs`, `backup.sh`, `restore.sh`

---

## 5. Database Migrations (`001`–`023`, Next: `024`)

Registered in `apps/server/src/db/migrate.ts`:

| #     | File                            | Purpose                                                                                     |
| ----- | ------------------------------- | ------------------------------------------------------------------------------------------- |
| `001` | `001_init_sys_meta.ts`          | Initial `_sys_meta` bootstrap table                                                         |
| `002` | `002_metadata_catalog.ts`       | `_sys_apps`, `_sys_models`, `_sys_fields`, `_sys_relations`                                 |
| `003` | `003_rebuild_support.ts`        | Schema rebuild change log & archive metadata                                                |
| `004` | `004_permissions.ts`            | `_sys_permissions` (per-role, per-model CRUD)                                               |
| `005` | `005_auth.ts`                   | `_sys_users`, `_sys_user_roles`, `_sys_sessions`, `_sys_login_attempts`, `_sys_auth_events` |
| `006` | `006_multi_company.ts`          | `_sys_companies`, `_sys_user_companies`, `_sys_models.scope`                                |
| `007` | `007_model_settings.ts`         | Model `display_field_id` and `default_column_ids`                                           |
| `008` | `008_scripting.ts`              | `_sys_scripts`, `_sys_script_versions`, `_sys_script_logs`                                  |
| `009` | `009_declarative_rules.ts`      | `_sys_rules`                                                                                |
| `010` | `010_actions.ts`                | `_sys_actions`                                                                              |
| `011` | `011_wizards.ts`                | `_sys_wizards`                                                                              |
| `012` | `012_sequences.ts`              | `_sys_sequences`, `_sys_sequence_counters`                                                  |
| `013` | `013_history_and_archives.ts`   | `_sys_record_history`, `_sys_record_archives`, `soft_delete`                                |
| `014` | `014_workflows.ts`              | `_sys_workflows`                                                                            |
| `015` | `015_jobs_and_schedules.ts`     | `_sys_scheduled_jobs`, `_sys_jobs`                                                          |
| `016` | `016_notifications.ts`          | `_sys_notifications`                                                                        |
| `017` | `017_attachments.ts`            | `_sys_attachments`                                                                          |
| `018` | `018_print_templates.ts`        | `_sys_print_templates`                                                                      |
| `019` | `019_search_extensions.ts`      | `pg_trgm`, `unaccent`, `sm_normalize_search`                                                |
| `020` | `020_indexes_and_dashboards.ts` | `_sys_indexes`, `_sys_dashboards`                                                           |
| `021` | `021_integrations.ts`           | `_sys_webhooks`, `_sys_api_keys`                                                            |
| `022` | `022_packages.ts`               | `_sys_package_installs`                                                                     |
| `023` | `023_signed_locked_packages.ts` | `_sys_app_licenses`, `is_locked`, `package_managed`, `sealed`                               |

**Next migration number:** **`024`**.

---

## 6. Route Separation, Multi-Company & Critical Runtime Gotchas

- **API vs. Browser Prefix Separation:**
  - `API_PREFIXES` (`packages/shared/src/routes.ts`): `"/auth"`, `"/data"`, `"/catalog"`, `"/meta"`, `"/admin"`, `"/health"`, `"/me"`.
  - `BROWSER_ROUTE_PREFIXES` (`apps/web/src/app/router.tsx`): `"/login"`, `"/account"`, `"/c"`, `"/builder"`, `"/settings"`, `"/403"`, `"/404"`.
  - Automated tests (`X01`, `X03`) fail if any browser top-level prefix overlaps `API_PREFIXES` or if the server registers an unlisted prefix.
- **Multi-Company Isolation:**
  - Browser routes carry company code in `/c/:companyCode/...`; frontend sends `X-Company-Id` on every request; company is **never** stored in `_sys_sessions` so multiple tabs never cross-contaminate.
  - `applyCompanyScope` (`apps/server/src/data/scope.ts`) is the single enforcement choke point; cross-company lookups return `404`.
- **Critical SDK & Runtime Gotchas (verified against `docs/course/REFERENCE.md` & `apps/server/src/`):**
  1. **`db.get(app, model, id)` takes 3 arguments** (app, model, id) — same `(app, model, ...)` prefix for `getMany`, `query`, `create`, `update`, `delete`.
  2. **`field_change` trigger:** Watched field `apiName` is **`ctx.field`**, DB access is **read-only**, and returning a plain object updates form fields on the client.
  3. **Wizard Submit `action` trigger:** Form inputs are in **`ctx.wizard`** and the target record ID (if launched from a record) is **`ctx.recordId`**.
  4. **Origin CSRF check (`apps/server/src/auth/csrf.ts`):** Mutating requests (`POST`, `PUT`, `PATCH`, `DELETE`) authenticated via `cookie` require `Origin === APP_ORIGIN` (`403 CSRF_REJECTED` otherwise).
  5. **`Decimal` & `date` string rules:** `decimal` values and `YYYY-MM-DD` `date` values are always strings in JSON/SDK/DB; use `new Decimal(val)` for arithmetic, never JS `number` floats or `Date`.
  6. **Creating the first admin (`apps/server/src/cli/admin-create.ts`):** Passwords on CLI flags are forbidden; pipe via `--password-stdin`:
     ```bash
     printf '%s\n' 'YourStrongPassword123!' | pnpm --filter @erp/server admin:create -- --email admin@example.com --name "Admin" --password-stdin
     ```
  7. **Security headers `onSend` hook (`apps/server/src/app.ts`):** Sets default CSP `default-src 'none'; frame-ancestors 'none'` **only** when `reply.getHeader("content-security-policy")` is not already set, preserving `PRINT_DOCUMENT_CSP` on print HTML responses.
