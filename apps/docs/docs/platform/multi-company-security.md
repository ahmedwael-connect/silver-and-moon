---
id: multi-company-security
title: Multi-Company Security Vault
sidebar_position: 1
---

# 5-Layer Multi-Company Security Vault

Silver & Moon supports multiple isolated companies within a single PostgreSQL 17 database (`M3.6` + `M11`). Cross-company record lookups return `404` (never `403`) so record existence is never leaked.

## The 5 Defense-in-Depth Layers

1. **Application Company Context (`X-Company-Id`):** Every `/data/*` request passes through `applyCompanyScope`, verifying user membership in `_sys_user_companies` and never trusting company IDs stored in session cookies.
2. **Least-Privilege `sm_app_user` Role (`DATABASE_APP_URL`):** Runtime data queries can run on the optional `dataDb` pool using `sm_app_user` (`NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS`), with `REVOKE ALL PRIVILEGES` on sensitive system tables (`_sys_app_secrets`, `_sys_sessions`, `_sys_api_keys`).
3. **Parameterized Transaction Context (`withCompanyDbContext`):** Every data transaction sets `set_config('app.company_id', companyId, true)` inside the transaction boundary.
4. **PostgreSQL `FORCE ROW LEVEL SECURITY` (`sm_company_isolation`):** Every `company`-scoped table (`m_*`) and `many_to_many` junction table (`j_*`) enforces `FORCE ROW LEVEL SECURITY` so even table owners cannot bypass tenant isolation inside `dataDb`.
5. **Composite Company-Scoped Foreign Keys:** Cross-model `many_to_one` relations from a `company` model to another `company` model use composite `(company_id, f_<hex>)` foreign keys with `ON DELETE SET NULL ("f_<hex>")` (PostgreSQL 15+ column-specific `SET NULL`), guaranteeing at the database level that a record in Company A can never link to a record in Company B.

## Authentication & Self-Service Security (`/account`)

- **Passwords:** Hashed with `scrypt`, verified with constant-time comparison, and enforced by password policy.
- **Sessions:** Opaque tokens hashed in `_sys_sessions` with deterministic 24-hex session IDs (`sha256("session-id:" + token_hash).slice(0, 24)`). Users can list active sessions (`GET /me/sessions`), revoke other sessions (`DELETE /me/sessions/others`), or rotate their password (`POST /me/password`).
- **RBAC:** Role-based permissions per model (`canRead`, `canCreate`, `canUpdate`, `canDelete`) plus role-gated workflows, actions, wizards, and saved views.
