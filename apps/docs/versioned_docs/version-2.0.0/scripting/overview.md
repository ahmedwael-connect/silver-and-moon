---
id: overview
title: Scripting v2 Overview
sidebar_position: 1
---

# Scripting v2 & Fluent ORM v3 Overview (`v2.0.0`)

Silver & Moon's Scripting engine runs **server-authoritative TypeScript** inside an isolated **QuickJS WASM worker thread**. Every SDK call (`env.*`, `db.*`, `settings.get`, `seq.next`, `notify.*`, `jobs.enqueue`, `secrets.get`, `http.fetch`) is **synchronous** inside the sandbox via a SharedArrayBuffer host bridge — **never** use `async` or `await`.

> **New in `v2.0.0`:** See [Fluent ORM v3 (`env.*`)](./fluent-orm-v3.md) for chainable queries, `.include()` hydration, `.upsert()`, `.logNote()`, `.scheduleActivity()`, `.transition()`, and `settings.get()`, and [Version Compatibility](./version-compatibility.md) for `ctx.runtime` and `1.0`/`1.5` zero-rewrite shims.

## Compiler Rules & Forbidden Constructs

Scripts are compiled with `esbuild` (`compileScriptSource`) before execution:

- **Max source size:** `65,536` bytes (`MAX_SCRIPT_SOURCE_BYTES`).
- **Top-level `return`:** Allowed (the compiler wraps script bodies in `__sm_script_entry(...)`).
- **Allowed syntax:** ES2020 TypeScript (types/interfaces stripped), `const`/`let`, `if`/`else`, loops, functions, `Decimal`, `JSON`, `Math`, `Object`, `Array`, `String`, `Number`, `Boolean`.
- **Forbidden (`SCRIPT_FORBIDDEN_CONSTRUCT`):**
  `eval()`, `Function(...)`, external `import` statements (only same-app `"lib:<name>"` imports are allowed), dynamic `import(...)`, `require()`, `process`, `Deno`, `Bun`, `__proto__`, `WebAssembly`, `SharedArrayBuffer`, `Atomics`, `Worker`, and `constructor.constructor` / `constructor["constructor"]`.

## Sandbox Resource Limits

| Limit                    | Value                                                                     |
| ------------------------ | ------------------------------------------------------------------------- |
| CPU timeout              | `500 ms` (`DEFAULT_SCRIPT_TIMEOUT_MS`; host bridge calls pause CPU timer) |
| Host call wait limit     | `15,000 ms` per host call                                                 |
| Memory limit             | `16 MiB` (`DEFAULT_SCRIPT_MEMORY_LIMIT_BYTES`)                            |
| Max stack size           | `256 KiB` (`DEFAULT_SCRIPT_MAX_STACK_BYTES`)                              |
| Max DB calls per run     | `50` (`db.getMany` max `100` IDs; `db.bulkUpdate` max `100` records)      |
| Max recursion / hooks    | `10` nested hook depth; `20` hooks per request                            |
| Max UI effects / fields  | `20` UI effects; `50` dynamic `fieldOverrides`                            |
| Max HTTP calls / payload | `5` calls per run; `5,000 ms` timeout; `256 KiB` response cap             |

## Live Monaco Typegen

In `/builder/scripts`, Silver & Moon generates a live catalog `.d.ts` (`GET /meta/scripts/types`) including all models, fields, and same-app `lib:<name>` library exports so you get full autocomplete and typechecking in the browser.
