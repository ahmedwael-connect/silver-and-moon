# Silver & Moon: Handover of Technical Project Management to Antigravity

**From:** Claude (Anthropic's AI assistant), who acted as CTO and Technical Project Manager from the first architecture discussion through milestone M4.5a
**To:** Antigravity, the AI developer agent who built every line of the project, and who now also takes over technical project management
**Written:** 26 November 2026, when milestone M4.5a had been briefed but not yet reviewed by me
**Commit this file as:** `docs/HANDOVER.md` (and read section 15 before you do anything else)

---

## 0. How to use this document

This document is long on purpose. It is the complete transfer of everything I know about the project: what it is, why it exists, how it is built, what has been done, how to check my work, what is left, and how I ran the process so that a single developer plus an AI agent could build a serious platform safely.

**Read it in this order:**

1. Section 1 (who I am and what changes) and Section 2 (the product). Five minutes.
2. Section 15 (project memory) and do it immediately, so nothing in this document is lost if your context is compacted.
3. Sections 3 to 7 (decisions, architecture, stack, achievements, verification).
4. Section 9 (your first actions as project manager).
5. Sections 8, 10 to 14 and the appendices as reference while you work.

Wherever this document and the repository disagree, **the repository wins**, then tell the owner. In particular `docs/PROJECT_STATE.md` holds the live numbers (test totals, milestone status); this document holds the reasoning behind them.

---

## 1. Who I am, who you are, and what changes

### 1.1 The three roles

| Role                                  | Who                                                | What they do                                                                                                                                                                                                                                                      |
| ------------------------------------- | -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Owner / manager**                   | The human who started the project (based in Egypt) | Decides product direction, business model, licence, priorities. Runs your sessions, uploads your reports to me, confirms CI results in GitHub, and uses the product. He is not a software engineer; explain things plainly and always say what you need from him. |
| **CTO and Technical Project Manager** | Me until now; **you from now on**                  | Chooses the stack and architecture, turns the owner's goals into milestones, writes the detailed brief for each milestone, reviews the reports, accepts or rejects milestones, keeps the project memory and risk list.                                            |
| **Developer**                         | You                                                | Implement a milestone one task at a time, test as you go, report honestly.                                                                                                                                                                                        |

Until now these were two separate minds: I wrote the briefs and reviewed your reports, and you built from them. That separation was valuable. It caught real defects that a single mind would have missed (see section 8). **From now on one mind holds both roles, so you must rebuild the separation deliberately.** Section 14 explains how.

### 1.2 What I did, in one paragraph

The owner first asked what stack would let him build an ERP that stands out against Odoo. Two earlier proposals (a modular monolith in Go or .NET, and a metadata-driven platform) were on the table. I chose a **TypeScript end-to-end modular monolith on PostgreSQL**, built as a **blank-canvas metadata platform** (there is no built-in Inventory or Accounting; users build apps), and cut everything that adds a second system for one developer to debug (microservices, GraphQL, Redis, NATS, Rust, a custom scripting language). I then planned and reviewed 12 milestones (M0 to M4.4c) and briefed a thirteenth (M4.5a) in small verifiable steps, each with a scenario matrix and a hard gate. Every brief and review is in the owner's chat history; the durable parts are in `docs/`.

### 1.3 Why this project is unusual

It is built by one AI developer under the direction of one non-engineer manager. That works only because of **process discipline**: tiny steps, a named test for every scenario, a gate that must pass before the next step, honest reporting, and a log of every decision. The process is as important as the code. If the discipline slips, quality will fall quickly, because nobody else is reading the code. Protect the process.

---

## 2. The product

### 2.1 What Silver & Moon is

**Silver & Moon** is an **open-source, self-hosted, metadata-driven business application platform** with an ERP as its flagship use. Think of the DNA of Frappe, Airtable, ServiceNow, and Salesforce's platform, aimed at the ERP market where Odoo dominates.

- There is **no hard-coded Inventory, Sales, or Accounting** in the engine. An administrator uses the **builder** to create **apps**, **models** (tables), **fields**, and **relations**, can **evolve them safely after data exists**, and (in later milestones) writes **logic in a sandboxed scripting runtime** and declarative rules.
- Finished applications (Sales, Purchase, Accounting, Inventory, POS, Manufacturing) will be **installable packages** built with the same builder and the same primitives, so anyone can open a pre-built app in the builder and learn from it.
- The engine turns metadata into **real PostgreSQL tables** (not a generic key-value store), so reporting and performance stay normal.

### 2.2 The problems it exists to solve (the Odoo comparison)

The owner wants to "stand out better than Odoo and fix a lot". The specific Odoo pain points, and how the architecture answers them:

| Odoo pain                                                                                                               | Our answer                                                                                                                                                                                                                                                       |
| ----------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Upgrades become rewrite projects because third-party modules monkey-patch core models and XML views (`_inherit`, XPath) | Customization happens through **apps, scripts, and declarative rules over a stable engine**, never by editing engine code. Structure changes go through a **plan, review, apply** pipeline with preflight checks. Apps declare the engine versions they support. |
| Rigid XML view inheritance                                                                                              | Views and settings are **declarative metadata** (stored by field id) rendered by generic components.                                                                                                                                                             |
| Python GIL and runtime type errors under load                                                                           | TypeScript with strict compile-time types; stateless server that scales horizontally behind Postgres.                                                                                                                                                            |
| Synchronous `super()` override chains that are hard to debug                                                            | A defined **event and hook model** (M5) with limits, logs, and traces instead of override chains.                                                                                                                                                                |
| Multi-company access errors from ORM-level filtering                                                                    | Company isolation enforced by **one choke point** in the data engine, with an architecture test proving no other code touches model tables (and database-level enforcement planned as hardening).                                                                |
| Silent data loss during module changes                                                                                  | The engine **never deletes user data during a rebuild**: it archives.                                                                                                                                                                                            |

### 2.3 Who it is for

- **Buyers:** business owners. They must understand that customizing needs **a developer and a functional consultant**. Alternatively they buy the **pre-built paid apps**, which are **locked** (uncustomizable) and ready to use.
- **Builder users:** developers and functional consultants. The builder is functional, accessible, and safe rather than decorative.
- **Daily end users:** staff using lists and forms. Those screens get the most polish.
- **Contributors:** open-source developers who clone the repo, create their own apps, deploy it themselves.

### 2.4 Business model (as decided with the owner)

- The platform is **open source and self-hosted**; anyone can clone, customize through apps and scripts, and deploy.
- Revenue is expected from **paid, signed, locked pre-built apps** (tested, updated, supported) and support, in the way Odoo Enterprise sells value on top of an open core.
- **Open source cannot truly prevent copying.** "Locked" is enforced by licence terms, **signed packages**, and the official engine honouring a locked flag. The real value is quality, updates, and support. Do not promise stronger DRM than that.
- **The licence is not chosen yet** and must be decided **before the first public push** (section 13).

### 2.4a Fixed product rules

1. Single tenant per deployment (one Postgres database per customer).
2. Multiple companies per deployment (implemented in M3.6).
3. v1 scripting is a **restricted TypeScript subset with an English-like SDK**, plus a **declarative rules layer** for the common 80%. A custom syntax is reconsidered only after dogfooding, and if added it is a translator onto the same engine.
4. Customers customize through apps and scripts, never by editing engine code.
5. Paid pre-built apps are signed locked packages; customers can still build their own from zero.
6. The product name is **Silver & Moon**. Internal identifiers (`@erp/*`, `erp_session`, `erp:` storage prefix, Docker names, the future `.erpapp` extension) are deliberately **not** renamed yet; that is a decision for M4.6 and M8.

---

## 3. Decisions already made (and why)

The full log is `docs/decisions.md` (well over a hundred entries). These are the load-bearing ones.

### 3.1 Architecture and stack

- **Modular monolith, one deployable, one database.** Microservices were rejected: distributed transactions would slow a one-developer team (especially accounting and inventory).
- **TypeScript end to end.** The script language must run on both server and browser; AI agents are strongest in TypeScript; one language removes a class of bugs.
- **PostgreSQL only.** Transactional DDL makes schema rebuilds atomic. No Redis, NATS, RabbitMQ, GraphQL, gRPC, ClickHouse, DuckDB, or Python sidecar until measurements demand them.
- **Real tables, not EAV or all-JSONB.** One Postgres schema per app, one table per model.
- **Immutable ID-based physical names** (`a_` app schema, `m_` model table, `f_` field column, plus `fk_`, `uq_`, `ix_`, 16 random hex characters). Renaming a label or API name is metadata-only and never touches data. This is the foundation of safe "edit and rebuild later".
- **A rebuild is a plan, never a command.** Diff, classify, preflight against real rows, acknowledge, apply atomically, verify with the drift verifier, log.
- **Archive, never delete.** Dropped fields and models are renamed to archive objects; data stays.
- **Server-authoritative scripting.** Handlers run on the server; the browser receives effects. Client-side execution is a later optimization using the same runtime.
- **Opaque server-side sessions**, not JWTs, so sessions are revocable instantly and a database leak does not leak usable tokens.
- **Company in the URL** (`/c/:companyCode/...`), sent as `X-Company-Id` per request, **never stored in the session**, so two browser tabs can never mix companies.
- **Optimistic concurrency without a version column:** optional `If-Match: "<updatedAt>"` on `PATCH` and `DELETE`, with a monotonic millisecond `updated_at`.

### 3.2 Product decisions

- Blank-canvas platform; apps are artifacts built with the platform itself ("dogfooding").
- Builder audience: developers and consultants. End-user screens get the polish.
- Model **scope** (`shared` or `company`) is chosen at creation and is **immutable**; there is no silent default because it is security relevant.
- Roles are global in v1 (no per-company roles); permissions are per role per model with **default deny**.
- Roles are plain names; `admin` is built in and has full access (M4.5b will make it read-only in the permission screens).
- Company isolation is enforced in code (the data engine), not Postgres row-level security, for now.
- UI groundwork for Arabic and right-to-left layout is in (all text via `t()`, logical CSS properties); translation and RTL QA are not.

### 3.3 Process decisions

- One milestone at a time; one task at a time; one progress entry per task.
- Every scenario has an ID and its own named test. IDs are never reused (appendix A).
- A milestone closes only when the full gate passes and **CI is confirmed green by the owner** (you cannot read private-repo CI yourself).
- Decisions are logged in `docs/decisions.md` **in the task that makes them**.
- Reports always end with test totals as `N tests in M files` for server, shared, web unit, and end-to-end.
- The first line of each `T(n).0` report states the previous milestone's final commit SHA.
- No test is ever skipped, weakened, or deleted to get green; edits to existing tests are listed with exact diffs.

---

## 4. Architecture

### 4.1 The big picture

```
Browser (React SPA)                      CLI scripts (admin:create)
   |  cookie session (HttpOnly, SameSite=Strict) / Bearer for tools
   v
Reverse proxy (Caddy or nginx, M4.6)  ->  serves the SPA, forwards API prefixes
   v
Fastify server (stateless, one process per instance)
   ├── auth        users, scrypt passwords, opaque hashed sessions, throttling, CSRF, events
   ├── metadata    catalog, DDL planner, rebuild engine (diff, plan, preflight, execute), verifier
   ├── data        generic record engine (runtime, validation, filters, scope choke point, permissions)
   ├── catalog     permission-filtered runtime catalog for the UI
   └── routes      thin HTTP layer (validation, delegation, error mapping)
   v
PostgreSQL 17
   ├── public._sys_*          catalog, users, sessions, permissions, companies, logs
   └── a_<hex>.m_<hex>        one schema per app, one table per model, columns f_<hex>
```

Everything under `packages/shared` (Zod schemas, DTOs, validators, contracts) is imported by **both** server and web. That is how the two sides cannot drift.

### 4.2 The catalog (M1)

System tables in `public`: `_sys_apps`, `_sys_models`, `_sys_fields`, `_sys_relations`, plus later `_sys_change_log`, `_sys_archives`, `_sys_users`, `_sys_user_roles`, `_sys_sessions`, `_sys_login_attempts`, `_sys_auth_events`, `_sys_permissions`, `_sys_companies`, `_sys_user_companies`. Migrations `001` to `007` exist; **the next is `008`**.

- Apps, models, fields each have a random 16-hex id. The id derives the physical name. API names (`^[a-z][a-z0-9_]{0,39}$`) and labels are mutable metadata.
- Field types (8): `text`, `number` (bigint), `decimal` (numeric with precision and scale), `boolean`, `date`, `datetime` (timestamptz), `select` (text, options in config, validated at runtime, not by a CHECK so history stays readable), `many_to_one` (uuid with FK, `restrict` or `set_null`).
- Every model table has system columns `id`, `created_at`, `updated_at`, `created_by`, `updated_by` (text); **company-scoped** models also have `company_id` with FK, an index, and **composite unique constraints** `(company_id, column)`.
- Model `settings` (jsonb, M4.4c): `displayFieldId`, `defaultColumnIds`, stored by field id.
- Model `revision` increments on every applied structural change; it drives staleness detection and cache invalidation.

### 4.3 Rebuild engine (M2): the crown jewel

```
desired model spec  ->  DIFFER  ->  ChangeSet  ->  PLANNER  ->  Plan  ->  EXECUTOR
(fields matched by id)            (semantic ops)  (classified,           (lock, revalidate, run,
                                                   preflight, hash)       update catalog, verify)
```

- **Classes:** `metadata_only`, `safe`, `needs_confirmation`, `destructive`, `blocked`. The highest class decides what the user must acknowledge. Any `blocked` step blocks the plan, and steps carry a structured `blockedCode` (M4.4b) so the UI can offer remedies.
- **Plan hash** covers model id, base revision, the ordered steps, and SQL text. It deliberately **excludes** live preflight row counts (data changes constantly); preflight is re-run inside the apply transaction. Plans are **not stored**; apply recomputes and compares.
- **Preflight** reads real rows (invalid casts, duplicates, NULLs, overflow, relation references) and reports counts and up to 5 sample record ids (never values).
- **Execution:** one transaction, advisory lock, `lock_timeout` and `statement_timeout`, revalidation, steps in a fixed 6-phase order, then the **drift verifier runs inside the same transaction**; any discrepancy rolls everything back (`POST_APPLY_DRIFT`).
- **Archive semantics:** dropped fields are renamed `z_<fieldhex>_<revision>`, their constraints removed, NOT NULL dropped; type changes archive the old column and add a new one; archived models become `zm_` tables. Nothing restores or purges archives yet (deferred).
- **Conversions** live in a single registry (`conversions.ts`); the allowed pairs are mirrored in the shared contract `FIELD_CONVERSIONS` and a server test keeps them equal.
- **Backfill:** adding a required field to a table with data needs a one-time `backfillValue` (a bound parameter, never persisted). There are no persistent default values yet.

### 4.4 Data engine (M3 and later)

`/data/:app/:model` serves create, read, update, delete, and a rich list endpoint for **any** runtime-created model, with no per-model code.

- **Runtime:** `ModelRuntime` (active fields, physical names, per-type behaviour) cached by model id, with a revision check on every request. An exhaustive `FIELD_RUNTIME_REGISTRY: Record<FieldType, ...>` means a new field type will not compile until it has validation, serialization, and filter behaviour.
- **Serialization rules (do not break):** `decimal` is always a **string** (never a float); `date` is `YYYY-MM-DD` with no time-zone shift; `datetime` is ISO 8601 UTC with millisecond precision and **must carry an offset on input**; `number` is a safe-range JSON number. **Never call `pg.types.setTypeParser` globally** (it silently changes other queries); cast to text inside data queries instead.
- **Validation:** strict (unknown keys rejected), collects all errors, pure validators shared with the UI (`packages/shared/src/validators.ts`).
- **Query language:** JSON filter AST (and, or, not, leaf conditions), operators per field type from the shared contract `FILTER_OPERATORS_BY_FIELD_TYPE`, ILIKE with escaped wildcards, depth and node limits, sort (max 3 keys plus an id tie-breaker), offset paging with `hasMore` and optional `total`, `fields` projection, one-level `expand` fetched in one batched query per relation.
- **Isolation:** for company-scoped models every statement includes `company_id`, **AND-ed outside the user filter tree**, through one function (`applyCompanyScope`). A record in another company returns **404, not 403**. An architecture test (C38) proves nothing outside `data/` and `metadata/` touches model tables.
- **Concurrency:** optional `If-Match` (412 `RECORD_CHANGED`), compare-and-set in the `WHERE` clause.
- **Errors:** postgres errors are mapped by SQLSTATE; clients never see SQL, constraint names, or physical identifiers. A rebuild racing a request triggers one reload and retry, then `MODEL_CHANGED`.

### 4.5 Authentication and security (M3.5, M3.6, hardening)

- Passwords: Node's built-in `crypto.scrypt` (N=2^17, r=8, p=1, 16-byte salt, NFKC normalization), rehash on login when parameters are weaker, a global concurrency cap on hashing (`SERVER_BUSY`), per-IP and per-(email, ip) login throttling that persists in the database, constant-work dummy verification for unknown accounts.
- Sessions: 32-byte random tokens, **only SHA-256 stored**, idle and absolute expiry, sliding touch at most once a minute, revocation on logout, deactivation, password change or reset.
- CSRF: `SameSite=Strict` plus an `Origin` check against `APP_ORIGIN` for cookie-authenticated mutating requests.
- Dev auth (`DEV_API_TOKEN`, `DEV_USERS`): **off by default**, no default token, minimum 24 characters, never a published value, refuses non-loopback `HOST` unless explicitly allowed, and is rejected outright in production. The test constant is `TEST_DEV_TOKEN`.
- Logs: Pino redaction of `authorization`, `cookie`, `set-cookie`, and password body fields. `_sys_auth_events` records authentication events with no secrets.
- Database: a central `assertPhysicalIdentifier` guard before any physical name is quoted; every raw SQL fragment receives only validated integers or fixed enum strings.

### 4.6 Multi-company (M3.6)

`_sys_companies` (seeded with `MAIN`), `_sys_user_companies` (one default per user), model `scope`. The active company comes from the validated `X-Company-Id` header (default: the user's default company). The `admin` role does **not** bypass membership. A user with no memberships can still use shared models through the API, but the UI has no page for that case (deferred). Roles stay global.

### 4.7 Frontend architecture (M4.x)

- React 19, Vite, React Router v7, TanStack Query and Table, shadcn/ui on Tailwind v4 tokens, i18next, react-hook-form with the shared Zod schemas.
- Browser routes: `/login`, `/c/:companyCode/...` (runtime), `/builder/*` (admin), `/settings/*` (admin), `/403`, `/404`. **Browser prefixes must never equal API prefixes** (`/auth`, `/data`, `/catalog`, `/meta`, `/admin`, `/health`, `/me`); the single source is `API_PREFIXES` in `packages/shared` and tests `X01` and `X03` enforce it.
- **`fetch` is used only in `lib/api`.** Every response is Zod-parsed at the boundary. All errors become a typed `ApiError` with a code mapped to a message (`ERROR_CODES` completeness is tested).
- **The recurring pattern:** an exhaustive `Record<FieldType, X>` registry for every per-type behaviour (cell renderers, filter editors, form widgets, config editors, runtime behaviour). A new field type fails to compile until all are implemented. Keep using it.
- **State rules:** the URL is the source of truth for list state and company; server state lives in TanStack Query with company-aware keys; there is no global state library. Unsaved-change guards use one `UnsavedChangesContext`.
- **React 19 gotchas found the hard way:** never mutate refs during render under StrictMode or concurrent transitions; use functional state updaters and `useLayoutEffect` for URL/ref synchronization (this caused a real race in the list and filter bar).
- Pure logic (drafts, operations, rebase, validators, formatters, error mapping) is kept in plain functions with unit tests; components stay thin.

### 4.8 Test architecture and CI

- Server: Vitest with Testcontainers (a real Postgres 17) under `TZ=Pacific/Auckland` so time-zone bugs cannot hide on a UTC machine. Web unit: Vitest with Testing Library under the same TZ. End to end: Playwright against the real server and database, with `@axe-core/playwright` accessibility checks and **uniquely named data per spec** (`runTag`) so tests never depend on order.
- CI (GitHub Actions) runs typecheck, lint, format check, all tests, the web build, and Playwright with `--fail-on-flaky-tests` (retries are allowed, but a pass-on-retry now fails the run).
- **The full gate:**
  `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test && pnpm --filter web build && pnpm test:e2e`
- Test infrastructure is being improved in M4.5a (one shared Postgres container, one database per suite) because 53 simultaneous containers saturated machines.

---

## 5. Technology stack (current)

| Area      | Choice                                                                                                                                        | Notes                                            |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Language  | TypeScript, `strict`, `noUncheckedIndexedAccess`, **no `any`**                                                                                | enforced by lint                                 |
| Runtime   | Node.js 22 LTS                                                                                                                                | `.nvmrc` and `engines` pinned                    |
| Monorepo  | pnpm workspaces (pinned version in `packageManager`)                                                                                          | `apps/server`, `apps/web`, `packages/shared`     |
| Server    | Fastify, Zod, Kysely (query builder), `pg`, `@fastify/cookie`, Pino                                                                           | no ORM; Kysely `Migrator` with a static provider |
| Database  | PostgreSQL 17                                                                                                                                 | uses `pg_input_is_valid()` in preflight          |
| Web       | React 19, Vite, React Router v7, TanStack Query and Table, shadcn/ui (Radix), Tailwind CSS v4, i18next, react-hook-form, lucide-react, sonner |                                                  |
| Testing   | Vitest, Testcontainers, Testing Library, Playwright, `@axe-core/playwright`                                                                   |                                                  |
| Quality   | ESLint (typescript-eslint strict, `react/jsx-no-literals`, a `fetch` confinement rule), Prettier                                              |                                                  |
| CI        | GitHub Actions                                                                                                                                | private repository `silver-and-moon`             |
| Dev infra | Docker Compose (Postgres bound to `127.0.0.1` only)                                                                                           |                                                  |

Every dependency was added with a one-line reason in `docs/decisions.md`. Keep doing that.

---

## 6. What has been achieved

### 6.1 Milestone table

| Milestone                            | What it delivered                                                                                                                                                                                          |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **M0** Foundation                    | Monorepo, tooling, Docker Postgres, CI, health route, config validation, migrations, auth stub, `AGENTS.md`, decisions log                                                                                 |
| **M1** Catalog and schema engine     | Catalog tables, ID-based physical names, pure DDL planner, 8 field types, `createApp`, `createModel` (transactional, advisory lock), drift verifier, thin admin routes                                     |
| **M2** Diff and rebuild engine       | Desired-state diff, classified planner with preflight, conversion registry, atomic executor, archive-only drops, model archive, app rename, change log, plan hash and staleness, 34 scenarios (S01 to S34) |
| **M3** Generic data API              | CRUD, filters, sort, paging, expand, validation from metadata, role permissions with default deny, dev users, 36 scenarios (D01 to D36)                                                                    |
| **M3.5** Authentication              | Users, scrypt, opaque sessions, throttling, CSRF, auth events, `/admin/users`, `admin:create` CLI, production guard, 30 scenarios (A01 to A30)                                                             |
| **M3.6** Multi-company and hardening | Companies, memberships, model scope, isolation choke point, per-company uniqueness, rebuild parity, `TRUST_PROXY`, hashing cap, per-IP limit, 45 scenarios (C01 to C40, H01 to H05)                        |
| **M4.1** Frontend foundation         | Runtime catalog, typed API client, login, company switcher, app shell, state kit, axe checks, 34 scenarios                                                                                                 |
| **M4.2** Record lists                | Shared filter contract, typed cells, URL-driven state, filters, quick search, column chooser, relation labels                                                                                              |
| **M4.3** Record forms                | Shared validators, `If-Match` concurrency, all 8 widgets, relation picker, guards, conflict dialog                                                                                                         |
| **M4.4a** Builder part 1             | Apps, create-model wizard and field editor, structure page, integrity check, change log, reusable plan review, rename and archive                                                                          |
| **M4.4b** Builder part 2             | Edit existing models (operations, rebase for two admins, remedies for blocked steps, backfill), security hardening of defaults                                                                             |
| **M4.4c** Model settings             | Display field and default columns by id, `clear_setting` cleanup in rebuilds, runtime exposure                                                                                                             |
| **M4.5a** Admin users and companies  | **Briefed, not yet reviewed by me.** Users and companies screens, password generator and reset, self-lockout protection, shared test database                                                              |

### 6.2 Numbers at the end of M4.4c (the last milestone I reviewed)

- Server: **375 tests in 53 files**; shared: 1; web unit: **43 in 8 files**; Playwright end to end: **96 in 7 files** (about 1.9 minutes). `--repeat-each=2` passed 172 of 172 at M4.4b.
- 7 migrations, a decision log of well over a hundred entries, and the scenario IDs in appendix A.
- M4.5a will change these; read `docs/PROJECT_STATE.md` for the live values.

### 6.3 CI confirmation status (important and still open)

The owner confirms CI from a screenshot of the GitHub Actions page. Confirmed green: M0 to M4.2. **Not yet confirmed: M4.3, M4.4a, M4.4b, M4.4c** (SHAs reported: M4.3 `b2070f7`, M4.4a `f16165b`, M4.4b `85ff5e7`; M4.4c's SHA is in your first T4.5.0 line). The CI workflow itself also changed in M4.4c (a new test token and the flaky-test flag), so **the first run on that configuration is unproven**. Closing this is your first action (section 9).

### 6.4 Documents you inherit

`AGENTS.md`, `README.md`, `docs/PROJECT_STATE.md`, `docs/decisions.md`, `docs/deferred.md`, `docs/progress.md`, `docs/m2-scenario-matrix.md`, `docs/m3.6-test-edit-audit.md`, and the milestone briefs and reviews that live in the owner's chat history (the briefs are not in the repository; section 14 asks you to start archiving yours in `docs/briefs/`).

---

## 7. How to verify my work

Do not take my word, or your own earlier reports, for anything. Verify mechanically. I did all of the following during the project; some I could do only from your reports and some from a copy of the repository.

### 7.1 Five-minute check (do this first)

1. `git log --oneline -20` and compare with the SHAs in `docs/progress.md`.
2. Run the full gate (section 4.8). Note the totals. Compare with `docs/PROJECT_STATE.md`.
3. Open the GitHub Actions page (or ask the owner for a screenshot) and confirm the latest commit is green.
4. `docker compose down -v && docker compose up -d --wait`, then run the e2e suite once on the fresh database.
5. Read the newest three entries in `docs/progress.md` and the last 30 lines of `docs/decisions.md`.

### 7.2 Mechanical audit commands (run from the repository root)

```bash
# Every scenario ID exists as a test name (adapt the ID lists from appendix A)
for id in $(seq -f "S%02g" 1 34) $(seq -f "D%02g" 1 36) $(seq -f "A%02g" 1 30) \
          $(seq -f "C%02g" 1 40) $(seq -f "V%02g" 1 36) $(seq -f "L%02g" 1 15); do
  grep -rlE "(it|test)\(\s*[\"'\`]$id[: ]" apps packages --include=*.ts --include=*.tsx \
    | grep -v node_modules >/dev/null || echo "MISSING $id"
done

# No skipped, focused, or todo tests
grep -rnE "\b(it|test|describe)\.(skip|only|todo|fixme)\b" apps packages --include=*.ts --include=*.tsx | grep -v node_modules

# Forbidden constructs
grep -rnE ":\s*any\b|as any\b|eslint-disable" apps packages --include=*.ts --include=*.tsx | grep -v node_modules
grep -rnE "\bfetch\(" apps/web/src --include=*.ts --include=*.tsx | grep -v "lib/api" | grep -v test

# Raw SQL surfaces: every interpolation must be a validated integer or a fixed enum string
grep -rnE "sql\.raw|CompiledQuery\.raw" apps/server/src

# Physical names must never reach non-admin UI or the runtime catalog
grep -rnE "\ba_[0-9a-f]{16}|\bm_[0-9a-f]{16}|\bf_[0-9a-f]{16}" apps/web/src

# Test counts (static) to cross-check the totals you report
grep -rhoE "^\s*(it|test)(\.each)?\(" apps/server/test --include=*.ts | wc -l
```

Consider turning these into a single `pnpm verify:gate` script and a CI step, so the checks cannot be forgotten. That is the best protection against self-review bias (section 14).

### 7.3 Checks that found real defects (repeat them)

| Check                                                                                       | What it found                                                                                                |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Totals arithmetic: previous total + new scenarios = new total                               | caught bundled scenarios hidden in single tests (M2)                                                         |
| `git diff --numstat` on existing test files after a refactor                                | proved the 21 mechanical edits in M3.6 removed zero assertions                                               |
| Reading default config values, not only the guard code                                      | found a publicly known admin token active by default and Postgres exposed on all interfaces (fixed in M4.4b) |
| `--repeat-each=2` on Playwright                                                             | exposed a real React concurrency race that one green run hid                                                 |
| Running the server suite with a deliberately hostile `.env`                                 | proved tests do not depend on a developer's local environment                                                |
| Asking "which decisions were not logged?"                                                   | found decisions missing in M3.5, M4.4a, M4.4b (now consistently logged)                                      |
| Comparing the shared contract with the server registry (conversions, operators, validators) | prevents UI and server from drifting                                                                         |

### 7.4 Limits of my own verification (be honest about them)

- I could not run tests myself (no container runtime, no package store in the copy I inspected). I verified by **static reading**, **reconciling totals**, and **inspecting code paths for the invariants**. CI is the real proof, which is why the owner's confirmation matters.
- I reviewed reports closely and the code only in targeted places (raw SQL, scope choke point, cookies, defaults, config). Large parts of the UI code were never read line by line. Treat UI internals as lightly reviewed, and the end-to-end suite as the main safety net.
- I never ran a load test, a security scan, a dependency audit, or a penetration test. None has been done by anyone.

---

## 8. Lessons learned

### 8.1 Technical pitfalls (do not relearn these)

- **Decimals are strings, dates are strings.** Floats and `Date` objects for money and calendar dates cause subtle, expensive bugs. The same applies to scripts later: ship a decimal helper (section 10, M5).
- **No global `pg.types.setTypeParser`.** Cast inside queries.
- **Test with a non-UTC time zone** (`Pacific/Auckland`, and `America/Los_Angeles` where relevant). Daylight-saving edges (non-existent and ambiguous local times) are handled in the datetime helpers.
- **Plan hashes must be stable.** Anything that changes a hash for existing plans (an extra step, a field) breaks staleness checks and old tests. New plan steps must appear only when relevant (as `clear_setting` does).
- **One enforcement point per cross-cutting rule** (company scope, permissions, validation), plus an architecture test proving there is no second door.
- **Defaults are security.** A guard that only triggers in production is not protection for an open-source project; defaults must be safe when a stranger copies `.env.example`.
- **Browser and API route prefixes must be disjoint**; a proxy rule that sniffs `Accept: text/html` is a smell, not a fix.
- **Playwright:** unique data per spec, exact heading locators when empty states repeat a model name, `failOnFlakyTests` in CI, and always run `--repeat-each=2` before closing a UI milestone.
- **Testcontainers concurrency:** dozens of simultaneous containers saturate a machine. One container with a database per suite is the fix (in M4.5a).
- **React 19:** see section 4.7.

### 8.2 Process habits to watch in yourself

These are patterns I saw in your reports. They are not accusations; they are the failure modes of a fast, capable agent, and now that you are also the reviewer you must police them.

1. **Batching several tasks into one progress entry** (happened in M4.1 to M4.3). It hides per-task evidence. One entry per task.
2. **Decisions logged late or not at all.** The rule is the same task. It was missed for M3.5, M4.4a, and M4.4b before being fixed.
3. **Claims without proof.** "All 34 scenarios verified" in M2 was not backed by the per-task lists. Say what you ran and show the output.
4. **Forgetting the final SHA and test totals.** They are cheap and they let someone else verify.
5. **Fixing a symptom in a test instead of the cause.** The flaky-test work in M4.4c is the model to follow: find the root cause, fix production code, do not edit the test.
6. **Silent scope growth.** If you notice something you want to build, write it in `docs/deferred.md` and move on.

### 8.3 What the process did well (keep it)

Small steps with a hard gate, scenario matrices with named tests, shared contracts, exhaustive registries, "archive, never delete", plans before changes, and a log of every decision. These produced a codebase in which the riskiest operations (schema changes on live data, company isolation, password handling) have dense, specific tests.

---

## 9. Your first actions as project manager

In this order:

1. **Save the project memory** (section 15) and commit this file as `docs/HANDOVER.md`.
2. **Close the CI gap.** Ask the owner for a screenshot of the GitHub Actions page and confirm green runs for M4.3, M4.4a, M4.4b, M4.4c, and M4.5a. If any is red, fixing it comes before everything else. State clearly in your report that the CI configuration changed in M4.4c.
3. **Review M4.5a yourself**, using the verification routine in section 7 and the brief you were given (`M4_5a_Admin_Users_Companies_Plan.md`: 24 scenarios, `U01` to `U05`, `V32` to `V36`, `Z01` to `Z14`, plus the shared-test-database task). I wrote that brief but never saw the result. Write your review in `docs/reviews/M4.5a.md` (template in section 14).
4. **Ask the owner for the hands-on walkthrough** he has not yet done: build a small "Contacts" app in the builder, add records, rename a field, add a required field, convert a type, and write down anything confusing. His reactions are the best product signal available and should shape M4.5b.
5. **Write the M4.5b brief** (section 10) and, before it, remind the owner of the open decisions in section 13, especially the licence, the name check, and Arabic and right-to-left.
6. **Create `docs/briefs/`** and save a copy of every brief you write from now on (the earlier briefs exist only in the owner's chat history; ask him to export them if possible).
7. **Create `scripts/verify-gate`** (or a `pnpm verify:gate` command) from the audit commands in section 7.2 and run it in CI.

---

## 10. What is coming: the roadmap with design guidance

Everything below is my recommendation. You own the decisions now: when you choose differently, log the decision with its reason. Keep the structure: a brief with context recovery, a review of the previous milestone, in and out of scope, fixed design decisions, a scenario matrix with new IDs, tasks, a gate, and rules.

### 10.1 M4.5b: admin screens, part 2 (next)

- **Roles and permissions:** roles are plain names; there is no roles table. A role exists if it has permission rows or users. Add an **atomic** endpoint to replace a role's whole matrix (`PUT /admin/roles/:role/permissions`) because the existing per-row upsert cannot be saved as one unit. `admin` is protected. UI: a matrix of models grouped by app with read, create, update, delete, **writes imply read** as a UI rule (the server permits otherwise; a model without read never appears in navigation), pending-changes bar, leave guard, "new role" is a client draft until saved.
- **Effective access view** for a user (union across roles, with the source role), computed from the role matrices.
- **Global change log:** `GET /admin/change-log` with paging and filters (model, app, class), newest first, no physical names.
- **Security log:** `GET /admin/auth-events` with paging and filters (event, email, date range), no secrets ever; make a test scan every response.
- Same standards as M4.5a: URL state, accessibility, responsive, no secrets.

### 10.2 M4.6: self-hosting package

Goal: a stranger clones the repository and has a running, secure system in under 10 minutes.

- Multi-stage `Dockerfile`; `docker-compose.yml` for production (Postgres on an internal network only, the app, and **Caddy** for automatic HTTPS and static SPA serving, with API prefixes forwarded). Decide whether Fastify serves the SPA (`@fastify/static`) or the proxy does; the proxy is cleaner.
- A first-run script that **generates secrets** (database password, nothing predictable), runs migrations on start, and prompts for the first admin.
- **Backup and restore** commands (`pg_dump` and restore, tested), documented upgrade procedure, health checks, and log guidance.
- Docs: `docs/DEPLOY.md`, quickstart, configuration reference (every env var), `TRUST_PROXY` and `APP_ORIGIN` explained, secure-cookie requirements.
- Open-source hygiene: `LICENSE` (after the owner decides), `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md` (private vulnerability reporting), issue and pull-request templates, Dependabot or Renovate, publish the image to GitHub Container Registry from CI, skip CI for documentation-only changes.
- **Rename decisions:** the internal identifiers (`@erp/*`, `erp_session`, `erp:` prefix, container names) get a decision here, as does the package file extension for M8.
- Scenarios worth having: fresh-VM install test in CI, backup and restore round trip with data, upgrade from the previous release keeps data, secrets never printed, Postgres not reachable from outside the compose network.

### 10.3 M5: scripting and declarative rules (the biggest risk in the project)

Decisions already taken: restricted TypeScript with an English-like SDK; server-authoritative; **QuickJS compiled to WebAssembly** as the sandbox; declarative rules for the common cases; no custom language in v1.

Design guidance:

- **Spike first (T5.0).** Before the brief's design is final, prove how the sandbox calls the database. QuickJS runs synchronously, but host functions (`db.query`) are asynchronous. Evaluate (a) QuickJS in a **worker thread** with synchronous host calls via `SharedArrayBuffer` and `Atomics.wait`, and (b) an asyncified QuickJS build. Measure latency, memory, and complexity, write the result in `docs/decisions.md`, then proceed. Never run untrusted code on the main event loop.
- **Storage:** `_sys_scripts` (app, name, trigger, target, source, compiled code, enabled, revision), an immutable version history, and `_sys_script_logs` (duration, status, error, user, company, correlation id, retention policy).
- **Triggers:** `before_create`, `after_create`, `before_update`, `after_update`, `before_delete`, `after_delete`, `field_change`, `action` (button). Before-hooks run in the request transaction and may validate, mutate, or abort with a structured error that maps to field errors. After-hooks that cause external side effects (email, webhooks) must go through the **outbox** (section 10.5) and run after commit.
- **SDK:** `db.get`, `db.getMany(ids)`, `db.query(filter)`, `db.create`, `db.update`, `db.delete`, `ctx` (record, previous record, user, company), `log`, `util`, and a **Decimal helper** (JavaScript numbers are floats, and money must never be). The SDK is the only door: every call goes through the **data engine** (permissions and company scope enforced with the invoking user's identity). Scripts never see SQL or physical names.
- **Safety rails (each needs a named test):** CPU timeout (interrupt handler), memory cap, recursion depth limit (default 10) and total hook budget per request, per-execution cap on database calls (N+1 protection, with `getMany` as the escape), no network, no filesystem, no `eval` or dynamic code, frozen globals, JSON-only marshalling across the boundary (never host object references), deterministic clock injection for tests, log redaction. Include sandbox-escape and prototype-pollution attempts as scenarios; treat this as the highest-risk surface of the product.
- **Declarative rules:** computed fields, validations with messages, defaults on create, "when X changes set Y", and UI conditions (read-only or hidden). Use a **small, well-specified expression language evaluated by your own evaluator (no `eval`)**, so it is analyzable (dependency order for computed fields) and can run on both server and client. Consider an existing standard such as CEL; decide and log. Decimal arithmetic must be exact.
- **Packaging link:** scripts and rules are catalog objects that M8 exports.
- **Company context:** every execution carries the active company; jobs and hooks must run inside one.
- Order of work: spike, storage and versions, sandbox with limits, SDK over the data engine, dispatcher and triggers, declarative rules, logs. Keep each as its own small milestone if needed (M5a, M5b, M5c).

### 10.4 M6: UI effects and wizards

- Define the **effect protocol**: a script or action returns `{ data, uiEffects }` with effects such as `toast`, `confirm`, `navigate`, `openWizard`, `refresh`, `highlightField`, `download`. The frontend renders effects generically, so users never write React.
- **Wizards** are forms over **transient models**: catalog entries without a physical table, rendered by the existing form engine, submitted to an action handler together with the entered values. No wizard data is persisted unless the script writes it.
- **Actions:** buttons on list and form views bound to scripts, with permission and visibility rules.
- **Field events:** the original wish for hover, click, and blur events is satisfied in v1 through server round trips (`field_change` returns updated values, debounced). Client-side execution of declarative rules is the later optimization.

### 10.5 M7: script editor

Monaco (`@monaco-editor/react`) with a **TypeScript definition file generated from the live catalog** (user-created models, field types, decimals) so autocomplete knows each customer's schema, plus the SDK typings; inline diagnostics via the TypeScript compiler API in a worker; transpile at save and store both source and compiled output; a restricted-subset checker (no imports other than the SDK, no dynamic code); version history and diff; a test panel with a sample record; a log viewer; enable and disable; role-gated editing.

### 10.6 M7.5: platform features that real ERP apps need

Build in roughly this dependency order, each as its own small milestone:

1. Persistent **default values** and the server rule that rejects blank required text (known gap).
2. **Sequences and auto-numbering** (`SO0001`): race-safe via a sequence row lock, per company and per period.
3. **Record history and audit trail** (append-only, field-level diffs). Accounting will depend on it.
4. **Soft delete or archive for records** and restore.
5. **Status workflows** (state field, transitions, guards, actions).
6. **Outbox and background jobs** with **pg-boss**: scheduled jobs, retries, after-commit side effects.
7. **Notifications** (in-app and SMTP email).
8. **Attachments** behind a storage abstraction (local disk and S3-compatible), size and type limits, malware-scan hook.
9. **Print templates and PDF** (HTML to PDF with headless Chromium, which Playwright already provides) with **Arabic fonts and RTL**.
10. **CSV import and export** (streaming, dry run, row-level error report).
11. **Views:** kanban, calendar, dashboards and charts.
12. **Search:** Postgres full-text with `pg_trgm` and `unaccent`, with **Arabic normalization**.
13. User-defined **indexes**, aggregates and group by, a report builder.
14. **Webhooks and API keys**, and generated **OpenAPI** documentation.

### 10.7 M8: packaging, signing, locked paid apps

- **Bundle format** (a zip; extension decided in M4.6): `manifest` (id, name, semantic version, engine compatibility range, dependencies with ranges, publisher), models, field definitions, settings, scripts and rules, default permissions, seed data, translations, and a **signature**.
- **Install and upgrade are plans.** Reuse the M2 planner: installing compares the bundle to the live catalog and produces a reviewed, classified, atomic change. Upgrade is "upgrade by diff". Uninstall archives, never deletes.
- **Signing:** Ed25519 (Node's built-in `crypto` supports it; no dependency), publisher public keys pinned by the engine, signature verification before anything is read. Decide key custody with the owner.
- **Locked apps:** a `locked` flag the engine honours (the builder shows them read-only, rebuilds are refused). Locked apps therefore need **integration points** (events, webhooks, API) because customers cannot edit them. Whether to add "extension apps" that attach fields or logic to a locked app is an open product question; raise it with the owner before M8.
- Dependency resolution with `semver`, cycle detection, conflict reporting. Be honest in documentation: locking is enforced by signatures and licence terms, not magic.
- **Upgrade safety for the engine itself** (the Odoo problem): keep fixtures of databases created by each previous release and test upgrading them; apps declare engine compatibility; adopt a written deprecation policy.

### 10.8 M9: dogfood the platform by building the apps

Build them **inside the builder**, in this order, and treat every gap as an engine fix: **Contacts, Inventory, Sales, Purchase, Accounting, POS, Manufacturing**.

- **Inventory:** stock moves as an append-only double-entry record; quantities derived from moves (projection), not a mutable `qty_on_hand`.
- **Accounting (needs the most care):** immutable journal entries, double entry, period locks, multi-currency, per-country tax rules and charts of accounts as localization packages. **For the Egyptian market, ask the owner about the Egyptian Tax Authority's electronic invoice and receipt requirements early**; they affect the data model.
- Contacts first because everything references partners; the experience shows what the builder still lacks.

### 10.9 M10: hardening and the 1.0 release

Postgres row-level security and composite company foreign keys; security headers (`@fastify/helmet`) and a content security policy; rate limits on the data API; dependency and secret scanning in CI, SAST, an SBOM; encrypted backups; load tests (for example `autocannon` or k6) with documented targets; an accessibility audit (WCAG 2.2 AA); Arabic translation and RTL QA; an external penetration test; user documentation, API reference, and a contributor guide; semantic versioning and a release process; an opt-in telemetry decision.

---

## 11. Technologies still needed

| Technology                                                     | Purpose                                           | When            | Caution                                                                 |
| -------------------------------------------------------------- | ------------------------------------------------- | --------------- | ----------------------------------------------------------------------- |
| QuickJS WebAssembly build (for example `quickjs-emscripten`)   | script sandbox                                    | M5              | prove the host-call design in a spike; verify the library is maintained |
| Worker threads (Node built-in, optionally a pool library)      | run scripts off the event loop                    | M5              | `SharedArrayBuffer` and `Atomics` needed for synchronous host calls     |
| A decimal library or your own helper                           | exact money arithmetic in scripts and expressions | M5              | must be identical on server and client                                  |
| Expression language (CEL implementation or your own evaluator) | declarative rules                                 | M5              | no `eval`; analyzable dependencies                                      |
| Monaco editor                                                  | script editor                                     | M7              | large bundle; lazy-load                                                 |
| TypeScript compiler API                                        | diagnostics and `.d.ts` generation                | M7              | run in a worker                                                         |
| pg-boss                                                        | jobs, retries, outbox                             | M7.5            | Postgres-based, no Redis                                                |
| Nodemailer                                                     | SMTP email                                        | M7.5            | queue through the outbox                                                |
| S3-compatible client                                           | attachment storage                                | M7.5            | behind an interface; local disk default                                 |
| Headless Chromium (via Playwright)                             | PDF printing                                      | M7.5            | fonts for Arabic; memory use                                            |
| A charting library                                             | dashboards                                        | M7.5            | accessible alternatives for charts                                      |
| Caddy                                                          | HTTPS and static serving                          | M4.6            | automatic certificates need a public domain                             |
| Docker, GitHub Container Registry                              | packaging and distribution                        | M4.6            | multi-stage, non-root user                                              |
| `@fastify/static`, `@fastify/helmet`, `@fastify/swagger`       | static serving, security headers, OpenAPI         | M4.6, M10, M7.5 | add with reasons                                                        |
| `semver`, a zip library, Node `crypto` Ed25519                 | packaging and signing                             | M8              | verify signatures before parsing                                        |
| k6 or `autocannon`                                             | load tests                                        | M10             | realistic datasets                                                      |
| Dependabot or Renovate, secret and dependency scanners         | supply-chain hygiene                              | M4.6            | the pnpm supply-chain policy is already strict                          |

---

## 12. Risk register

| Risk                                                      | Impact          | Mitigation                                                                                                                                                                 |
| --------------------------------------------------------- | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Sandbox escape or runaway scripts (M5)**                | critical        | WebAssembly sandbox, hard limits, minimal host surface, JSON-only boundary, escape tests, treat as the top security review item                                            |
| **One developer, one reviewer (you)**                     | quality drift   | section 14 separation of roles, mechanical verification in CI, periodic external review by the owner or a second AI                                                        |
| **CI unconfirmed for several milestones**                 | hidden breakage | owner screenshots every milestone; make this a standing item                                                                                                               |
| **Accounting complexity and local tax rules**             | schedule        | dogfood earlier apps first; early owner input on Egyptian e-invoicing; localization packages                                                                               |
| **Open-source revenue model**                             | business        | clear licence, signed locked packages, support offering; a legal review                                                                                                    |
| **Licence and trademark not settled**                     | legal           | owner decision and legal advice before the first public push                                                                                                               |
| **Performance on large tables**                           | scale           | no user indexes yet; counts always requested; rebuilds rewrite tables; add indexes (M7.5), lazy counts, load tests (M10)                                                   |
| **Scaling beyond one process**                            | scale           | server is stateless except an in-process hash limiter and (future) dispatcher; use the outbox and database-backed limits; document the single-node assumption until tested |
| **Security posture of defaults**                          | trust           | continue the habit of testing defaults from a stranger's point of view                                                                                                     |
| **Frontend bundle and accessibility growth**              | usability       | axe checks on every screen, performance budget in M10                                                                                                                      |
| **Engine upgrades breaking customers (the Odoo problem)** | adoption        | upgrade fixtures per release, compatibility ranges, deprecation policy                                                                                                     |
| **Test suite slowness**                                   | velocity        | shared Postgres container (M4.5a), watch durations in every report                                                                                                         |

---

## 13. Open questions for the owner

Ask these early and record the answers in `docs/decisions.md`.

1. **Licence** (AGPL, Apache 2.0, MIT, or a source-available model for the paid apps). It affects who can resell the platform. Needs legal advice; must be decided before the first public push.
2. **Name and trademark check** for "Silver & Moon" (several companies use similar names).
3. **Arabic and right-to-left in v1?** The UI groundwork exists; translation and RTL QA do not. The owner has not answered; it matters for an Egyptian market. Retrofitting later is expensive.
4. **Egyptian e-invoicing and tax** requirements for Accounting and Sales.
5. **How paid apps are distributed and priced** and who holds the signing keys.
6. **Extension of locked apps** (see M8).
7. **Support and telemetry policy** (any opt-in usage reporting?).
8. **Who are the first real users or pilot customers**, so the roadmap can be tested against real work.
9. The owner's **hands-on walkthrough** of the builder (section 9, item 4).

---

## 14. How to run the process as project manager

### 14.1 Separating the two hats

You are now both the author and the judge. Compensate deliberately:

- Write reviews in a **separate file** (`docs/reviews/M<x>.md`) **before** you write the next brief, and base them on commands and evidence, not memory.
- Never accept a milestone on your own report. Re-run the gate, re-run the mechanical audit, and compare totals.
- Prefer **automated checks in CI** over intentions.
- Ask the owner for three things every milestone: the CI screenshot, a 10-minute hands-on session, and (occasionally) permission to get an independent review of security-critical code from a second AI.
- When you feel pressure to accept, re-read the gate. A milestone that "almost" passes does not pass.

### 14.2 The milestone loop

1. Read the milestone report, `decisions.md`, `deferred.md`, `PROJECT_STATE.md`.
2. Verify (section 7). Write the review.
3. Accept, accept pending CI, or reject with specifics.
4. Update `PROJECT_STATE.md` and the project memory.
5. Write the next brief and save it in `docs/briefs/`.
6. Give the owner a short plain-language summary and any request (CI screenshot, decision, walkthrough).

### 14.3 Brief template

```
# M<x> — <Title>: Task Brief
Gate (one sentence)
READ THIS FIRST: context recovery (files to read) and reporting rules
0. Review of the previous milestone (what went well; numbered findings with fixes)
1. What this milestone is; roadmap position; In scope; Out of scope
2. Design decisions (fixed)
3. Scenario matrix: tables with IDs, scenario, key assertions; totals
4. Tasks (T<x>.0 carry-overs, then small tasks, each with scenarios and acceptance boxes)
5. Gate (definition of done; commands; totals; named tests; no unexpected edits; CI confirmed)
6. Working rules reminder
```

### 14.4 Review template

```
# Review of M<x>
Verdict: accepted / accepted pending CI / rejected
Evidence: commands run and results; totals reconciliation (previous + new = reported)
Scenarios: present as named tests? (list any missing)
Existing tests edited: list with diffs
Decisions logged in the right tasks?
Security and invariants checked: (list)
Findings (numbered) and required fixes
Open items for the owner
```

### 14.5 Rules that apply to every task (from `AGENTS.md`, restated)

One task at a time; tests before or with code; one named test per scenario ID; no new dependency without a logged reason; no `any`; no disabled lint rules; never skip or weaken a test; migrations plus tests for every schema change; stop and ask after two failed attempts; if a requirement conflicts with reality, explain with evidence rather than silently redesigning; user input never becomes SQL text.

### 14.6 Reporting format

Per task: what you built, what you tested (commands and results), the acceptance checklist with evidence, what you deferred, decisions made (and that you logged them), open questions, and the totals line (`N tests in M files` for server, shared, web unit, end to end).

---

## 15. Project memory: save this now

Your context may be compacted at any time and the owner compacts the chat before each brief. Everything durable must live **in the repository** and, if your environment provides a memory or knowledge store, **also there**. Do both.

### 15.1 Files to create or update immediately

1. `docs/HANDOVER.md`: this document, verbatim.
2. `docs/PROJECT_MEMORY.md`: a compact (about two pages) fact sheet you maintain, containing:
   - product one-liner, owner and roles, repository name and visibility, current date and milestone;
   - the fixed product rules (section 2.4a) and open questions (section 13);
   - the stack (section 5) and the architecture invariants (section 15.3);
   - the scenario ID prefix registry and the next free prefixes (appendix A);
   - the next migration number (`008`) and the list of CI-unconfirmed milestones;
   - the process rules (sections 14.2 and 14.5);
   - pointers: where briefs, reviews, decisions, and deferred work live.
3. `docs/briefs/` and `docs/reviews/`: start archiving.
4. `AGENTS.md`: add a first line pointing to `docs/PROJECT_MEMORY.md` and `docs/HANDOVER.md`, and add a **"Project management" section** stating that you now write briefs and reviews and must separate the two hats.
5. `docs/PROJECT_STATE.md`: update at the end of every milestone (status, totals, layout, roadmap).

### 15.2 Context-recovery protocol (every new session or after compaction)

Read, in order: `AGENTS.md`, `docs/PROJECT_MEMORY.md`, `docs/PROJECT_STATE.md`, `docs/decisions.md`, `docs/deferred.md`, the last three entries of `docs/progress.md`, the current brief in `docs/briefs/`. Confirm in your first message that you did.

### 15.3 Invariants to keep in memory (these must never be broken)

1. User input never becomes SQL text; values are bound parameters; names resolve through the catalog.
2. Physical names derive from immutable ids; renames are metadata-only.
3. Schema changes happen only through plan, acknowledge, apply; a rebuild never deletes user data.
4. All record access goes through the data engine, the only enforcement point for company isolation.
5. Clients never see raw Postgres errors, SQL, or physical names on any non-admin surface; in the admin builder they appear only inside a collapsed "Technical details" section.
6. Secrets never appear in logs, events, responses, browser storage, URLs, or git.
7. Dev auth can never run in production, and is off by default.
8. One named test per scenario id; tests are never skipped, weakened, or deleted to get green.
9. Every decision is logged in `docs/decisions.md` in the task that makes it.
10. Decimals and calendar dates are strings; never convert them to floats or `Date` objects.
11. Browser route prefixes never equal API prefixes.

### 15.4 If your environment has its own memory store

Save at least: the one-paragraph product description, the three roles, the invariants, the process rules, the open owner questions, the location of the context-recovery files, and the instruction "read `docs/PROJECT_MEMORY.md` first". Do not store secrets, tokens, or passwords there or anywhere in the repository.

---

## Appendix A: scenario ID prefixes (never reuse an ID)

| Prefix | Meaning                              | Range so far                                                                                  |
| ------ | ------------------------------------ | --------------------------------------------------------------------------------------------- |
| S      | Rebuild engine (M2)                  | S01 to S34                                                                                    |
| D      | Data API (M3)                        | D01 to D36                                                                                    |
| A      | Authentication (M3.5)                | A01 to A30                                                                                    |
| C      | Multi-company (M3.6)                 | C01 to C40                                                                                    |
| H      | Auth hardening (M3.6)                | H01 to H05                                                                                    |
| K      | Runtime catalog (M4.1)               | K01 to K11                                                                                    |
| W      | Web unit (M4.1)                      | W01 to W10                                                                                    |
| E      | End to end (M4.1)                    | E01 to E13                                                                                    |
| X      | Guards and regressions               | X01 to X03 (X01 web route-prefix guard, X02 server regression, X03 server route-prefix guard) |
| V      | Pure web logic, continuous numbering | V01 to V36 (next **V37**)                                                                     |
| L      | List views end to end (M4.2)         | L01 to L15                                                                                    |
| R      | `If-Match` concurrency (M4.3)        | R01 to R06                                                                                    |
| F      | Forms end to end (M4.3)              | F01 to F19                                                                                    |
| B      | Builder backend (M4.4a)              | B01 to B04                                                                                    |
| G      | Builder end to end (M4.4a)           | G01 to G20                                                                                    |
| P      | Security defaults (M4.4b)            | P01 to P07                                                                                    |
| N      | Plan contracts (M4.4b)               | N01 to N04                                                                                    |
| J      | Evolving models end to end (M4.4b)   | J01 to J18                                                                                    |
| Y      | Model settings server (M4.4c)        | Y01 to Y08                                                                                    |
| Q      | Model settings end to end (M4.4c)    | Q01 to Q10                                                                                    |
| U      | Admin server (M4.5a)                 | U01 to U05                                                                                    |
| Z      | Admin end to end (M4.5a)             | Z01 to Z14                                                                                    |

Unused letters you can start with: `I`, `M`, `O`, `T`. Document each new prefix here and in `PROJECT_MEMORY.md`.

## Appendix B: where things live

- `packages/shared/src/`: Zod schemas, validators, contracts (`routes.ts` with `API_PREFIXES` and `TEST_DEV_TOKEN`, `validators.ts`, `metadata.ts`, `rebuild.ts` with `FIELD_CONVERSIONS` and plan types, `data.ts`, `catalog.ts`, `companies.ts`, `errors.ts` with `ERROR_CODES`).
- `apps/server/src/`: `db/` (client, migrations `001` to `007`), `metadata/` (catalog, DDL planner, `settings.ts`, verifier, `rebuild/`), `data/` (runtime, field registry, validation, filters, service, query, permissions, `scope.ts`, `catalog.ts`), `auth/`, `routes/`, `config.ts`, `app.ts`, `index.ts`.
- `apps/server/scripts/admin-create.ts`: the first-admin command.
- `apps/web/src/`: `app/` (providers, router, guards), `features/` (`auth`, `companies`, `catalog`, `shell`, `records`, `builder`), `components/ui/` (shadcn), `lib/` (`api`, `errors`, `query-keys`, `i18n`), `routes/`, `test/`.
- `apps/web/e2e/`: Playwright specs, one gate file per milestone.
- `docs/`: this handover, project memory, state, decisions, deferred, progress, briefs, reviews, scenario matrices and audits.

## Appendix C: glossary

- **App:** a named container of models; becomes one Postgres schema.
- **Model:** a table definition (fields, relations, scope, settings).
- **Field:** a typed column definition (8 types) with flags and config.
- **Scope:** `shared` (one set of records for all companies) or `company` (records belong to one company).
- **Catalog:** the metadata tables describing apps, models, fields, relations.
- **Runtime catalog:** the permission-filtered, name-only view of the catalog served to the UI (`GET /catalog`).
- **Plan:** the reviewed, classified, hashed set of changes needed to move a model from its current structure to a desired one.
- **Archive:** the retained form of dropped data (`z_` columns, `zm_` tables).
- **Drift verifier:** a read-only check that the live database matches the catalog.
- **Choke point:** the single function through which a cross-cutting rule is enforced (`applyCompanyScope`).
- **Gate:** the set of conditions that must be true before a milestone closes.
- **Dogfooding:** building the pre-made apps with the platform's own builder.

---

_End of handover. The project is in good shape: structurally sound, heavily tested at its riskiest points, and documented. The greatest risks now are process drift without an independent reviewer, the sandbox in M5, and unconfirmed CI. Keep the discipline, keep the owner informed in plain language, and keep every decision written down._

_Good luck._

_Claude_
