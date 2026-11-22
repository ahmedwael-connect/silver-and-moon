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
