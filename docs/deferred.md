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

## Still deferred

- **M4.2–M4.4:** Record list/form views (M4.2), visual builder UI (M4.3), and admin screens for users/roles/companies/change log (M4.4).
  - **Known M4.1 UI limitation:** A user with **no company memberships** can still access `shared` models via the HTTP Data API, but the UI routes company views under `/c/:companyCode/...` and displays a "no company access, ask an administrator" page. Shared-model-only UI without a company is deferred.
  - **i18n / RTL & Dark Mode:** Groundwork (`i18next` `t()` keys and logical CSS utilities + `dir` attribute plumbing) lands in M4.1; Arabic translation, RTL visual QA, and dark mode are deferred.
- **M5:** Sandboxed QuickJS scripting runtime and scripting hooks (`before`/`after` create).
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
  - Soft delete and record history/audit trail (`DELETE` is a hard delete).
  - Optimistic concurrency / record versioning (last write wins).
  - User-defined indexes and keyset (cursor) pagination.
  - Restoring or purging archived `z_` columns and `zm_` tables.
  - Persistent default values on fields (M2 uses transient `backfillValue` only).
  - Zero-downtime rewrites for very large tables (M2 emits a `> 1,000,000` row warning only).
  - Moving a model to another app, app archive, and merging models.
  - Production-grade `node` version switching / CI matrix if multiple Node versions are supported later.
