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
