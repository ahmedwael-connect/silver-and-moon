# Milestone Brief: M5a — Sandboxed Scripting Runtime, Exact Decimal & Script Storage

- **Status:** Approved by owner on 2026-11-26
- **Prerequisites:** `M4.6` (`654ea71`) accepted and CI green
- **Scenario Prefix:** `T` (`T01`–`T16`)

---

## Goal

Build the foundation for **Phase 5 (`M5`)** — Silver & Moon's server-authoritative scripting engine:

1. An exact `BigInt`-backed `Decimal` library shared between TypeScript (`@erp/shared`) and the QuickJS WASM sandbox.
2. Persistent script storage (`_sys_scripts`), immutable version snapshots (`_sys_script_versions`), and redacted execution logs (`_sys_script_logs`) via migration `008_scripting.ts`.
3. A restricted-subset TypeScript transpiler (`esbuild`) that rejects unsafe constructs (`eval`, `Function`, `import`, `require`, `process`, `__proto__`).
4. A QuickJS WebAssembly worker-thread sandbox (`quickjs-emscripten`) with hard CPU/memory/stack limits, frozen prototypes, deterministic `ctx.now()`, secret-redacted logs, `abort()`, and a proven `SharedArrayBuffer` + `Atomics.wait` synchronous host-call bridge (`T10`) ready for `M5b`'s Data Engine SDK.
5. Admin `/meta/scripts` CRUD, version history, execution logs, and dry-run `POST /meta/scripts/:id/test` endpoints.

---

## Locked Phase 5 Decisions

1. **Milestone split:** `M5a` (QuickJS Sandbox + Decimal + Storage/API) → `M5b` (Data SDK + Lifecycle Hooks) → `M5c` (Declarative Rules Engine).
2. **Permissions:** Scripts always execute with the **invoking user's exact permissions and active company** in v1 (zero privilege escalation).
3. **Transaction safety:** Both `before_*` and `after_*` hook failures roll back the entire save transaction.
4. **UI timing:** `M5a`–`M5c` cover backend engine + API + tests; visual Monaco script editor & rule builder UI arrive in `M7`.

---

## Acceptance Checklist (`T01`–`T16`)

- `T01`–`T02`: Exact `Decimal` arithmetic (`0.1 + 0.2 === "0.3"`, rounding modes, invalid inputs) in `@erp/shared` and inside QuickJS.
- `T03`: Migration `008` schema, FKs, unique `(app_id, name)`, cascade versions, `SET NULL` logs.
- `T04`: Restricted-subset TS transpiler & static guard.
- `T05`–`T06`: Sandbox happy path, deterministic `ctx.now()`, and `abort(code, message, fieldErrors)`.
- `T07`–`T09`: CPU timeout rail, memory limit rail, sandbox-escape & prototype-pollution resistance.
- `T10`: `SharedArrayBuffer` + `Atomics.wait` synchronous host-call bridge spike.
- `T11`: Log redaction & entry cap (`50`).
- `T12`–`T16`: `/meta/scripts` CRUD, `baseRevision` concurrency (`409 PLAN_STALE`), immutable versions, dry-run `/test`, redacted `/logs`, `DELETE` preserving logs, and production worker execution.
