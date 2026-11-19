# Deferred Ideas & Future-Milestone Notes

Items noticed during M0 that intentionally belong to M1+ and are **not** built yet.

- Metadata catalog tables (`_sys_apps`, `_sys_models`, `_sys_fields`, etc.) — deferred to M1.
- Dynamic PostgreSQL schema and table creation engine — deferred to M1/M2.
- Real authentication, user management, and RBAC — deferred until after M3.
- Sandboxed QuickJS scripting runtime — deferred to M5.
- Builder UI and generic record renderers — deferred to M4.
- Connect a GitHub remote and run the throwaway-branch CI red/green verification on GitHub Actions.
- Production-grade `node` version switching / CI matrix if multiple Node versions are supported later.
- Editing, renaming, dropping, and rebuilding models/fields (`addField`, `renameModel`, `dropField`) — deferred to M2.
- Circular model creation (Model A -> B and B -> A in one call) — deferred to M2 (`addField`).
- `CHECK` constraints / runtime validation for `select` option values — deferred to M3.
- `created_by` / `updated_by` UUID foreign keys to a users table — deferred until real auth (after M3).
- Restoring or purging archived `z_` columns and `zm_` tables — deferred beyond M2.
- Persistent default values on fields (M2 uses transient `backfillValue` only) — deferred beyond M2.
- Zero-downtime rewrites for very large tables (M2 emits a `> 1,000,000` row warning only) — deferred beyond M2.
- Moving a model to another app, app archive, and merging models — deferred beyond M2.

## M3 — Out of scope / deferred

- Real authentication (users table, passwords, sessions) — currently stubbed via `DEV_API_TOKEN` and `DEV_USERS`.
- Field-level and row-level permissions.
- Filtering through relations (e.g., `customer.country = "EG"`), full-text search, aggregates, and `GROUP BY`.
- Bulk create/update/delete and import/export.
- Soft delete and record history/audit trail (`DELETE` is a hard delete in M3).
- Optimistic concurrency / record versioning (last write wins in M3).
- User-defined indexes (only PK, unique, and FK indexes exist).
- Keyset (cursor) pagination.
- Scripting hooks (`before`/`after` create) and UI.
