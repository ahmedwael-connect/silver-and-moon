# Architecture & Engineering Decisions Log (ADR-lite)

Record every stack, tooling, and architectural decision made during the project with a concise reason.

| Date       | Milestone       | Decision                                                                                                                                 | Reason                                                                                                                                    |
| ---------- | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-11-18 | M0              | Monorepo managed with `pnpm` workspaces                                                                                                  | Fast installs, strict dependency isolation, and native workspace filtering.                                                               |
| 2026-11-18 | M0              | TypeScript strict mode (`strict: true`, `noUncheckedIndexedAccess: true`)                                                                | Catch null/index bugs at compile time across server, web, and shared packages.                                                            |
| 2026-11-18 | M0              | Kysely `Migrator` with static `MigrationProvider`                                                                                        | Already in stack (zero extra dependency), strict TypeScript migrations, and works identically in `tsx`, `dist/`, and Vitest.              |
| 2026-11-18 | M0              | `tsx` for server dev watch + `@testcontainers/postgresql` for DB tests                                                                   | Fast TypeScript execution in dev and real Postgres 17 containers in integration tests.                                                    |
| 2026-11-18 | M0              | `allowBuilds` in `pnpm-workspace.yaml` (`esbuild: true`)                                                                                 | Allows `tsx`/`vite` native binary postinstall under pnpm v12 supply-chain policy.                                                         |
| 2026-11-18 | M0              | Auth is a stub until after M3                                                                                                            | `DevTokenAuthProvider` behind `AuthProvider` interface validates `DEV_API_TOKEN` so routes stay decoupled from real auth.                 |
| 2026-11-18 | M0              | Default server port `3001` (with `5173` for Vite)                                                                                        | Avoids host port `3000` collisions while remaining configurable via `.env`.                                                               |
| 2026-11-18 | M0              | Tailwind CSS v4 via `@tailwindcss/vite`                                                                                                  | Zero-config Vite integration without extra PostCSS boilerplate.                                                                           |
| 2026-11-18 | M0              | `@erp/web` package named `"web"`                                                                                                         | Matches `pnpm --filter web build` directly as specified in the M0 brief.                                                                  |
| 2026-11-18 | M1              | Keep `postgres:17-alpine` service in `.github/workflows/ci.yml` alongside Testcontainers                                                 | `pnpm test` uses Testcontainers for isolated per-suite DBs, while `pnpm test:e2e` starts the real Fastify server against `DATABASE_URL`.  |
| 2026-11-18 | M1              | Immutable ID-based physical naming (`a_`, `m_`, `f_`, `fk_`, `uq_`, `ix_` + 16 hex)                                                      | Supersedes earlier `app_inventory.product` example; guarantees valid Postgres identifiers under 63 chars and makes renames metadata-only. |
| 2026-11-18 | M1              | Pure DDL planner via Kysely `DummyDriver` + `PostgresQueryCompiler`                                                                      | Keeps `ddl.ts` pure (no DB connection) while rendering all identifiers via `sql.id()`.                                                    |
| 2026-11-18 | M1              | Field type registry in `field-types.ts`                                                                                                  | Adding a new field type requires a single registry entry rather than scattered conditionals.                                              |
| 2026-11-18 | M1              | `targetModelId: "self"` sentinel in `createModel`                                                                                        | Enables self-referential `many_to_one` fields in M1 before M2's `addField` exists.                                                        |
| 2026-11-18 | M1              | `pg_advisory_xact_lock(7357001)` around schema-changing transactions                                                                     | Prevents concurrent DDL operations from deadlocking or interleaving.                                                                      |
| 2026-11-18 | M1              | Reuse `zod` in `@erp/shared`                                                                                                             | Shares input validation schemas between server routes and client without introducing a new dependency.                                    |
| 2026-11-19 | M1 (carry-over) | `MetadataError` typed codes mapped to HTTP `400` / `404` / `409`                                                                         | Keeps routes thin and maps domain/validation/conflict errors consistently to `{ error: { code, message } }`.                              |
| 2026-11-19 | M1 (carry-over) | `created_by` and `updated_by` system columns stored as plain `text`                                                                      | Avoids coupling model tables to a users table before real authentication is introduced (after M3).                                        |
| 2026-11-19 | M2 (T2.1)       | `_sys_change_log` has nullable `model_id` and `app_id`                                                                                   | Allows both model-level evolutions (`createModel` 0->1, rebuilds) and app-level renames to share one audit log.                           |
| 2026-11-19 | M2 (T2.2)       | Deterministic new-field IDs via `sha256(modelId\|baseRevision\|clientKey).slice(0, 16)`                                                  | Ensures plan and apply generate identical IDs and plan hashes without storing plans in the DB.                                            |
| 2026-11-19 | M2 (T2.2)       | Extended `MetadataError` HTTP mapping (`408` for `STATEMENT_TIMEOUT`, `423` for `LOCK_TIMEOUT`, `500` for `POST_APPLY_DRIFT`)            | Gives callers clear semantic HTTP status codes for timeout, lock contention, and post-apply drift.                                        |
| 2026-11-19 | M2 (T2.3)       | Single conversion registry in `conversions.ts` using Postgres 17 `pg_input_is_valid()` for preflight                                     | Centralizes allowed casts, classification, and overflow/format checks without risking cast exceptions during preflight.                   |
| 2026-11-19 | M2 (T2.4)       | 6-phase deterministic step ordering (archives -> type-change archives -> alters/renames -> adds -> constraints/indexes -> metadata-only) | Guarantees safe dependency order and reproducible `planHash` across plan and apply.                                                       |
| 2026-11-19 | M2 (T2.4)       | `planHash` excludes live preflight row counts                                                                                            | Live row counts can change between plan and apply; apply re-runs preflight inside the transaction instead.                                |
| 2026-11-19 | M2 (T2.5)       | Parameterized `backfillValue` execution via `CompiledQuery.raw(sql, [param])` and configurable `LOCK_TIMEOUT_MS`/`STATEMENT_TIMEOUT_MS`  | Prevents SQL injection on `backfillValue` and ensures lock/statement timeouts abort cleanly with zero partial changes.                    |
| 2026-11-19 | M2 (T2.6)       | `archiveModel` routes through `planModelChange`/`applyModelChange` while `renameApp` is a direct logged transaction                      | Keeps model archive under the same hash/acknowledgement/drift-check guarantees while keeping app metadata renames lightweight.            |
| 2026-11-19 | M3 (T3.0)       | `STATEMENT_TIMEOUT` mapped to HTTP `504` (instead of `408`)                                                                              | Server-side statement timeout is a gateway/server timeout (`504`), not a slow client (`408`).                                             |

### M3 (T3.2) — No global `pg.types.setTypeParser`; per-query `::text` selection & optional `ErrorResponse.details`

- **Decision:** Do not call global `pg.types.setTypeParser` (e.g., for `bigint` or `date`), because it would alter M1/M2 query behavior such as `count(*)` results. Instead, `data` queries select `date` and `number` (`bigint`) columns with `::text` and parse them in `FIELD_RUNTIME_REGISTRY`, while `numeric` arrives as string and `timestamptz` arrives as `Date` (`toISOString()`, millisecond precision; microseconds are truncated at the API boundary).
- **Decision:** Extend `ErrorResponse.error` with an optional `details?: ErrorDetail[]` (`{ field?: string; code: string; message: string }`) so validation and filter errors can report all failing fields cleanly without breaking existing error callers.

### M3 (T3.4) — Hard delete in M3 (soft delete deferred)

- **Decision:** `DELETE /data/:app/:model/:id` performs a physical `DELETE` in Postgres in M3, relying on foreign key `ON DELETE` rules (`restrict` -> 409 `RECORD_REFERENCED`, `set_null` -> sets referencing column to `NULL`). Soft delete and record audit history are deferred to a later milestone.

### M3 (T3.5.0 backfill) — `page.hasMore`, `preResolvedRuntime`, and `DEV_USERS` shape

- **Decision (`page.hasMore`):** `GET /data/:app/:model` fetches `limit + 1` rows and returns `page.hasMore: boolean` alongside `limit` and `offset`, avoiding an extra `COUNT(*)` query unless `withTotal=true` is explicitly requested.
- **Decision (`preResolvedRuntime`):** `RecordService` and `QueryService` methods accept an optional `preResolvedRuntime?: ModelRuntime` so HTTP data routes resolve `(app, model)` and check permissions once per request without issuing a second catalog lookup.
- **Decision (`DEV_USERS` shape):** `DEV_USERS` is a JSON-encoded array of `{ token: string, id: string, roles: RoleName[] }` (each `role` matching `ApiNameSchema`), validated by Zod at startup in `loadConfig`.

### M3.5 (T3.5.1) — `@fastify/cookie` dependency

- **Decision:** Add `@fastify/cookie` to `apps/server` to parse and set the `erp_session` `HttpOnly`, `SameSite=Strict` cookie cleanly using Fastify's official plugin rather than hand-rolling `Cookie` / `Set-Cookie` header parsing.

### M3.5 (T3.5.2) — Password hashing (`crypto.scrypt`, OWASP parameters, NFKC)

- **Decision:** Use Node's built-in `crypto.scrypt` with no external password-hashing dependency.
- **Parameters & Source:** Following the OWASP Password Storage Cheat Sheet recommendation for `scrypt` (`N=2^17` = `131072`, `r=8`, `p=1`, 16-byte random salt, 64-byte derived key), stored as `scrypt$N$r$p$<salt_b64>$<hash_b64>` and verified with `crypto.timingSafeEqual`. `maxmem` is set to `max(256 MiB, 256 * N * r * p)` so Node does not reject the 128 MiB working memory required by `N=2^17, r=8, p=1`.
- **Normalization & Policy:** Passwords are normalized with Unicode `NFKC` (never trimmed), must be 12–128 characters, and must not equal the user's email. Login automatically rehashes stored passwords when `N < SCRYPT_N`.

### M3.5 (T3.5.4) — Opaque SHA-256 sessions & `AuthUser` identity shape

- **Decision (Opaque sessions):** Use opaque 32-byte `base64url` session tokens stored as `sha256(token)` hex in `_sys_sessions`, rather than JWTs, so sessions can be revoked immediately on logout, user deactivation, password change, or admin reset, and a database leak does not expose usable tokens.
- **Decision (`AuthUser` shape):** Extend `AuthUser` with optional `email?: string` and `displayName?: string`. User IDs are UUIDs stored in `_sys_users.id`, while `created_by` / `updated_by` in dynamic model tables remain `text` so both session UUIDs and M0–M3 dev-user string IDs (`dev-admin`, etc.) work without breaking existing data.

### M3.5 (T3.5.6) — CSRF protection (`SameSite=Strict` + `Origin` header check)

- **Decision:** Protect cookie-authenticated mutating requests (`POST`, `PUT`, `PATCH`, `DELETE`) using `SameSite=Strict` on `erp_session` combined with a strict `Origin === APP_ORIGIN` check in `createCsrfPreHandler` (403 `CSRF_REJECTED` on mismatch/missing), rather than issuing and round-tripping separate CSRF tokens. `GET` requests and `Authorization: Bearer` requests are exempt.

### Product (2026-11-19) — Architecture, Scripting, Packaging, Target Audience, and Licensing

- **Single-tenant deployments:** Single tenant per deployment; one database per customer.
- **v1 scripting & declarative rules:** v1 scripting is restricted TypeScript with an English-like SDK, plus a declarative rules layer for common cases. Custom syntax is reviewed after dogfooding and, if needed, added as a translator onto the same engine.
- **Open-source, self-hosted extensibility:** The project is open source and self-hosted. Customers customize through apps and scripts, not by editing engine code.
- **Paid pre-built apps:** Paid pre-built apps are locked packages (signed, with a locked flag enforced by the official engine). Customers can still build their own apps from scratch.
- **Target audience & UX focus:** The builder targets developers and functional consultants; end-user list and form screens get the most polish.
- **Licensing:** The licence is not chosen yet. It must be decided before the first public push.

### Product (2026-11-19) — Multi-company support in single-tenant deployments

- **Multi-company scope:** Multi-company support is required in a single-tenant deployment. Models have scope `shared` or `company`.
- **Schema & isolation:** Per-company models receive a `company_id` column, and the data engine enforces isolation automatically.
- **Active company resolution:** The active company comes from an `X-Company-Id` header validated against the user's company memberships.
- **Uniqueness & roles:** Uniqueness constraints on per-company models are composite with `company_id`. Roles remain global in v1.
- **Settings & hardening:** Company-specific app settings live in per-company settings models. Database-level row security (RLS) is deferred to a later hardening pass.

### M3.6 (2026-11-19) — Multi-company foundation & auth hardening

- **Active company in `X-Company-Id` header, never in session:** Resolving the active company per HTTP request prevents two browser tabs on different companies from overwriting each other's context.
- **`admin` role does not bypass company membership:** An admin who is not a member of company B receives `403 COMPANY_FORBIDDEN` on B's data (and can manage memberships via `/admin/users/:id/companies`).
- **Single data-engine choke point (`applyCompanyScope`):** All `/data/*` queries, writes, counts, relation checks, and `expand` lookups pass through `applyCompanyScope`, verified by the `C38` architecture test. Database-level RLS and composite foreign keys remain deferred to a hardening pass.
- **Auth hardening (`T3.6.1`):** Added `TRUST_PROXY` (default `false`), `PasswordHashLimiter` (default 4 concurrent `scrypt` operations, 5s queue timeout -> `503 SERVER_BUSY`), and per-IP login rate limiting (default 30/min -> `429 TOO_MANY_ATTEMPTS`) using existing `_sys_login_attempts`.

### M4.1 (2026-11-19) — Frontend libraries & conventions

- **`react-router-dom` (v7):** Standard client-side routing (`createBrowserRouter`) for `/c/:companyCode/...`, `/login`, `/builder/*`, and `/admin/*`.
- **shadcn/ui (`@radix-ui/react-dialog`, `@radix-ui/react-dropdown-menu`, `@radix-ui/react-slot`, `clsx`, `tailwind-merge`):** Accessible, owned UI primitives styled with Tailwind v4 CSS variables.
- **`lucide-react` & `sonner`:** Crisp icon set and accessible `aria-live` toast notifications.
- **`react-hook-form` & `@hookform/resolvers`:** Form state and Zod-backed validation (used from M4.1 login/change-password through M4.2+).
- **`i18next` & `react-i18next`:** Externalized UI copy via `t("key")` (`react/jsx-no-literals`) and `dir` plumbing for future RTL/Arabic support.
- **`zod` (in `apps/web`):** Boundary validation of all API responses against `@erp/shared` schemas.
- **`vitest`, `jsdom`, `@testing-library/react`, `@testing-library/jest-dom`, `@testing-library/user-event`:** Fast DOM unit and component tests for `apps/web` included in `pnpm test` and CI.
- **`eslint-plugin-react` & `@axe-core/playwright`:** Enforces `react/jsx-no-literals` and automated WCAG AA accessibility audits in Playwright E2E tests.

### M4.2 (T4.2.0) — Disjoint browser and API route prefixes (`/settings/*` vs `/admin/*`)

- **Decision:** Rename browser admin routes from `/admin/*` to `/settings/*` and remove the Vite `Accept: text/html` proxy bypass, keeping browser top-level prefixes (`/login`, `/c`, `/builder`, `/settings`, `/403`, `/404`) strictly disjoint from server API prefixes (`/auth`, `/data`, `/catalog`, `/meta`, `/admin`, `/health`, `/me`), verified by `X01`.

### M4.2 (T4.2.1) — Shared filter-operator contract in `@erp/shared`

- **Decision:** Define `FILTER_OPERATORS_BY_FIELD_TYPE`, `SYSTEM_COLUMN_FILTER_OPERATORS`, `UI_FILTER_OPERATORS_BY_FIELD_TYPE`, and `UI_SYSTEM_COLUMN_FILTER_OPERATORS` in `packages/shared/src/data.ts` so both the server's `FIELD_RUNTIME_REGISTRY` / `SYSTEM_COLUMNS` and the browser filter builder derive from a single source of truth without drifting.

### M4.2 (T4.2.2) — String-only decimal formatting, timezone-safe calendar dates, `getDisplayField` heuristic, and `TZ=Pacific/Auckland` web tests

- **Decision:** Format decimal strings directly with regex grouping (`formatDecimalString`) without ever calling `Number()` or `parseFloat()`; format `YYYY-MM-DD` calendar dates in UTC from their parsed calendar components (`formatCalendarDate`) so they never shift a day across timezones; resolve relation display labels with the 4-rule `getDisplayField(model)` heuristic; and run `apps/web` Vitest unit tests under `TZ=Pacific/Auckland`.

### M4.2 (T4.2.3) — URL query parameters (`q`, `f`, `sort`, `page`, `size`) as single source of truth with Zod + catalog validation

- **Decision:** Encode list view state in URL query parameters (`q`, `f`, `sort`, `page`, `size`), where `f` is a single-level UI filter JSON `{ match: "all" | "any", conditions: [{ field, op, value }] }` (max 4,000 chars, max 20 conditions) validated against Zod and the live catalog before building the server filter AST, rejecting any malformed or hostile URL input with safe defaults and a dismissible notice before any request reaches the API.

### M4.2 (T4.2.4–T4.2.6) — `@tanstack/react-table` manual-mode `DataTable`, per-user column preferences, and single-shot stale-catalog recovery

- **Decision (`@tanstack/react-table`):** Add `@tanstack/react-table` (`^8`) to `apps/web` for headless manual-mode table column, header, and row rendering while keeping sorting, filtering, and offset pagination server-authoritative.
- **Decision (Column preferences & stale-catalog recovery):** Persist visible column choices in `localStorage` under `erp:columns:<userId>:<app>.<model>` (dropping any field absent from the catalog and requiring at least 1 visible column), and recover from schema drift (`MODEL_CHANGED`, unknown `fields`/`sort`/`filter`/`expand`) by clearing the catalog ETag cache and refetching `/catalog` at most once per model revision.

### M4.3 (T4.3.0) — Single `API_PREFIXES` source of truth and limited rename to **Silver & Moon**

- **Decision (`API_PREFIXES`):** Define `API_PREFIXES` once in `packages/shared/src/routes.ts` and consume it in Vite dev proxy (`apps/web/vite.config.ts`), browser route collision test `X01`, and server route prefix audit `X03` so adding any new server top-level prefix without updating `API_PREFIXES` fails `X03`.
- **Decision (Limited rename to Silver & Moon):** Define `BRAND_NAME = "Silver & Moon"` (`packages/shared/src/routes.ts`) and `brand.name` in i18n for user-facing surfaces (`<title>`, login heading, shell header, `README.md`, `PROJECT_STATE.md`, root `package.json` `name: "silver-moon"`). Keep internal identifiers (`@erp/*`, `erp_session`, `erp:` localStorage keys, Docker names) unchanged until M4.6/M8.

### M4.3 (T4.3.1) — Shared pure validators in `@erp/shared`

- **Decision:** Move pure value validation (`validateTextValue`, `validateSafeInteger` with `BigInt` range comparison, `validateDecimalString` without float conversion, `validateBooleanValue`, `validateCalendarDate`, `validateIsoDatetime`, `validateSelectOption`, `validateUuid`, and `extractSelectOptions`) into `packages/shared/src/validators.ts` so both the server's `FIELD_RUNTIME_REGISTRY` and the browser form schema call the exact same functions.

### M4.3 (T4.3.2) — `If-Match` optimistic concurrency & monotonic `updated_at`

- **Decision:** Support optional `If-Match: "<updatedAt>"` headers on `PATCH` and `DELETE /data/:app/:model/:id` via a single compare-and-set SQL statement (`date_trunc('milliseconds', "updated_at") = ...`) wrapped in `applyCompanyScope`. On 0 matched rows, run a scoped existence check to return `412 RECORD_CHANGED` when present in the active company or `404 RECORD_NOT_FOUND` when missing or in another company (zero existence leak). Set `updated_at = greatest(now(), date_trunc('milliseconds', "updated_at") + interval '1 millisecond')` on every update so rapid same-millisecond writes remain strictly monotonic. Malformed `If-Match` returns `400`; absent `If-Match` preserves last-write-wins behavior.

### M4.3 (T4.3.3) — Form mapping, DST datetime policy, and dirty tracking

- **Decision (Ambiguous DST fall-back resolution):** `localInputToUtcIso` detects nonexistent spring-forward local times via round-trip component check (`NONEXISTENT_LOCAL_TIME`) and resolves ambiguous fall-back repeated hours deterministically to the **first occurrence** (earlier UTC instant).
- **Decision (Form state & dirty tracking):** Form values are plain strings (`""` for empty optionals; `"true"`/`"false"` for required booleans). `formValuesToPatchPayload` compares against `initialValues` so reverting a field clears dirtiness, clearing an optional field sends `null`, and blank required `text` is blocked in the UI without trimming stored text.

### M4.3 (T4.3.4–T4.3.6) — Exhaustive widget registry, shared unsaved-changes guard, and focus refetch

- **Decision (`FIELD_WIDGETS` & `UnsavedChangesContext`):** Map all 8 field widgets in `FIELD_WIDGETS: Record<FieldType, FieldWidget>` (`apps/web/src/features/records/field-widgets.tsx`) for compile-time exhaustiveness, coordinate `useBlocker`, `beforeunload`, `CompanyContext.switchCompany`, and `AuthContext.logout` through `UnsavedChangesContext` (with a shared bypass ref so confirmed leave never triggers a duplicate dialog), and configure `refetchOnWindowFocus: "always"` on record detail queries so returning to a dirty tab always checks for background changes.

### M4.4a (T4.4.0) — Invariant 5 admin-builder clarification and M4.4a/M4.4b split

- **Decision (Invariant 5 refinement):** Clarify in `docs/PROJECT_STATE.md` that Invariant 5 applies to every non-admin surface, and that in the admin builder, physical identifiers and SQL may appear **only** inside a collapsed `"Technical details"` section (never on model structure tables, lists, or uncollapsed views).
- **Decision (Builder milestone split):** Split M4.4 into **M4.4a** (apps, create-model wizard + field editor, read-only model page, integrity check, change log, reusable plan-review rename/archive) and **M4.4b** (evolving existing models, backfill prompts, display field & default columns, two-admin conflicts).

### M4.4a (T4.4.1–T4.4.7, backfilled) — Overview, error tracing, sanitized logs, and reusable PlanReview

- **Decision (Archived relation targets):** `MetadataService.createModel` checks `targetModel.status !== "active"` and throws `RELATION_TARGET_NOT_FOUND` so archived models cannot be targeted by new relations.
- **Decision (`x-request-id` error propagation):** Fastify's `setErrorHandler` sets `x-request-id` on error responses and `ApiError.requestId` stores it so `POST_APPLY_DRIFT` surfaces the server request ID to administrators.
- **Decision (Sanitized change-log summaries):** `createModel` writes logical step descriptions to `_sys_change_log` and `summarizeChangeSteps` strips physical identifiers (`a_`/`m_`/`f_`/`ix_`/`ixc_`/`uq_`), keeping Invariant 5 intact on the Builder model page.
- **Decision (`FIELD_CONFIG_EDITORS` registry):** Map all 8 field-type config editors in `FIELD_CONFIG_EDITORS: Record<FieldType, FieldConfigEditorComponent>` (`apps/web/src/features/builder/field-config-editors.tsx`) for compile-time exhaustiveness.
- **Decision (`PlanReviewDialog` contract):** Keep `PlanReviewDialog` agnostic of rename/archive specifics (`modelId`, `modelApiName`, `desiredSpec`, `title`, `onApplied`) so M4.4b reuses it for edit-mode schema changes.

### M4.4b (T4.4b.0) — Security defaults & runtime identifier hardening (`P01`–`P07`)

- **Decision (Safe-by-default dev auth & loopback binding):** Set `ENABLE_DEV_AUTH=false` and `HOST=127.0.0.1` by default in `apps/server/src/config.ts` and `.env.example`, bind Postgres to `127.0.0.1` in `docker-compose.yml`, remove the published `"dev-secret-token"` default, require `>= 24` chars and reject `FORBIDDEN_DEV_TOKENS` when dev auth is enabled (falling back to `TEST_DEV_TOKEN` only under `NODE_ENV=test`), and reject `DEV_AUTH_ALLOW_REMOTE` in `production`.
- **Decision (`assertPhysicalIdentifier`):** Validate every schema/table/column identifier (`^[amfz]_[0-9a-f]{16}(_[0-9]+)?$` or system column allow-list) inside `ModelRuntimeCache.loadAndCache`.

### M4.4b (T4.4b.1) — Shared `FIELD_CONVERSIONS` & `PlanBlockedCode`

- **Decision (`FIELD_CONVERSIONS` & `PlanBlockedCode`):** Export `FIELD_CONVERSIONS` and `PLAN_BLOCKED_CODES` (`PlanBlockedCode`) from `packages/shared/src/rebuild.ts` and populate `blockedCode` on every blocked `PlanStep` in `planner.ts` without modifying `computePlanHash` (preserving all existing S-suite plan hashes).

### M4.4b (T4.4b.2) — Operation-based edit log, pure rebase, and exhaustive `BLOCKED_REMEDIES`

- **Decision (Operation log & pure rebase):** Represent edit-mode changes as an ordered `EditOperation[]` (`add_field`, `edit_field`, `remove_field`, `reorder`) applied over an immutable `base` model (`applyOperations` / `draftToDesiredSpec`), enabling per-change Undo and deterministic two-admin conflict resolution (`rebaseOperations`).
- **Decision (`BLOCKED_REMEDIES`):** Map every `PlanBlockedCode` in `BLOCKED_REMEDIES: Record<PlanBlockedCode, RemedyDescriptor>` (`apps/web/src/features/builder/remedies.ts`) for compile-time exhaustiveness (`TS2741`).

### M4.4b (T4.4b.3–T4.4b.6, backfilled) — Field editing locks, scope notices, auto-replan, CLI test isolation, and G03 locator

- **Decision (`lockedSelectValues`):** Pass existing `select` option values as `lockedSelectValues` to `SelectConfigEditor` in `edit_existing` mode (`apps/web/src/features/builder/field-config-editors.tsx`, `FieldEditorDialog.tsx`), disabling value edits and removals while allowing relabeling, reordering, and adding new options so stored record values are never orphaned silently.
- **Decision (`modelScope` notice & debounced auto-replan in `PlanReviewDialog`):** Extend `PlanReviewDialog` (`apps/web/src/features/builder/PlanReviewDialog.tsx`) with optional `modelScope` (rendering a notice that schema changes and preflight checks cover records of all companies when `scope === "company"`) and a 250ms debounced auto-replan effect whenever `desiredSpec` updates (such as entering backfill values or undoing a blocked step) while keeping M4.4a rename/archive callers backwards compatible.
- **Decision (`admin-create.ts` test hermeticity):** Skip `process.loadEnvFile("../../.env")` inside `apps/server/scripts/admin-create.ts` when `process.env.NODE_ENV === "test"` so CLI tests remain hermetic and unaffected by local developer `.env` files.
- **Decision (`G03` exact heading locator):** Update `G03` in `apps/web/e2e/m4-4a.gate.spec.ts` to `getByRole("heading", { name: "Note", exact: true })` so `<h1>Note</h1>` does not collide in Playwright strict mode with `<h2>No Note records yet</h2>` rendered on the same empty model list page.

### M4.4c (T4.4c.0) — Playwright flaky-test failure & CI token alignment

- **Decision (Fail on flaky E2E tests in CI):** Enable `failOnFlakyTests: Boolean(process.env.CI)` in `apps/web/playwright.config.ts` and pass `--fail-on-flaky-tests` in `.github/workflows/ci.yml` (also aligning CI `DEV_API_TOKEN` to `test-only-dev-api-token-silver-and-moon-01`) so any test that only passes on retry fails CI visibly instead of showing green.
- **Decision (`pendingSearchRef` in `record-list.tsx`):** Guard `latestStateRef.current = decoded` during renders with `pendingSearchRef.current` so intermediate React Query / React Router transition renders under load never overwrite rapid URL state changes (`applyUrlState` / `L03`) with a stale `decoded` snapshot before `searchParams` catches up.
- **Decision (`E05` and `G20` repeat-run locator hardening):** Disambiguate `E05` in `apps/web/e2e/m4-1.gate.spec.ts` (`{ name: "Invoice", exact: true }`, same empty-state heading collision as `G03`) and scope `G20` in `apps/web/e2e/m4-4a.gate.spec.ts` to `a[href="/c/MAIN/apps/${appApi}/synced_task"]` so repeat runs against a shared DB remain deterministic under `--repeat-each=2`.

### M4.4c (T4.4c.1) — Model settings storage, direct `PUT`, and structured `SETTINGS_INVALID` details

- **Decision (Direct `PUT /meta/models/:modelId/settings` without plan/apply):** Model settings changes are metadata-only and always safe; applying them directly under `pg_advisory_xact_lock` with `baseRevision` compare-and-set (`409 PLAN_STALE`) + `revision` bump (`+1`) avoids empty DDL plan/apply ceremony while keeping catalogs, ETags, and concurrent structure edits synchronized.
- **Decision (`_sys_change_log` reuse without schema changes):** Log settings updates directly into `_sys_change_log` using existing columns (`plan_hash = 'update_model_settings'`, `highest_class = 'metadata_only'`, plain-language `steps` description with no physical names or internal IDs).
- **Decision (`MetadataError.details` & optional `ModelDto.settings`):** Extend `MetadataError` with optional `details?: ErrorDetail[]` for field-targeted `SETTINGS_INVALID` reporting in the Builder UI, and type `ModelDto.settings?: ModelSettings` as optional in TypeScript so earlier unit test fixture literals remain 100% unchanged while `GET /meta/models/:id` and `PUT /meta/models/:id/settings` always emit parsed `settings`.

### M4.4c (T4.4c.2) — `clear_setting` rebuild cleanup, verifier reference check, and `/catalog` exposure

- **Decision (`clear_setting` Phase 6 step in M2 rebuilds):** Emit explicit `metadata_only` steps (`op: "clear_setting"`, `sql: []`) during `planModelChange` when an archived field is referenced by `settings`, or when `displayFieldId` converts away from `text`, and apply `computeCleanedSettings` inside `applyModelChange` in the same transaction. Models with no affected settings emit zero steps so `planHash` and S-suite tests remain byte-for-byte identical.
- **Decision (Drift verifier `invalid_setting_reference` check):** Check `model.settings` in `verifyModel` so any dangling field ID or non-text `displayFieldId` fails post-apply verification rather than remaining silent.
- **Decision (Optional `displayField` / `defaultColumns` types on `CatalogModel`):** Emit `displayField: string | null` and `defaultColumns: string[] | null` unconditionally on `GET /catalog` (resolved via IDs in memory inside the existing 4-query budget, zero IDs leaked), while marking them optional on `CatalogModel` in TypeScript so earlier M4.2/M4.3 unit fixtures stay unchanged.

### M4.4c (T4.4c.3) — Runtime display-field precedence, ordered default columns, and "Use model defaults"

- **Decision (Preserve `activeColumnIds` order in `DataTable` columns):** Update `tableColumns` in `apps/web/src/routes/record-list.tsx` to iterate `activeColumnIds` in order rather than re-sorting user fields by catalog position, so model `defaultColumns` order (and user-saved column order) is rendered faithfully.
- **Decision (Relabel column chooser reset action to `"Use model defaults"`):** Keep `data-testid="reset-columns-btn"` on the `ColumnChooser` reset button while updating its label to `t("list.useModelDefaults")` (`"Use model defaults"`), clearing `localStorage` back to model defaults (or automatic when unset) without breaking M4.2 `L07`.

- **Decision (Concurrent React 19 URL/filter synchronization in `RecordListView` and `FilterBar`):** Move `pendingSearchRef` clearing into `useLayoutEffect` in `apps/web/src/routes/record-list.tsx` instead of mutating refs during `<StrictMode>`/concurrent render, and replace `FilterBar`'s render-mutated `latestConditionsRef` with functional updaters on `onFilterChange` so urgent local UI state changes never drop in-flight React Router `startTransition` updates (eliminating `M4.2` `L03`/`L04` flakes without touching any test).

## M4.4c — T4.4c.4 Builder Settings Panel

- **Decision (Explicit default-columns checklist starts unchecked when model is Automatic):** Rather than pre-checking all active fields when `settings.defaultColumnIds` is `null`, the checklist leaves boxes unchecked with an explicit `"Automatic mode"` notice and keeps `"Reset to automatic"` disabled until the user checks fields (and disables Save with an inline error if all boxes are manually unchecked rather than using Reset). This keeps `null` (Automatic, including automatic inclusion of future new fields and mobile 8-col cap) unambiguously distinct from `[allCurrentFields]` and avoids accidental fixed snapshots.
- **Decision (Post-rebuild `clear_setting` notice propagation):** Read `result.plan.steps.filter((s) => s.op === "clear_setting")` from `PlanReviewDialog`'s `onApplied` payload in `BuilderModelDetailPage` and display those plain-language step descriptions in `settings-cleanup-notice` rather than duplicating cleanup inference on the client, keeping server rebuild planner the single source of truth.
- **Decision (Catalog ETag invalidation on settings save):** Clear `catalogEtagCache` (`clearCatalogEtagCache()`) and invalidate `["catalog"]`, `meta.model`, `meta.changes`, and `meta.overview` on `PUT /meta/models/:id/settings` success so navigating in the SPA to runtime lists/pickers immediately observes the updated `displayField` and `defaultColumns` with no full page reload.

## M4.4c — T4.4c.5 Accessibility, Gate, and Docs

- **Decision (Server Vitest `testTimeout: 15_000`):** Set `testTimeout: 15_000` in [`apps/server/vitest.config.ts`](file:///home/ahmed/Silver_and_Moon/apps/server/vitest.config.ts) instead of mutating [`auth.users.test.ts`](file:///home/ahmed/Silver_and_Moon/apps/server/test/auth.users.test.ts), because 53 Testcontainers Postgres integration suites running concurrently under `pnpm test` regularly push `A22`'s two synchronous `pnpm admin:create` subprocess invocations slightly past Vitest's default 5s timeout.

## M4.5a — T4.5.1 Shared Postgres Test Infrastructure

- **Decision (Shared Postgres Testcontainer via Vitest `globalSetup` + `erp_test_template` cloning):** Start a single `postgres:17-alpine` container in `apps/server/test/helpers/global-setup.ts`, migrate `erp_test_template` once, and give each suite an isolated database via `createTestDatabase()` (`TEMPLATE erp_test_template`, or `template1` for raw migration tests) with a SQLSTATE `55006` retry loop for concurrent cloning and `DROP DATABASE` teardown. Removed the global `testTimeout: 15_000` from `apps/server/vitest.config.ts` and added a per-test `15_000` timeout solely on `A22` in `auth.users.test.ts` (which spawns `pnpm admin:create` twice).

## M4.5a — T4.5.2 Admin Backend Additions (`U01`–`U05`)

- **Decision (Window function `COUNT(*) OVER()` for bounded <= 3-query admin lists):** `UserService.listAdminUsers` and `CompanyService.listCompanyMembers` compute `total` via `COUNT(*) OVER()::int` in the primary paged query (with a fallback count only when `offset > 0` returns 0 rows, where role/company batch queries are skipped), guaranteeing at most 3 SQL queries per list request regardless of page size or `withTotal`.
- **Decision (`AuthError` `VALIDATION_FAILED` with per-field `details`):** Extended `AuthError` with `"VALIDATION_FAILED"` (`400`) and optional `details?: ErrorDetail[]` (emitted by `app.ts`) so invalid paging/filter query parameters return structured field details matching the platform error contract without disturbing existing `ZodError` handlers.

### T4.5.3 — Pure Admin Frontend Logic & i18n (2026-11-26)

- **Password generator (`apps/web/src/features/settings/password-generator.ts`)**: Uses `crypto.getRandomValues` with uint32 rejection sampling (zero modulo bias, never calls `Math.random`), excludes ambiguous characters (`0`, `O`, `o`, `1`, `l`, `I`), guarantees at least one character from each of the 4 classes (lowercase, uppercase, digits, symbols), Fisher-Yates shuffles, defaults to length 20, and never returns a password equal to the user's email.
- **Users list URL state codec (`apps/web/src/features/settings/users-list-state.ts`)**: Omits default values (`q=""`, `active="all"`, `page=1`, `size=50`) from the query string for clean URLs and falls back to defaults with `hadInvalidParams: true` on malformed params so the UI can show a non-blocking notice.
- **Sidebar label vs `/settings` home heading**: Changed `shell.admin` in `en.json` to `"Settings"` per M4.5a §2.1 while keeping `settings.home.heading` as `"Administration"` so M4.1 `E09` passes without any modification to `m4-1.gate.spec.ts`.

### T4.5.4 — Settings Shell & User Screens (2026-11-26)

- **Admin API client (`apps/web/src/lib/api/admin.ts`)**: All `fetch` calls go through `apiRequest` with Zod schema validation (`AdminUserListResponseSchema`, `AdminUserDetailResponseSchema`, `AdminCompanyListResponseSchema`, `CompanyMemberListResponseSchema`, `AdminUserCompaniesResponseSchema`, `AdminResetPasswordResponseSchema`).
- **One-time password lifecycle (`CreateUserDialog`, `ResetPasswordDialog`)**: Generated passwords are kept solely in React component state, never passed to toasts/URLs/storage/console, and wiped immediately on dialog close.
- **Self-protection flow (`SettingsUserDetailPage`)**: Removing one's own `admin` role or deactivating oneself opens `SelfActionConfirmDialog`; upon server confirmation, `refreshUser()` is called and the browser navigates to `/403` (self-demotion) or `/login` (self-deactivation).

### T4.5.5 — Companies Screens & Members Drawer (2026-11-26)

- **Company code immutability**: `EditCompanyDialog` displays the company `code` as a disabled read-only field and only submits `{ name, isActive }` to `PATCH /admin/companies/:id`, matching backend contract.
- **Company members drawer (`CompanyMembersDrawer`)**: Uses Radix `Dialog` with paged `GET /admin/companies/:id/members?limit=25&offset=...&withTotal=true`, non-color status & default badges, and direct links to `/settings/users/:userId` (read-only membership view per M4.5a).

## CTO Handover & Product Decisions (2026-11-26)

- **Decision (CTO/PM handover & mechanical self-review gate):** Antigravity assumes the CTO and Technical Project Manager role alongside Developer (see `docs/HANDOVER.md` and `docs/PROJECT_MEMORY.md`). To prevent self-review drift, every milestone review is written in `docs/reviews/M<x>.md` from fresh command evidence, every new brief is archived in `docs/briefs/M<x>.md` (starting with `M4.5b`), and a zero-dependency mechanical audit (`pnpm verify:gate` via `scripts/verify-gate.mjs`) runs in CI on every push and PR.
- **Decision (Arabic & RTL committed to v1):** Arabic translations and RTL visual QA are officially in scope for v1 (targeted before public launch in `M4.6`), and all new UI screens from `M4.5b` onward will be designed RTL-ready from the start rather than retrofitted later.
- **Decision (Open-source licence direction):** Plan for **AGPL-3.0** on the open-source Silver & Moon core combined with a **commercial licence** for paid, signed, locked pre-built apps (strongest protection against competitors hosting the core without contributing back). Final licence text will be confirmed with legal counsel before the repository is made public in `M4.6`.

## M4.5b — T4.5b.1 Shared Contracts (2026-11-26)

- **Decision (Zero-SQL `GlobalChangeLogStepSchema` contract):** Global change log entries in `packages/shared/src/admin.ts` expose only `{ kind, class, description }` for each step, omitting `sql`, `planHash`, and physical identifiers at both the DTO and server query layers so Invariant #5 holds unconditionally on `/settings/change-log`.
- **Decision (Single `AUTH_EVENT_TYPES` source in `@erp/shared`):** Export `AUTH_EVENT_TYPES` and `AuthEventType` from `packages/shared/src/admin.ts` (including `"permissions_updated"`) so server `AuthEventLogger`, query validation, and web UI filter dropdowns/badges share one canonical enum.

## M4.5b — T4.5b.2 Server Backend Endpoints (2026-11-26)

- **Decision (Explicit allow-list sanitizer on `GET /admin/auth-events`):** `AuthEventLogger.listAuthEvents` filters `detail` through `SAFE_AUTH_EVENT_DETAIL_KEYS` (`actorId`, `role`, `modelCount`, `companyId`, `companyCode`, `targetUserId`, `reason`, `count`) and allows only primitive values, guaranteeing no secret key can ever be serialized to the admin UI even if future callers log extra context.
- **Decision (16-hex catalog ID validation on `GET /admin/change-log`):** `parseAdminChangeLogQuery` validates `appId` and `modelId` against `/^[0-9a-f]{16}$/i` (matching `_sys_apps.id` and `_sys_models.id` catalog IDs rather than UUIDs).

## M4.5b — T4.5b.3 Pure Frontend Logic & API Client (2026-11-26)

- **Decision (`PermissionsListSchema` `updatedAt` optional):** `GET /meta/permissions` does not return `updatedAt`; marked `updatedAt` optional in `PermissionsListSchema` in `apps/web/src/lib/api/admin.ts` so `fetchMetaPermissions` parses cleanly.
- **Decision (Pure client-side `computeEffectiveAccess`):** Effective access on `/settings/users/:id` is computed deterministically from `user.roles`, `GET /meta/overview`, and `GET /meta/permissions` via `computeEffectiveAccess()` rather than adding a redundant server endpoint.

## M4.5c — T4.5c.1 Arabic Localization & RTL Decisions (2026-11-26)

- **Decision (`erp:lang` client storage):** Store language preference (`"en" | "ar"`, default `"en"`) in browser `localStorage` under `erp:lang`, enabling instant switching on `/login` and all authenticated shells with zero DB migrations.
- **Decision (`ar-EG-u-nu-latn` date & relative time formatting):** Arabic mode formats calendar dates, datetimes, and admin relative timestamps using `ar-EG-u-nu-latn` (Arabic words and months with Western `0-9` digits), matching MENA ERP & accounting conventions.
- **Decision (LTR-isolated `"Silver & Moon"` brand & offline font stack):** Keep `"Silver & Moon"` in English (`dir="ltr"`) across both languages and use a system-first Arabic font stack (`"IBM Plex Sans Arabic"`, `"Cairo"`, `"Noto Sans Arabic"`) in `index.css` with zero external CDN requests.

## M4.6 — Self-Hosting Package (2026-11-26)

- **Decision (`"production"` export condition on `@erp/shared`):** Add `"production": "./dist/*.js"` export conditions alongside `"default": "./src/*.ts"` in `packages/shared/package.json` so dev/CI continue working without prebuilding while `node --conditions=production` runs compiled JS in the production container with zero `tsx` dependency.
- **Decision (Compiled `admin-create` CLI inside `apps/server/src/cli/`):** Move `admin-create` implementation into `apps/server/src/cli/admin-create.ts` (preserving `apps/server/scripts/admin-create.ts` as a thin dev wrapper) so operators bootstrap the first admin via `node --conditions=production apps/server/dist/cli/admin-create.js` with zero unauthenticated web setup route.
- **Decision (3-container Caddy + Node + Postgres 17 production stack):** Serve static SPA + automatic HTTPS + reverse proxy from Caddy 2 (`deploy/Caddyfile`, `docker-compose.prod.yml`) in front of non-root `silver-moon-server` (`HOST=0.0.0.0`, `TRUST_PROXY=true`, `ENABLE_DEV_AUTH=false`) and internal-only `silver-moon-postgres`, keeping internal code/cookie identifiers (`@erp/*`, `erp_session`, `erp:*`) unchanged while naming production containers `silver-moon-*`.
- **Decision (GNU AGPL-3.0 core `LICENSE`):** Add official AGPL-3.0 `LICENSE` and open-source community docs (`CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `docs/DEPLOY.md`) in `M4.6` while keeping the repository private until legal and trademark checks complete.

## M5a — Sandboxed Scripting Runtime, Exact Decimal & Script Storage (2026-11-26)

- **Decision (`quickjs-emscripten` + `esbuild` dependencies):** Add `quickjs-emscripten@^0.32.0` (WebAssembly QuickJS sandbox with hard memory/stack/CPU interrupt limits) and `esbuild@^0.25.0` (sub-millisecond TypeScript-to-JS transpilation at script save time, already allowed by `pnpm-workspace.yaml`) to `apps/server`.
- **Decision (Zero-dependency `BigInt` `Decimal`):** Implement `Decimal` in `packages/shared/src/decimal.ts` and inject a matching self-contained ES2020 `Decimal` (`sandbox-decimal.ts`) into QuickJS using native `BigInt`, avoiding extra dependencies and guaranteeing zero IEEE-754 float rounding for money.
- **Decision (Worker Thread + `SharedArrayBuffer` / `Atomics.wait` host bridge):** Run QuickJS inside Node `worker_threads` with a `1 MiB` `SharedArrayBuffer` + `Atomics.wait` bridge (`T10` spike verified at `147ms` end-to-end), keeping untrusted code off Fastify's event loop while enabling synchronous `db.*` calls inside QuickJS in `M5b`.
- **Decision (Phase 5 scope & safety rules):** Split Phase 5 into `M5a` (sandbox + Decimal + storage/API), `M5b` (Data SDK + hooks), and `M5c` (declarative rules); execute scripts strictly under the invoking user's permissions and active company; roll back the entire transaction if either `before_*` or `after_*` hooks fail; defer the visual Monaco script editor UI to `M7`.

## M5b — Data Engine SDK & Transactional Lifecycle Hooks (2026-11-26)

- **Decision (Frozen in-sandbox `db` SDK + `__HOST_ERR__:` structured error bridge):** Expose a frozen synchronous `db` object (`get`, `getMany`, `query`, `create`, `update`, `delete`) inside QuickJS backed by `__hostCall` (`SharedArrayBuffer` + `Atomics.wait`). `runner.ts` serializes structured `ScriptError` / `DataError` payloads as `__HOST_ERR__:<json>` (`{ code, message, statusCode, details }`) so both caught JS errors inside QuickJS and uncaught host errors preserve `errorCode`, `errorMessage`, `statusCode`, and `fieldErrors`.
- **Decision (Host-call time excluded from QuickJS CPU budget):** `worker.ts` adjusts `deadline` by the wall-clock duration of `Atomics.wait` and `runner.ts` pauses `hardTimer` while a `host_call` is in flight, ensuring synchronous Postgres queries and nested hook chains (up to `maxDepth = 10`) never consume the 500ms QuickJS CPU timeout while infinite loops inside QuickJS still abort at 500ms. Also fixed `resolveWorkerSpec()` in `runner.ts` to prefer `./worker.ts` when executing from `.ts` source under `tsx`/`vitest`.
- **Decision (`ScriptDispatcher` fast path, `C38` compliance & out-of-band log persistence):** When no enabled hooks exist for `(runtime.modelId, before/after)` on a top-level Data API request, `ScriptDispatcher` delegates directly to `RecordService` with zero transaction/worker overhead. When hooks exist, all reads/writes run inside a single Postgres transaction via `QueryService`/`RecordService`/`PermissionService` (satisfying `C38`), system fields (`id`, `companyId`, `createdAt`, `updatedAt`, `createdBy`, `updatedBy` and snake_case equivalents) are blocked from `before_*` overrides, and `_sys_script_logs` are flushed on the outer `DbClient` in `finally` so failed/aborted hook logs survive transaction rollback.
- **Decision (M5b execution budgets & error codes):** Added `SCRIPT_RECURSION_LIMIT` (`maxDepth = 10`), `SCRIPT_DB_LIMIT` (`maxDbCalls = 50`), and `SCRIPT_HOOK_BUDGET_EXCEEDED` (`maxHooks = 20`) to `ERROR_CODES`, `ScriptErrorCode`, `en.json`, and `ar.json`.

## M5c — Declarative Rules Engine (2026-11-26)

- **Decision (Zero-dependency pure expression engine with `Decimal`):** `packages/shared/src/expression.ts` implements a recursive-descent parser and AST evaluator with zero `eval`, zero `Function`, and zero external dependencies, enforcing max length `2000` and max AST depth `20`, and backing all numeric arithmetic/comparisons with `Decimal` (`packages/shared/src/decimal.ts`) so client and server share identical precision.
- **Decision (Topological rule ordering & save-time cycle rejection):** `RuleService` (`apps/server/src/rules/service.ts`) validates all field references against active model fields (blocking system fields) and runs `topologicalSortRules` across enabled `computed`/`on_change` rules at save time (`400 RULE_CYCLE_DETECTED`), with deterministic alphabetical `name` tie-breaking.
- **Decision (Rules execute before `before_*` scripts inside `ScriptDispatcher`):** `ScriptDispatcher` checks both enabled `_sys_scripts` and enabled `_sys_rules` before taking the `RecordService` fast path, and runs `evaluateModelRules` (`default` on create -> `computed`/`on_change` in topological order -> `validation`) before `before_*` scripts so scripts see computed/default values and failing validation rules skip spawning QuickJS workers.
- **Decision (`json_agg` subquery for `uiRules` in `GET /catalog`):** `CatalogService.getCatalog` aggregates enabled `ui_condition` rules per model inside the existing `_sys_models` query via `json_agg`, exposing `{ name, targetField, effect, expression }` with zero internal IDs while keeping catalog SQL query count `<= 4` (`K10`).
- **Decision (Live client-side `evaluateFormUiRules` in `RecordFormEditor`):** `apps/web/src/features/records/ui-rules.ts` evaluates `model.uiRules` against `watch()` form values (coercing `"true"`/`"false"` and `""` -> `null`, and catching partial-typing errors gracefully) to hide `hiddenFields` and disable `readonlyFields`.

## M6a — UI Effect Protocol & Custom Action Buttons (2026-11-27)

- **Decision (Discriminated `UiEffectSchema` & `isSafeRelativeAppPath`):** `packages/shared/src/actions.ts` defines the 5 UI effects (`toast`, `navigate`, `refresh`, `highlightField`, `confirm`) and enforces `isSafeRelativeAppPath` (must start with `/`, not `//`, no `\`, no control chars, no scheme `:` before first `/`) at both the QuickJS `ui.navigate` boundary (`apps/server/src/scripting/worker.ts`) and the web `effect-runner` (`apps/web/src/features/actions/effect-runner.ts`).
- **Decision (Zero runtime `@erp/shared` import in `worker.ts`):** `apps/server/src/scripting/worker.ts` keeps only `import type` from `@erp/shared` (inlining `isSafeRelativeAppPath`), because `node --conditions=production` spawns worker threads without inheriting `--conditions=production`, so runtime imports from `@erp/shared` would resolve to `.ts` source.
- **Decision (`ui` as 6th parameter to `__sm_script_entry`, preserving `__hostCall` as 7th):** `compiler.ts` and `worker.ts` pass frozen `ui` (capped at `20` effects per run) as the 6th parameter and keep `__hostCall` in scope as the 7th parameter so all M5a/M5b scripts and `T10` remain 100% compatible.
- **Decision (`ActionExecutor` transactional boundary & `C38` compliance):** `apps/server/src/actions/executor.ts` runs `trigger = "action"` scripts inside `db.transaction()` with `QueryService`/`PermissionService`/`createSdkHostHandlers` (never raw SQL on dynamic model tables), enforces placement (`form`/`list`/`both`), `requiredPermission`, `allowedRoles`, and company isolation (`404 RECORD_NOT_FOUND`), rolls back on non-ok script status, and flushes `_sys_script_logs` on the outer `DbClient` in `finally`.
- **Decision (`json_agg` `actions` in `GET /catalog`):** `CatalogService.getCatalog` aggregates enabled `_sys_actions` inside the existing `_sys_models` query (`K10 <= 4` SQL queries), filters by `requiredPermission` and `allowedRoles` in memory, and strips internal IDs before returning `CatalogAction[]`.

## M6b — Transient Wizard Modals & Server `field_change` Events (2026-11-27)

- **Decision (Reuse `validateFieldDefinition` & `@erp/shared` validators for wizards):** `WizardService` validates each `WizardField` config using `validateFieldDefinition` (with `unique: false`) and `WizardExecutor.submitWizard` validates `input.values` against `@erp/shared` field validators (`400 VALIDATION_FAILED`) before spawning a QuickJS worker, guaranteeing identical validation semantics to model records without duplicating field-type logic.
- **Decision (`readOnly` SDK host handlers for `field_change`):** `createSdkHostHandlers` accepts `readOnly?: boolean` and throws `ScriptError("SCRIPT_READ_ONLY", ..., 400)` immediately on `db.create`, `db.update`, and `db.delete` while allowing `db.get`/`db.getMany`/`db.query` under the invoking user's permissions and company scope.
- **Decision (`json_agg` `wizards` & `fieldChangeFields` in `GET /catalog`):** `CatalogService.getCatalog` aggregates enabled `_sys_wizards` inside Query 1 (`_sys_apps`) and `field_change` `watch_fields` inside Query 2 (`_sys_models`), preserving the `<= 4` SQL query budget (`K10`) with zero internal IDs exposed.
- **Decision (Synthetic `CatalogModel` in `WizardModal` & `requestSeqRef` in `RecordFormEditor`):** `WizardModal` converts `CatalogWizard` to a synthetic `CatalogModel` (`wizardToSyntheticModel`) to reuse `FIELD_WIDGETS` and `buildFormSchema` (all 8 field types + RTL out-of-the-box). `RecordFormEditor` triggers debounced (`300ms`) `field_change` calls from `Controller`'s `onChange` handler (avoiding `watch()` feedback loops) and discards stale out-of-order responses using a monotonically increasing `requestSeqRef`.

## M7a — Script Editor (2026-11-27)

- **Decision (`monaco-editor` + `@monaco-editor/react` locally bundled & lazy-loaded):** Add `monaco-editor` and `@monaco-editor/react` to `apps/web`, lazy-loaded via `React.lazy` + `Suspense` and configured with `loader.config({ monaco })` + Vite `?worker` imports (`editor.worker?worker` and `ts.worker?worker`), ensuring zero external CDN requests in self-hosted/offline deployments and zero bundle impact on non-builder routes.
- **Decision (Live catalog `.d.ts` generator & in-memory unsaved dry-run):** `GET /meta/scripts/types` emits ambient TypeScript SDK definitions (`Decimal`, `log`, `abort`, `ui`, `db`, `ctx`) using logical API names only (never physical `a_`/`m_`/`f_` names — Invariant #5), and `POST /meta/scripts/:id/test` accepts optional unsaved `sourceTs` compiled and executed in-memory without mutating `_sys_scripts` or `_sys_script_versions`.

## M7b — Builder UI for Declarative Rules, Custom Actions & Transient Wizards (2026-11-27)

- **Decision (List response schemas matched to existing `/meta` endpoints):** `RuleListResponseSchema` (`{ data, paging }`), `ActionListResponseSchema` (`{ data, total? }`), and `WizardListResponseSchema` (`{ data, page }`) in `packages/shared` match the existing pagination shapes returned by `RuleService.listRules`, `ActionService.listActions`, and `WizardService.listWizards`, keeping all M5c/M6a/M6b server contracts backwards-compatible.
- **Decision (Live `@erp/shared` `parseExpression` validation in `ExpressionInput`):** `ExpressionInput` runs `parseExpression` client-side on every keystroke inside a `dir="ltr"` monospace input with clickable field chips and a collapsible syntax cheatsheet, ensuring 100% parser parity with the server without any new dependency.
- **Decision (Reuse `FieldEditorDialog` & non-submitting `WizardPreviewModal`):** `/builder/wizards/:wizardId` bridges `WizardField[]` to `FieldEditorDialog` via pure helpers (`draftFieldToWizardField`, `wizardFieldToDraftField`, `reorderWizardFields`), and `WizardPreviewModal` reuses `FIELD_WIDGETS` + `buildFormSchema` with a disabled relation placeholder for `many_to_one` fields so previews work inside `/builder` without `/c/:companyCode` or executing scripts.

## M7.5a — Persistent Field Defaults, Blank-Required-Text Guard & Race-Safe Sequences (2026-11-27)

- **Decision (Atomic Postgres upsert for race-safe sequences):** `SequenceService.nextValue` executes an atomic single-statement `INSERT INTO _sys_sequence_counters ... ON CONFLICT (sequence_id, company_key, period_key) DO UPDATE SET current_value = _sys_sequence_counters.current_value + $step, updated_at = now() RETURNING current_value` inside the active transaction, guaranteeing zero duplicate numbers under concurrent `POST`s and automatic rollback when the enclosing transaction aborts (`D43`, `D45`).
- **Decision (Metadata-only classification for `defaultValue` and `sequenceId`):** Changes to `config.defaultValue` or `config.sequenceId` emit `change_field_defaults` (`phase: 6`, `class: "metadata_only"`, `sql: []`) in the M2 differ/planner, while `defaultValue` and `sequenceId` are mutually exclusive on `text` fields and `many_to_one` rejects `defaultValue` (`D39`, `D40`).
- **Decision (Catalog exposure without internal ID leakage):** `GET /catalog` exposes `defaultValue` and `autoSequence: true` on `CatalogField` while `sanitizeFieldConfig` strips `sequenceId` so non-admin clients never see internal sequence IDs (`D46`).
- **Decision (`seq.next(name)` over existing SAB bridge):** `seq.next(name)` reuses the `SharedArrayBuffer` + `Atomics.wait` host-call bridge (`"seq.next"` in `createSdkHostHandlers`), executes inside the active script transaction, and is blocked in `dryRun: true` and `readOnly` `field_change` hooks (`D45`).

## M7.5b — Record History (Audit Trail) & Soft Delete (Archive & Restore) (2026-12-01)

- **Decision (Sidecar `_sys_record_archives` & `_sys_record_history` tables, zero user-table DDL):** Store soft-delete state in `_sys_record_archives` (`PRIMARY KEY (model_id, record_id)`) and audit entries in `_sys_record_history` (`created_at DEFAULT clock_timestamp()`) rather than adding `archived_at` columns to dynamic user tables. Toggling `softDelete` in Model Settings is strictly metadata-only (no M2 rebuild required), preserves `softDelete` across M2 rebuilds (`computeCleanedSettings`), and `clock_timestamp()` guarantees deterministic chronological ordering even when multiple `db.create`/`db.update`/`db.delete` calls execute inside a single transaction (`D50`, `D55`).
- **Decision (Logical `apiName` field diffs & preserved hard-delete audit trail):** `computeFieldDiff` records only logical `apiName` keys (`{ old, new }`, never physical `f_*` column names) for `"create"` (non-null initial fields) and `"update"` (changed fields only). `listRecordHistory` verifies either live record existence via `applyCompanyScope` or matching `company_id` rows in `_sys_record_history` so cross-company queries return `404 RECORD_NOT_FOUND` while hard-deleted records retain their full audit trail (`D47`–`D49`).
- **Decision (`softDelete` archive/restore semantics & `If-Match` concurrency):** When `runtime.softDelete` is `true`, `DELETE /data/:app/:model/:id` and `db.delete` archive into `_sys_record_archives` (respecting `If-Match` and returning `409 RECORD_ARCHIVED` if already archived), `PATCH` rejects archived records with `409 RECORD_ARCHIVED`, `POST /restore` requires `update` or `delete` permission, and `GET /data/:app/:model` defaults to `?archived=active` (`NOT EXISTS`) while supporting `all` and `only` (`D51`–`D54`, `D56`).
- **Decision (Status Workflows `_sys_workflows` & `C38` data-layer boundary):** Workflow definitions live in `_sys_workflows` (`014_workflows.ts`, one per model, referencing an active `select` field) and are loaded into `ModelRuntime` via `ModelRuntimeCache` (shared between `registerWorkflowRoutes` and `registerDataRoutes` so `PUT`/`DELETE` immediately invalidates cache). All dynamic table SQL (`lockRecordForWorkflow`, `applyWorkflowStateUpdate`) stays inside `RecordService` (`apps/server/src/data/service.ts`) so `C38` architecture isolation holds.
- **Decision (Workflow transition script ordering & atomicity):** In `WorkflowExecutor.executeTransition`, attached `action` scripts run inside the same DB transaction _before_ setting the target state field to `toState` and logging `"update"` history, so scripts can update non-state fields (e.g. `approval_note`) even when `toState` is in `lockedStates`, while `abort()` or any error rolls back both script side effects and the state transition atomically (`D63`–`D64`).
- **Decision (Role-filtered workflow exposure on `GET /catalog`):** `CatalogService` loads active workflows via a correlated subquery inside the active-models query (preserving the `<= 4` query budget for `K10`), strips `scriptId`, `allowedRoles`, and internal IDs, and filters `transitions` by `perms.update` and `user.roles` (`D58`).

## M7.5d — Transactional Outbox, Background Jobs & Scheduled Scripts (2026-12-01)

- **Decision (Zero-dependency native Postgres transactional outbox `_sys_jobs` & `_sys_scheduled_jobs`):** Implement background jobs and cron scheduling directly on PostgreSQL (`015_jobs_and_schedules.ts`) using `SELECT ... FOR UPDATE SKIP LOCKED`, lease timeouts (`JOB_LEASE_TIMEOUT_MS = 60000`), exponential backoff (`min(300s, 5s * 2^(attempts-1))`), and a partial unique index `uq_sys_jobs_active_dedupe` on `(app_id, dedupe_key) WHERE dedupe_key IS NOT NULL AND status IN ('pending', 'running')` rather than adding Redis/BullMQ, preserving the zero-extra-infra self-hosting promise (`T51`–`T56`).
- **Decision (Zero-dependency 5-field UTC cron parser in `@erp/shared`):** Implement `validateCronExpression` and `getNextCronRun` in `packages/shared/src/jobs.ts` using pure UTC date math (timezone-safe under `TZ=Pacific/Auckland`, supporting `*`, `*/n`, `a-b`, `a-b/n`, `a,b`, standard OR semantics when both `dayOfMonth` and `dayOfWeek` are restricted, and a 4-year search cap for impossible dates like Feb 30) so both server and Builder UI share identical cron validation and next-run previews (`T50`, `V73`).
- **Decision (`jobs.enqueue` over SAB host bridge & `ON CONFLICT DO NOTHING` idempotency):** Expose `jobs.enqueue(scriptName, payload?, options?)` as the 8th parameter of `__sm_script_entry` over the `SharedArrayBuffer` + `Atomics.wait` bridge, executing `JobService.enqueueJob` inside the caller's transaction (`trx`) so `abort()` rolls back both the record and the enqueued job (`T51`), using `ON CONFLICT ... DO NOTHING` + `SELECT` on active `dedupe_key` collisions so idempotency never aborts the outer Postgres transaction (`T52`), and blocking `jobs.enqueue` with `SCRIPT_READ_ONLY` in both `dryRun: true` and read-only `field_change` hooks (`T53`).
- **Decision (`JOB_WORKER_ENABLED` defaults to `false` in `NODE_ENV === "test"`):** `JobWorker` is wired to Fastify `onReady`/`onClose` in `app.ts` when `jobWorkerEnabled` is true (live server & Playwright E2E), and disabled by default in `NODE_ENV === "test"` so Vitest suites never hang on background poll timers (`T54`–`T57`).

## M7.5e — Notifications (In-App Inbox & Transactional Outbox SMTP Email) (2026-12-01)

- **Decision (`nodemailer` + `@types/nodemailer` dependency in `apps/server`):** Add `nodemailer` (zero-native-addon, standard Node.js SMTP client) behind a `Mailer` interface (`SmtpMailer` when `SMTP_HOST` is configured, `CaptureMailer` when `SMTP_HOST` is unset or in tests) so deployments can send real SMTP emails while local dev and CI tests work out-of-the-box with zero external SMTP server (`T64`, `T66`).

## M7.5f — Record Attachments (Storage Abstraction, Security Limits & UI) (2026-12-01)

- **Decision (`@fastify/multipart` & `@aws-sdk/client-s3` dependencies in `apps/server`):** Add `@fastify/multipart` for Fastify-native streaming multipart uploads (configured with `limits: { fileSize: ATTACHMENT_MAX_BYTES + 1, files: 1 }` and `FST_REQ_FILE_TOO_LARGE` mapped to `413 ATTACHMENT_TOO_LARGE`) and `@aws-sdk/client-s3` behind the `AttachmentStorage` interface (`LocalDiskStorage` default, `S3Storage` for S3/MinIO-compatible object stores).
- **Decision (Sidecar `_sys_attachments` table, `RecordService` company-scope choke point & safe DTO):** Metadata lives in `_sys_attachments` (`017_attachments.ts`), while all record lookups go through `RecordService.getRecord` (`applyCompanyScope`) so cross-company access returns `404` (`D70`). `AttachmentDto` omits `storageKey` and `storageDriver` (`D74`), `LocalDiskStorage` enforces strict segment regexes + `path.resolve` prefix checks (`D69`), and `MalwareScanner` (`NoopMalwareScanner` default) runs before any storage write (`D72`).
- **Decision (Authenticated `fetch` + `Blob` download in `apps/web/src/lib/api/attachments.ts`):** `downloadAttachment` uses `fetch` with `credentials: "include"` and `X-Company-Id` -> `Blob` -> temporary object URL rather than a raw `<a href>` link so multi-company headers are always sent without leaking tokens in URLs.

## M7.5g — Print Templates & PDF Generation (Arabic & RTL Ready) (2026-12-01)

- **Decision (`playwright-core` dependency in `apps/server`):** Add `playwright-core@^1.65.1` in `apps/server` behind the `PdfRenderer` interface (`ChromiumPdfRenderer`), reusing the Playwright Chromium binary for offline HTML-to-PDF rendering with an isolated browser context per render, `page.route("**/*", ...)` aborting any non-`data:`/`about:blank` request (zero SSRF), and a 15s timeout (`D78`, `M56`). Server integration tests inject a `MockPdfRenderer` into `buildApp` so `pnpm test` runs without requiring `playwright install chromium` first.
- **Decision (Zero-dependency Mustache-like renderer & defense-in-depth CSP in `@erp/shared`):** Implement `renderPrintTemplate`, `stripDangerousHtml`, and `buildPrintDocumentHtml` in `packages/shared/src/print-templates.ts` with auto HTML-escaping, `{{#if}}`/`{{else}}`/`{{#each}}`, max nesting depth 10, max output 512 KiB, `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:;">`, and Arabic-ready font stack (`"IBM Plex Sans Arabic", "Cairo", "Noto Sans Arabic", "DejaVu Sans", system-ui, sans-serif`) (`D76`–`D77`, `V85`).
- **Decision (Sidecar `_sys_print_templates` table, `RecordService` company-scope choke point & `<iframe sandbox="" srcDoc>`):** Store templates in `_sys_print_templates` (`018_print_templates.ts`), load runtime records through `RecordService.getRecord` (`applyCompanyScope`, cross-company -> `404`), expose enabled `{ name, label }` pairs on `GET /catalog` within `K10`, and render all client HTML previews inside `<iframe sandbox="" srcDoc={...} />` (`D79`, `D81`, `V87`–`V88`).

## M7.5h — CSV Import & Export (Streaming, Dry-Run, Row-Level Errors & Excel-Safe Arabic UTF-8) (2026-12-02)

- **Decision (Zero-dependency RFC 4180 CSV parser & formula-safe formatter in `@erp/shared`):** Implement `parseCsv`, `escapeCsvCell`, `formatCsvRow`, `CSV_UTF8_BOM`, `MAX_CSV_IMPORT_ROWS = 5000`, and `MAX_CSV_IMPORT_BYTES = 5 MiB` in `packages/shared/src/csv.ts` so server and web share identical RFC 4180 parsing, UTF-8 BOM handling, and Excel formula-injection protection (prefixing `=`, `+`, `-`, `@`, `\t`, `\r` with `'` while preserving valid negative numeric/decimal strings like `"-12.50"`) (`D83`, `V89`).
- **Decision (Streaming export via `QueryService.listRecords` & transactional `SAVEPOINT` import via `ScriptDispatcher.createRecordWithHooks`):** `CsvService.exportCsvStream` streams 200-row batches (capped at 50,000 rows) through `QueryService.listRecords` so `applyCompanyScope`, filters, sort, fields, and archived visibility are enforced with zero raw SQL (`C38`). `CsvService.importCsv` wraps all rows in a single `db.transaction()` with per-row `SAVEPOINT sp_csv_row_<n>` calling `ScriptDispatcher.createRecordWithHooks({ trx, ... })` so every row receives full validation, defaults, sequences, rules, workflow `initialState`, hooks, and history, while `dryRun=true` or any row error rolls back the entire transaction (`D84`–`D90`).
- **Decision (Fastify `text/csv` parser & `400 IMPORT_VALIDATION_FAILED` envelope):** Register a `text/csv` content-type parser in `app.ts` and configure `POST /data/:app/:model/import` (before `/:id` routes) with `bodyLimit: MAX_CSV_IMPORT_BYTES + 65536` accepting `multipart/form-data`, `text/csv`, or JSON `{ csv }`. On `dryRun=false` with row errors, return `400` with `{ error: { code: "IMPORT_VALIDATION_FAILED", message }, ...CsvImportResult }` so both error-envelope callers and the Import Dialog receive structured row-level errors (`D87`).

## M7.5i — Kanban & Calendar Views (2026-12-02)

- **Decision (Zero new dependencies, zero DB migrations, URL-synced view switcher):** Implement Kanban and Calendar views purely in `apps/web` over existing `/catalog`, `/data/:app/:model`, and `/data/:app/:model/:id/transitions/:transitionName` endpoints, extending `ListUrlState` (`list-state.ts`) with optional `view`, `groupBy`, `dateField`, and `month` validated against the live catalog while omitting default `view="table"` params from URLs so all existing `L01`–`L15` behavior remains unchanged (`V95`, `M63`).
- **Decision (Workflow-aware + keyboard-accessible Kanban card moves):** `resolveKanbanCardMove` (`views-helpers.ts`) enforces archived/permission/locked-state guards and routes workflow-field moves through `executeWorkflowTransition` (supporting `confirm` dialogs and `executeUiEffects`) while non-workflow `select` moves use `updateRecord` with `If-Match: record.updatedAt` (explicitly fetching `updatedAt` in Kanban queries). Every movable card exposes both HTML5 drag-and-drop and an accessible **"Move to…"** `DropdownMenu` (`V93`, `V96`, `M64`).
- **Decision (Pure UTC calendar math & localized `Intl.DateTimeFormat`):** `buildCalendarMonthGrid`, `shiftCalendarMonth`, `buildCalendarRangeFilter`, and `bucketRecordsByCalendarDay` (`views-helpers.ts`) use pure `Date.UTC` arithmetic (verified under `TZ=Pacific/Auckland`), and `CalendarMonthView` formats headings/weekdays via `Intl.DateTimeFormat` with `ar-EG-u-nu-latn` / `en-US` and `timeZone: "UTC"` inside a `role="grid" -> role="row" -> role="gridcell"` layout (`V94`, `M65`–`M66`).

## M7.5j — Arabic-Aware Full-Text & Fuzzy Search + Global Search (`Cmd/Ctrl+K`) (2026-12-02)

- **Decision (Zero new npm dependencies, Migration `019_search_extensions.ts` with `pg_trgm` + `unaccent` + `public.sm_normalize_search`):** Enable PostgreSQL `pg_trgm` and `unaccent` extensions and define `public.sm_normalize_search(input text) RETURNS text` (`IMMUTABLE STRICT`) folding Latin accents, lowercasing, stripping Arabic Tashkeel (`\u064B-\u065F`, `\u0670`) and Tatweel (`\u0640`), mapping Alef/Taa Marbuta/Alef Maqsura/Waw Hamza/Ya Hamza (`أإآٱةىؤئ` -> `ااااهيوي`), and collapsing whitespace. Mirror the exact pipeline in `@erp/shared` `normalizeSearchText` (`D98`).
- **Decision (Model-level `?q=` via `buildTextSearchClause` in `QueryService.listRecords`):** `GET /data/:app/:model?q=...` (max `200` chars) searches all active `text` columns using normalized `LIKE` (`2.0` relevance score) OR (when normalized length `>= 3` and query contains no digits) `pg_trgm` `public.word_similarity >= 0.35`, sorting exact/substring matches ahead of fuzzy matches when no explicit `sort` is specified and preventing numeric codes like `SKU-001` from fuzzy-matching `SKU-002` (`D91`–`D94`, `L01`, `M59`).
- **Decision (`GET /data/search` via `GlobalSearchService` & `QueryService.listRecords`):** Register `GET /data/search` before `/:app/:model` routes; resolve optional `X-Company-Id` via `resolveActiveCompany` (`403` on unauthorized company), filter models via `PermissionService` (`read`), skip `company`-scoped models when no company is active, and query each readable model with `>= 1` active `text` field through `QueryService.listRecords` (`limit: 5, archived: "active"`) so `applyCompanyScope` remains the sole company-isolation choke point (`D95`–`D97`, `C38`).
- **Decision (`Cmd/Ctrl+K` `GlobalSearchDialog` & `?q=` in `useRecordList` / `RelationPicker`):** Route list quick-search (`useRecordList`) and `RelationPicker` (`field-widgets.tsx`, `filter-editors.tsx`) through `?q=` instead of client-side `ilike` filter ASTs, and add `<GlobalSearchDialog />` (`Cmd/Ctrl+K` shortcut, 200ms debounce, grouped hits, keyboard navigation) to `AppShell` (`V97`–`V100`, `M67`–`M70`).

## M7.5k — User-Defined Indexes, Aggregates / Group By & Dashboards / Charts (2026-12-02)

- **Decision (Zero new npm dependencies, Migration `020_indexes_and_dashboards.ts`):** Add `_sys_indexes` and `_sys_dashboards` in `020_indexes_and_dashboards.ts` and implement all analytics contracts (`packages/shared/src/analytics.ts`), aggregate SQL generation (`AggregateService`), user-defined indexes (`ModelIndexService`), and accessible pure-SVG Bar & Donut charts (`DashboardWidgetCard`) with zero external charting or analytics libraries.
- **Decision (User-Defined Indexes `ixu_<16hex>` with `company_id` prefix & archive cleanup):** `ModelIndexService` (`listIndexes`, `createIndex`, `deleteIndex`) runs under `pg_advisory_xact_lock(7357001)`, validates 1–6 distinct active fields, prefixes `"company_id"` for `company`-scoped models, logs plain-language descriptions to `_sys_change_log`, and never exposes `ixu_` physical names in UI. `verifyModel` flags missing `_sys_indexes` entries as `missing_user_index`, and `applyModelChange` drops any `_sys_indexes` referencing an archived field inside the same transaction (`D99`–`D100`, `M71`).
- **Decision (`POST /data/:app/:model/aggregate` via `AggregateService` & `applyCompanyScope`):** Validate `groupBy` (max 3, UTC `dateBucket` `day|month|year` on `date`/`datetime` only), `metrics` (1–10 unique aliases: `count`, `sum`/`avg` on `number`/`decimal`, `min`/`max` on `number`/`decimal`/`date`/`datetime`/`text`), optional `filter` AST via `compileFilterAst`, `archived` via `_sys_record_archives`, and wrap the `WHERE` clause through `applyCompanyScope` (`C38`). Sort on the raw aggregate/column expression rather than `::text`-cast aliases so numeric/decimal/date sorting is exact (`D101`–`D103`, `D106`).
- **Decision (Builder + Runtime Dashboards with accessible SVG charts & "View data table" toggle):** Admin CRUD under `/meta/dashboards*` uses `baseRevision` optimistic concurrency (`409 PLAN_STALE`), and runtime `GET /data/dashboards` filters by `enabled` and `allowedRoles`. `DashboardWidgetCard` renders KPI cards, accessible SVG Bar & Donut charts (`role="img"`, `aria-label`, `<title>`), Summary Tables, and a **"View data table"** toggle button (`D104`–`D105`, `V101`–`V104`, `M72`–`M74`).

## M7.5l — Webhooks, API Keys & Generated OpenAPI Documentation (2026-12-02)

- **Decision (Zero new npm dependencies, Migration `021_integrations.ts`):** Add `_sys_api_keys` and `_sys_webhooks` in `021_integrations.ts` and implement API key generation/SHA-256 hashing (`node:crypto`), HMAC-SHA256 webhook signing, SSRF IP/DNS validation (`node:net`, `node:dns`), and OpenAPI `3.1.0` JSON generation with zero external dependencies.
- **Decision (User-bound scoped `smk_` API keys with `createAuthPreHandler` scope enforcement):** `ApiKeyService` generates `smk_` keys, stores only `sha256(plainKey)` + `key_prefix`, returns `plainKey` once at creation, and logs `api_key_created` / `api_key_revoked` to `_sys_auth_events` with zero secret leakage. `SessionAuthProvider` authenticates `Bearer smk_...` tokens inheriting the bound user's roles and company memberships while `createAuthPreHandler` enforces `read` (`GET`/`HEAD`/`POST /data/:app/:model/aggregate`) vs `write` scopes (`403 API_KEY_SCOPE_FORBIDDEN`) (`U13`–`U15`, `U20`).
- **Decision (Transactional outbox HMAC-SHA256 webhooks with SSRF protection & injectable `WebhookHttpClient`):** `assertSafeWebhookUrl` blocks non-HTTP(S), localhost/local domains, and private/loopback/metadata/CGNAT IPv4, IPv6, and IPv4-mapped IPv6 ranges at save time and via DNS lookup (`resolveDns: true`) at delivery time (`400 WEBHOOK_URL_BLOCKED`). `RecordService` and `WorkflowExecutor` call `enqueueMatchingWebhooks(trx, ...)` inside the same DB transaction so rolled-back mutations never enqueue deliveries. `JobWorker` processes `kind: "webhook"` via `deliverWebhookJob` with `X-SilverMoon-Signature: t=...,v1=...`, exponential backoff, and dead-lettering (`U16`–`U18`).
- **Decision (Dynamic OpenAPI `3.1.0` at `/meta/openapi.json` & `/data/openapi.json` and `/settings/integrations` UI):** `generateOpenApiSpec` produces OpenAPI `3.1.0` JSON for active apps/models with zero physical `a_`/`m_`/`f_` names; `/data/openapi.json` is registered before `/:app/:model` routes and filters models to those where the caller has `read` permission (`U19`). `/settings/integrations` provides admin tabs for API Keys, Webhooks, and searchable/downloadable OpenAPI Docs (`V105`–`V108`, `M75`–`M78`).

## M8a — App Packaging, Export/Import & Safe Versioned Upgrades (2026-12-03)

- **Decision (Zero new npm dependencies, Migration `022_packages.ts`):** Add `_sys_package_installs` in `022_packages.ts` and implement `.smapp` canonical serialization (`canonicalizeSmappJson`), strict semver comparison (`compareSemver`), SHA-256 checksums (`node:crypto`), additive upgrade planning/application, and `/builder/packages` UI with zero new dependencies.
- **Decision (Pure logical `.smapp` format v1 with reserved `signature` slot for M8b):** `SmappPackageSchema` (`SMAPP_FORMAT_VERSION = 1`) exports/imports apps using logical `apiName` and `scriptName` references only—zero physical `a_`/`m_`/`f_`/`ixu_` names, zero internal UUIDs, zero record data, zero users, zero API keys, and zero webhook secrets—and reserves an optional `signature` metadata object for M8b Ed25519 signing without enforcing signatures in M8a.
- **Decision (Additive-only upgrades over M2 `planModelChange`/`applyModelChange` with TOCTOU re-plan):** `planner.ts` preserves customer-added fields and settings on existing models, runs real M2 `planModelChange` to surface schema steps and warnings, blocks downgrades unless `allowDowngrade: true`, and requires `confirmWarnings: true` when warnings exist. `applier.ts` re-runs `planAppPackage` inside the apply flow to prevent TOCTOU drift, applies 2-pass model creation for intra-package relations, snapshots `_sys_script_versions` when upgrading existing scripts, applies optional role permissions non-destructively (inserting missing roles without overwriting existing customer permissions), and records `_sys_package_installs` in the same transaction.
