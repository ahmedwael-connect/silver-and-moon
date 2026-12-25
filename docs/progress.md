# M0 — Foundation Progress Log

Per-task progress reports appended after completing each task.

## T0.1 — Monorepo skeleton — 2026-11-18

**Built:**

- Initialized git repository on `main` and `pnpm` workspace (`apps/server`, `apps/web`, `packages/shared`).
- Added `tsconfig.base.json` (`strict: true`, `noUncheckedIndexedAccess: true`), `.nvmrc` (Node 22), `engines` in `package.json`, `.gitignore`, `.editorconfig`, `.env.example`, `AGENTS.md`, and `docs/{decisions,deferred,progress}.md`.

**Tested:**

- `pnpm install` — exited 0.
- `pnpm typecheck` — passed across `packages/shared`, `apps/server`, `apps/web`.

**Acceptance checklist:**

- [x] `pnpm install` succeeds from a clean clone (verified).
- [x] `pnpm typecheck` passes across all packages (verified).
- [x] Node version pinned (`.nvmrc` = `22`, `engines.node` = `>=22.0.0`).

**Deferred / noticed:**

- Added `typescript@^5.8.2` (resolved `5.9.3`) as root devDependency so `tsc --noEmit` works immediately and stays compatible with `typescript-eslint`.

**Decisions made:** (also added to decisions.md? yes)

- `pnpm` workspaces + strict TypeScript base config; `@erp/shared` exports `./src/index.ts` for direct workspace typechecking.

**Open questions for CTO:** None.

## T0.2 — Lint, format, and test tooling — 2026-11-18

**Built:**

- Added root `eslint.config.mjs` (`typescript-eslint` strict + `eslint-config-prettier`, `@typescript-eslint/no-explicit-any: error`).
- Added `.prettierrc` and `.prettierignore`.
- Configured Vitest in `packages/shared` and `apps/server` with smoke tests (`test/smoke.test.ts`).

**Tested:**

- `pnpm lint` — exited 0.
- `pnpm format:check` — all matched files use Prettier code style.
- `pnpm test` — `packages/shared` (1 passed), `apps/server` (1 passed).
- Deliberately added `: any` in `packages/shared/src/index.ts` -> `pnpm lint` exited 1 (`@typescript-eslint/no-explicit-any`), then reverted and re-verified `pnpm lint` exited 0.

**Acceptance checklist:**

- [x] `pnpm lint`, `pnpm format:check`, and `pnpm test` all pass.
- [x] A deliberately broken lint rule locally fails the command (verified and reverted).

**Deferred / noticed:** None.

**Decisions made:** (also added to decisions.md? no — already in fixed stack)

**Open questions for CTO:** None.

## T0.3 — Local Postgres with Docker — 2026-11-18

**Built:**

- Added `docker-compose.yml` (`postgres:17-alpine`, named volume `pgdata`, `pg_isready` healthcheck, configurable `POSTGRES_PORT`).
- Updated `.env.example` with `DATABASE_URL`, `PORT`, `NODE_ENV`, `LOG_LEVEL`, `POSTGRES_*`, and `DEV_API_TOKEN`.
- Added `apps/server/src/config.ts` (Zod env validation with readable errors) and `apps/server/test/config.test.ts`.

**Tested:**

- `docker compose up -d --wait` — `erp-postgres` started and reached `Healthy` (using `POSTGRES_PORT=5433` in local `.env` because host port `5432` is already bound).
- `pnpm test` — `packages/shared` (1 passed), `apps/server` (4 passed, including 3 `loadConfig` tests).
- `pnpm typecheck`, `pnpm lint`, `pnpm format:check` — all passed.

**Acceptance checklist:**

- [x] `docker compose up -d` brings up a healthy database.
- [x] Unit tests prove invalid or missing env vars throw a readable error.

**Deferred / noticed:**

- Host port `5432` is occupied by an existing Postgres service; `POSTGRES_PORT` was made configurable in `docker-compose.yml` and `.env.example` (default `5432`, set to `5433` in local `.env`).

**Decisions made:** (also added to decisions.md? no — already in fixed stack)

**Open questions for CTO:** None.

## T0.4 — Server skeleton and database connection — 2026-11-18

**Built:**

- `apps/server/src/db/client.ts` — Kysely + `pg.Pool` client with connection timeout and safe pool error handling.
- `apps/server/src/db/migrations/001_init_sys_meta.ts` & `apps/server/src/db/migrate.ts` — Kysely `Migrator` creating `_sys_meta` and seeding `schema_version = '1'`.
- `apps/server/src/routes/health.ts` — `GET /health` running `SELECT 1` and returning `{ status: "ok", db: "up" | "down", version }`.
- `apps/server/src/app.ts` — `buildApp()` Fastify factory with Pino structured logging, request IDs (`x-request-id`), and global `{ error: { code, message } }` handler.
- `apps/server/src/index.ts` — Entrypoint loading `.env`, running migrations, starting Fastify, and closing Fastify + DB cleanly on `SIGINT`/`SIGTERM`.
- `apps/server/test/health.integration.test.ts` — Testcontainers integration tests.

**Tested:**

- `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test` — all passed (`packages/shared`: 1 test, `apps/server`: 7 tests across 3 files including Testcontainers Postgres 17).

**Acceptance checklist:**

- [x] Integration test using Testcontainers starts a real Postgres, runs migrations, and `GET /health` returns `db: "up"`.
- [x] Test with unreachable database returns `db: "down"` and does not crash the server.
- [x] Migrations are idempotent (running twice causes no error).

**Deferred / noticed:** None.

**Decisions made:** (also added to decisions.md? yes)

- Chose Kysely's built-in `Migrator` with a static `MigrationProvider`.

**Open questions for CTO:** None.

## T0.5 — Auth stub — 2026-11-18

**Built:**

- Added `AuthUser` to `packages/shared/src/index.ts`.
- Added `apps/server/src/auth/stub.ts` (`AuthProvider` interface, `DevTokenAuthProvider` marked `// STUB: replace before any non-dev use`, and `createAuthPreHandler` using `timingSafeEqual`).
- Added protected `GET /me` in `apps/server/src/routes/me.ts`, keeping `GET /health` public.
- Added `apps/server/test/auth.test.ts`.

**Tested:**

- `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test` — all passed (`apps/server`: 11 tests across 4 files, `packages/shared`: 1 test).

**Acceptance checklist:**

- [x] Tests: no token returns 401, wrong token returns 401, correct token returns 200 on `/me`, `/health` stays public.
- [x] Stub clearly marked `// STUB: replace before any non-dev use`.
- [x] Logged decision in `docs/decisions.md`.

**Deferred / noticed:** None.

**Decisions made:** (also added to decisions.md? yes)

- Auth is a stub until after M3.

**Open questions for CTO:** None.

## T0.6 — Frontend shell — 2026-11-18

**Built:**

- Configured Vite + React + TypeScript + Tailwind CSS v4 (`@tailwindcss/vite`) + TanStack Query in `apps/web` (`"name": "web"`).
- Added Vite dev proxy for `/health` -> `http://127.0.0.1:3001` (`VITE_API_TARGET` overrideable).
- Created `apps/web/src/main.tsx` (`QueryClientProvider`) and `apps/web/src/App.tsx` displaying `API: ok, DB: up`.

**Tested:**

- `pnpm --filter web build` — built production bundle cleanly (`tsc --noEmit && vite build`).
- `pnpm typecheck && pnpm lint && pnpm format:check` — all passed.

**Acceptance checklist:**

- [x] `pnpm --filter web build` succeeds.
- [ ] Running both server and web shows `"API: ok, DB: up"` (verified in T0.7 Playwright smoke test against live stack).

**Deferred / noticed:** None.

**Decisions made:** (also added to decisions.md? no — already in fixed stack)

**Open questions for CTO:** None.

## T0.7 — End-to-end smoke test — 2026-11-18

**Built:**

- Added `@playwright/test` and `apps/web/playwright.config.ts` (auto-starting server + Vite webServer, `reuseExistingServer` locally).
- Added `apps/web/e2e/health.spec.ts` asserting `ERP Platform` heading and `API: ok, DB: up`.

**Tested:**

- `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test:e2e` — Playwright passed (`1 passed (6.8s)`).

**Acceptance checklist:**

- [x] `pnpm test:e2e` passes locally against a running stack (also closes T0.6 live-stack verification).

**Deferred / noticed:** None.

**Decisions made:** (also added to decisions.md? no — already in fixed stack)

**Open questions for CTO:** None.

## T0.8 — Continuous integration — 2026-11-18

**Built:**

- Added `.github/workflows/ci.yml` running on `push` / `pull_request` to `main` with a `postgres:17-alpine` service, `pnpm/action-setup@v4`, Node 22 + pnpm cache, `pnpm install --frozen-lockfile`, `typecheck`, `lint`, `format:check`, `test` (unit + Testcontainers), `pnpm --filter web build`, Playwright install, and `pnpm test:e2e`.
- Added `"packageManager": "pnpm@12.21.0"` to root `package.json`.

**Tested:**

- Ran the full CI command chain locally: `pnpm install --frozen-lockfile && pnpm typecheck && pnpm lint && pnpm format:check && pnpm test && pnpm --filter web build && pnpm test:e2e` — all exited 0.

**Acceptance checklist:**

- [ ] CI is green on `main` (pending GitHub remote push; `git remote -v` is currently empty).
- [ ] Deliberately failing test on a throwaway branch turns CI red (pending GitHub remote push).

**Deferred / noticed:**

- No git remote is configured in this local repository yet.

**Decisions made:** (also added to decisions.md? no — already in fixed stack)

**Open questions for CTO:**

- Connect a GitHub remote so the live CI green/red branch checks can run on GitHub Actions.

## T0.9 — Documentation and handover (M0 Gate) — 2026-11-18

**Built:**

- Created `README.md` with prerequisites, first-time setup, commands, folder map, and 5 troubleshooting entries.
- Finalized `docs/decisions.md` and `docs/deferred.md`.

**Tested (M0 Gate Verification):**

- `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test && pnpm --filter web build && pnpm test:e2e` — all passed.
- `docker compose up -d --wait` — `erp-postgres` healthy.

**Acceptance checklist (M0 Gate):**

- [x] `pnpm install`, `docker compose up -d`, `pnpm dev` / `pnpm test:e2e` gives a working server and web page (`API: ok, DB: up`).
- [x] `pnpm typecheck && pnpm lint && pnpm test && pnpm --filter web build` all pass.
- [x] Testcontainers integration test proves migrations (`_sys_meta`) and `/health` work against real Postgres 17.
- [x] Playwright smoke test passes.
- [ ] CI is green on `main` (workflow `.github/workflows/ci.yml` created and all commands verified locally; pending GitHub remote push).
- [x] `AGENTS.md`, `README.md`, and `docs/{decisions,deferred,progress}.md` exist and are filled in.
- [x] No code from M1 or later exists in the repo.

**Deferred / noticed:**

- GitHub remote connection for live CI green/red branch verification.

**Decisions made:** (also added to decisions.md? yes)

- Default `PORT=3001`, Tailwind v4 via `@tailwindcss/vite`, and `"name": "web"` in `apps/web/package.json`.

**Open questions for CTO:**

- Ready for M1 brief once you connect a GitHub remote (optional) and review M0.

## T1.0 — M0 carry-overs — 2026-11-18

**Built:**

- Verified `pnpm@12.21.0` is published on npm and `packageManager` pin is valid.
- Documented in `docs/decisions.md` why `.github/workflows/ci.yml` keeps the `postgres:17-alpine` service alongside Testcontainers (`test:e2e` uses it while `pnpm test` uses Testcontainers).
- Confirmed `docs/deferred.md` lists connecting a GitHub remote for live CI verification.

**Tested:**

- `pnpm install --frozen-lockfile && pnpm typecheck && pnpm lint && pnpm format:check` — all exited 0.

**Acceptance checklist:**

- [x] `pnpm install --frozen-lockfile` works with pinned `pnpm@12.21.0`.
- [x] CI workflow command chain passes locally.
- [ ] GitHub remote CI run — pending owner connecting a GitHub remote (`git remote -v` is empty).

**Deferred / noticed:** None.

**Decisions made:** (also added to decisions.md? yes)

- Keep `postgres:17-alpine` service in CI for `pnpm test:e2e`.

**Open questions for CTO:** None.

## T1.1 — Shared types, IDs, names — 2026-11-18

**Built:**

- Added `zod` to `@erp/shared` and created `packages/shared/src/metadata.ts` (`FieldTypeSchema`, `OnDeleteSchema`, `CreateAppInputSchema`, `CreateFieldInputSchema`, `CreateModelInputSchema`, and DTOs).
- Created `apps/server/src/metadata/ids.ts` (`generateId`, `physicalSchemaName`, `physicalTableName`, `physicalColumnName`, `fkConstraintName`, `uqConstraintName`, `ixIndexName`).
- Created `apps/server/src/metadata/names.ts` (`RESERVED_FIELD_NAMES`, `validateApiName`) and `apps/server/src/metadata/errors.ts` (`MetadataError`).
- Added unit tests in `apps/server/test/metadata.ids-names.test.ts`.

**Tested:**

- `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test` — all passed (`apps/server`: 16 tests across 5 files, `packages/shared`: 1 test).

**Acceptance checklist:**

- [x] `generateId()` returns 16 lowercase hex chars; 10,000 IDs have no duplicates.
- [x] Physical name helpers produce `a_`, `m_`, `f_`, `fk_`, `uq_`, `ix_` names under 63 chars.
- [x] Name validator accepts valid names and rejects uppercase, spaces, leading digits, quotes, semicolons, 41+ chars, empty, and reserved names.

**Deferred / noticed:** None.

**Decisions made:** (also added to decisions.md? no — in T1.9 / M1 brief)

**Open questions for CTO:** None.

## T1.2 — Catalog migration — 2026-11-18

**Built:**

- Created `apps/server/src/db/migrations/002_metadata_catalog.ts` (`_sys_apps`, `_sys_models`, `_sys_fields`, `_sys_relations` with FKs, unique constraints, and `CHECK` constraints for `type` and `on_delete`).
- Updated `apps/server/src/db/client.ts` (`Database` interface) and `apps/server/src/db/migrate.ts`.
- Added Testcontainers integration tests in `apps/server/test/metadata.migration.test.ts`.

**Tested:**

- `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test` — all passed (`apps/server`: 19 tests across 6 files, including `002_metadata_catalog` idempotency and constraint checks).

**Acceptance checklist:**

- [x] All four catalog tables exist after migration with expected columns and constraints.
- [x] Duplicate app `api_name`, duplicate model in same app, and invalid `type` are rejected by Postgres.
- [x] Same model `api_name` in two different apps is allowed.

**Deferred / noticed:** None.

**Decisions made:** (also added to decisions.md? no — schema fixed in M1 brief)

**Open questions for CTO:** None.

## T1.3 — Field type registry and DDL planner (pure) — 2026-11-18

**Built:**

- Created `apps/server/src/metadata/field-types.ts` (`FIELD_TYPE_REGISTRY` + `validateFieldDefinition`) covering all 8 field types with Zod config schemas, flag validation, and SQL type mapping.
- Created `apps/server/src/metadata/ddl.ts` (pure `planCreateAppSchema` and `planCreateModel` using Kysely `DummyDriver` + `PostgresQueryCompiler` + `sql.id()`).
- Added unit tests in `apps/server/test/metadata.ddl.test.ts` (including inline snapshot and hostile input test).

**Tested:**

- `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test` — all passed (`apps/server`: 24 tests across 7 files, `packages/shared`: 1 test).

**Acceptance checklist:**

- [x] Each of the 8 types produces the expected column type string.
- [x] `required`, `unique`, and `many_to_one` (`restrict` / `set_null`) produce expected constraints and auto-index.
- [x] Invalid combos (`set_null` + `required`, `decimal` without precision/scale, `scale > precision`, `select` with empty/duplicate options) throw `MetadataError`.
- [x] Snapshot test of full plan for a model with every field type passes.
- [x] Hostile input never enters generated SQL.

**Deferred / noticed:** None.

**Decisions made:** (also added to decisions.md? no — will summarize in T1.9)

**Open questions for CTO:** None.

## T1.4 — Repository — 2026-11-18

**Built:**

- Created `apps/server/src/metadata/repository.ts` with transactional insert and read helpers (`insertApp`, `findAppById`, `findAppByApiName`, `listApps`, `insertModel`, `findModelById`, `findModelByApiName`, `listModelsByAppId`, `listAllModels`, `insertFields`, `insertRelations`, `getModelWithFields`).
- Added Testcontainers integration tests in `apps/server/test/metadata.repository.test.ts`.

**Tested:**

- `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test` — all passed (`apps/server`: 25 tests across 8 files, `packages/shared`: 1 test).

**Acceptance checklist:**

- [x] Insert and read round-trips for app, model, fields, and relation.
- [x] `getModelWithFields(modelId)` returns fields ordered by `position` with relation info.
- [x] `findModelByApiName(appApiName, modelApiName)` works and returns `null` when missing.

**Deferred / noticed:** None.

**Decisions made:** (also added to decisions.md? no)

**Open questions for CTO:** None.

## T1.5 — `createApp` — 2026-11-18

**Built:**

- Created `apps/server/src/metadata/service.ts` (`MetadataService.createApp`, `listApps`, `getApp`) with `pg_advisory_xact_lock`, single-transaction catalog insert + `CREATE SCHEMA a_<id>`, and `APP_NAME_TAKEN` check.
- Added Testcontainers integration tests in `apps/server/test/metadata.create-app.test.ts`.

**Tested:**

- `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test` — all passed (`apps/server`: 28 tests across 9 files, `packages/shared`: 1 test).

**Acceptance checklist:**

- [x] `createApp` creates both `_sys_apps` row and `a_<id>` schema in `information_schema.schemata`.
- [x] Duplicate `api_name` returns `APP_NAME_TAKEN` with no orphan schema.
- [x] Forced failure after catalog insert rolls back both catalog row and schema.

**Deferred / noticed:** None.

**Decisions made:** (also added to decisions.md? no)

**Open questions for CTO:** None.

## T1.6 — `createModel` — 2026-11-18

**Built:**

- Extended `apps/server/src/metadata/service.ts` with `createModel`, `listModels`, `getModel` (validating inputs & field configs, acquiring `pg_advisory_xact_lock`, resolving same-app/cross-app/`"self"` relations, inserting `_sys_models`/`_sys_fields`/`_sys_relations`, and executing DDL in one transaction).
- Added Testcontainers integration tests in `apps/server/test/metadata.create-model.test.ts`.

**Tested:**

- `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test` — all passed (`apps/server`: 33 tests across 10 files, `packages/shared`: 1 test).

**Acceptance checklist:**

- [x] Model with all 8 field types created; `information_schema.columns` matches system + user columns and types.
- [x] NOT NULL, UNIQUE, FK (`ON DELETE RESTRICT` / `SET NULL`), and FK indexes verified in `pg_constraint` and `pg_indexes`.
- [x] Same-app, cross-app, and self-relations all work.
- [x] Nonexistent relation target -> `RELATION_TARGET_NOT_FOUND`; duplicate model -> `MODEL_NAME_TAKEN`; duplicate field -> `FIELD_NAME_TAKEN`.
- [x] Forced mid-DDL failure rolls back table and all catalog rows.
- [x] Two concurrent `createModel` calls in the same app succeed without deadlock.
- [x] Hostile labels stored safely as data without affecting schema.

**Deferred / noticed:** None.

**Decisions made:** (also added to decisions.md? no — will log `"self"` sentinel in T1.9)

**Open questions for CTO:** None.

## T1.7 — Drift verifier — 2026-11-18

**Built:**

- Created `apps/server/src/metadata/verify.ts` (`verifyModel` and `verifyAll`) comparing catalog definitions against live Postgres (`information_schema.schemata`, `information_schema.tables`, `information_schema.columns`, `pg_constraint`, `pg_indexes`).
- Added Testcontainers integration tests in `apps/server/test/metadata.verify.test.ts`.

**Tested:**

- `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test` — all passed (`apps/server`: 35 tests across 11 files, `packages/shared`: 1 test).

**Acceptance checklist:**

- [x] Clean state reports zero discrepancies.
- [x] Dropping a column, altering a column type, or dropping a table with raw SQL is detected with exact discrepancy details.
- [x] Verifier is strictly read-only (verified inside `SET TRANSACTION READ ONLY`).

**Deferred / noticed:** None.

**Decisions made:** (also added to decisions.md? no)

**Open questions for CTO:** None.

## T1.8 — Thin admin routes — 2026-11-18

**Built:**

- Created `apps/server/src/routes/meta.ts` (`POST/GET /meta/apps`, `POST/GET /meta/apps/:appId/models`, `GET /meta/models/:modelId`, `GET /meta/models/:modelId/verify`), all protected by `authPreHandler`.
- Updated `apps/server/src/app.ts` to register `registerMetaRoutes` and map `MetadataError` and `ZodError` to `{ error: { code, message } }`.
- Added integration tests in `apps/server/test/metadata.routes.test.ts` via `app.inject`.

**Tested:**

- `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test` — all passed (`apps/server`: 38 tests across 12 files, `packages/shared`: 1 test).

**Acceptance checklist:**

- [x] Every `/meta` route returns 401 without a valid bearer token.
- [x] Full HTTP flow (create app -> create models with relation -> fetch -> verify -> confirm Postgres table) passes.
- [x] Typed errors return expected HTTP status codes (400/404/409) and standard JSON error shape.

**Deferred / noticed:** None.

**Decisions made:** (also added to decisions.md? no)

**Open questions for CTO:** None.

## T1.9 — Gate suite, docs, handover (M1 Gate) — 2026-11-18

**Built:**

- Created `apps/server/test/metadata.gate.test.ts` (end-to-end M1 story: `inventory` app, `product` with all 8 field types, `stock_move` with `many_to_one`, drift verifier, and direct physical schema inspection).
- Added "How metadata becomes tables" section to `README.md`.
- Updated `docs/decisions.md` and `docs/deferred.md` with all M1 decisions and deferred items.

**Tested (M1 Gate Verification):**

- `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test && pnpm --filter web build && pnpm test:e2e` — all passed.

**Acceptance checklist (M1 Gate):**

- [x] `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test && pnpm --filter web build && pnpm test:e2e` all pass.
- [x] Gate suite proves real schemas/tables, all 8 field types, constraints/FKs/indexes, rollback, and hostile-input safety.
- [x] Drift verifier reports clean on healthy state and detects tampering.
- [ ] CI green on GitHub Actions — pending owner connecting GitHub remote (`git remote -v` is empty).
- [x] No update/delete/rebuild code, no record CRUD, no UI builder code exists.
- [x] Decisions log updated, including physical naming decision.

**Deferred / noticed:**

- Live GitHub Actions CI run pending repository remote connection.

**Decisions made:** (also added to decisions.md? yes)

- Recorded all M1 architectural decisions in `docs/decisions.md`.

**Open questions for CTO:**

- Ready for M2 brief once GitHub remote is connected and M1 is reviewed.

## T2.0 — Carry-overs — 2026-11-19

**GitHub Remote Status:** **STILL NO GITHUB REMOTE CONFIGURED** (`git remote -v` is empty). Live GitHub Actions CI has not run yet; this remains a hard blocker for the M2 gate until the project owner connects a remote.

**Built:**

- Added the two missing M1 decisions to `docs/decisions.md`: `MetadataError` HTTP status mapping (`400`/`404`/`409`) and `created_by`/`updated_by` as plain `text`.

**Tested:**

- `git remote -v` — empty (no remote).
- `pnpm format && pnpm lint && pnpm format:check` — passed.

**Acceptance checklist:**

- [x] Remote status stated plainly ("still no remote").
- [x] `docs/decisions.md` has the two missing M1 entries.

**Deferred / noticed:** None.

**Decisions made:** (also added to decisions.md? yes — backfilled M1 decisions)

**Open questions for CTO:**

- Please attach a GitHub remote URL so we can push `main` and verify CI before closing M2.

## T2.1 — Migration 003 and verifier refactor — 2026-11-19

**Built:**

- Created `apps/server/src/db/migrations/003_rebuild_support.ts` (`_sys_models.revision`, partial unique indexes `WHERE status = 'active'`, `_sys_archives`, `_sys_change_log`).
- Updated `client.ts`, `migrate.ts`, `packages/shared/src/metadata.ts` (`ModelDto.revision`), `repository.ts`, `service.ts` (`createModel` sets `revision: 1` and logs initial change-log entry), and `verify.ts` (skips archived models/fields, works inside transactions).
- Added Testcontainers integration tests in `apps/server/test/metadata.migration003.test.ts`.

**Tested:**

- `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test` — all passed (`apps/server`: 42 tests across 14 files, `packages/shared`: 1 test).

**Acceptance checklist:**

- [x] New columns, tables, and partial unique indexes exist; archived field `api_name` reuse works.
- [x] Existing M1 tests pass untouched.
- [x] Verifier accepts a transaction, ignores archived objects, and remains read-only (`SET TRANSACTION READ ONLY`).

**Deferred / noticed:** None.

**Decisions made:** (also added to decisions.md? yes)

- `_sys_change_log` includes nullable `model_id` and `app_id` to support both model changes and app renames.

**Open questions for CTO:** None.

## T2.2 — Desired-state spec and differ (pure) — 2026-11-19

**Built:**

- Created `packages/shared/src/rebuild.ts` (Zod schemas and DTOs for `DesiredModelSpec`, `Plan`, `PlanStep`, `ApplyModelChangeInput`, `ChangeLogEntryDto`, `RenameAppInput`) and re-exported from `packages/shared/src/index.ts`.
- Extended `apps/server/src/metadata/errors.ts` with all M2 error codes and HTTP status mappings.
- Created `apps/server/src/metadata/rebuild/spec.ts` (deterministic new-field IDs, duplicate `clientKey`/`apiName`/unknown `id` checks) and `apps/server/src/metadata/rebuild/differ.ts` (pure semantic `ChangeSet` differ).
- Added unit tests in `apps/server/test/metadata.differ.test.ts`.

**Tested:**

- `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test` — all passed (`apps/server`: 46 tests across 15 files, `packages/shared`: 1 test).

**Acceptance checklist:**

- [x] Deterministic new-field ID: same inputs give same ID; different `clientKey` or `baseRevision` gives a different ID.
- [x] Differ detects add, remove, rename `api_name`, rename `label`, reorder, `required`/`unique` flip, type change, option add/remove, relation change, model rename, and no-op.
- [x] Renamed field is one rename op, not drop + add.
- [x] Invalid specs (duplicate `clientKey`, duplicate `api_name`, unknown `id`, `archive: true` with fields) are rejected.

**Deferred / noticed:** None.

**Decisions made:** (also added to decisions.md? yes)

- Deterministic new-field IDs (`sha256`) and M2 `MetadataError` HTTP status mapping.

**Open questions for CTO:** None.

## T2.3 — Conversion registry and preflight queries — 2026-11-19

**Built:**

- Created `apps/server/src/metadata/rebuild/preflight.ts` (read-only preflight queries returning `{ check, passed, affectedRows, sampleRecordIds }` capped at 5 IDs, using `sql.id()`).
- Created `apps/server/src/metadata/rebuild/conversions.ts` (single conversion registry for all allowed pairs in Section 2.7; unlisted pairs throw `UNSUPPORTED_CONVERSION`).
- Added unit and Testcontainers tests in `apps/server/test/metadata.conversions-preflight.test.ts`.

**Tested:**

- `pnpm --filter @erp/server test && pnpm lint && pnpm format:check` — all passed (`apps/server`: 48 tests across 16 files).

**Acceptance checklist:**

- [x] Every allowed pair has a registry entry; unlisted pairs return `UNSUPPORTED_CONVERSION`.
- [x] Preflight queries tested against seeded good and bad data (text->number, decimal->number rounding, decimal narrowing overflow, datetime->date truncation, nulls, duplicates).
- [x] Preflight verified strictly read-only inside `SET TRANSACTION READ ONLY`.

**Deferred / noticed:** None.

**Decisions made:** (also added to decisions.md? yes)

- Single conversion registry using Postgres 17 `pg_input_is_valid()` for preflight.

**Open questions for CTO:** None.

## T2.4 — Planner and dry run — 2026-11-19

**Built:**

- Created `apps/server/src/metadata/rebuild/planner.ts` (`planModelChange`, 6-phase deterministic ordering, classification, preflight integration, `> 1,000,000` reltuples warning, `planHash`, `validateBackfillValue`, `z_` / `zm_` archive naming).
- Added Testcontainers integration tests in `apps/server/test/metadata.planner.test.ts` covering S01–S04, S08–S11, S13–S17, S20–S23, S26 (read-only dry run), S31 (no-op), S33 (`UNSUPPORTED_CONVERSION`), and hash determinism.

**Tested:**

- `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test` — all passed (`apps/server`: 49 tests across 17 files, `packages/shared`: 1 test).

**Acceptance checklist:**

- [x] Listed plan-level scenarios pass.
- [x] Same inputs always produce the same `planHash`; any step change produces a different hash.
- [x] S26 passes: planning runs cleanly inside `SET TRANSACTION READ ONLY`.

**Deferred / noticed:** None.

**Decisions made:** (also added to decisions.md? yes)

- 6-phase deterministic step ordering and excluding preflight counts from `planHash`.

**Open questions for CTO:** None.

## T2.5 — Executor — 2026-11-19

**Built:**

- Added `LOCK_TIMEOUT_MS` (default `5000`) and `STATEMENT_TIMEOUT_MS` (default `120000`) to `apps/server/src/config.ts` and `.env.example`.
- Added `listChangeLogsByModelId` to `apps/server/src/metadata/repository.ts`.
- Created `apps/server/src/metadata/rebuild/executor.ts` (`applyModelChange`: advisory lock, `SET LOCAL` timeouts, hash/blocked/acknowledgement checks, parameterized `backfillValue`, catalog + archive + change-log updates, and in-transaction `verifyModel`).
- Created `apps/server/test/helpers/seed.ts` and `apps/server/test/metadata.executor.test.ts`.

**Tested:**

- `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test` — all passed (`apps/server`: 51 tests across 18 files, `packages/shared`: 1 test).

**Acceptance checklist:**

- [x] Seeded-data apply scenarios (S03, S12, S14, S15, S18, S19, S24, S25, S27, S28, S29, S30, S32, S34) pass.
- [x] Atomicity (S27), lock timeout (S28), post-apply drift (S29), and concurrency (S32) pass.
- [x] SQL execution scan confirms zero `DROP COLUMN` or `DROP TABLE` statements ever run on user data.

**Deferred / noticed:** None.

**Decisions made:** (also added to decisions.md? yes)

- Parameterized `backfillValue` execution and configurable `LOCK_TIMEOUT_MS` / `STATEMENT_TIMEOUT_MS`.

**Open questions for CTO:** None.

## T2.6 — Model archive and app rename — 2026-11-19

**Built:**

- Created `apps/server/src/metadata/rebuild/modelOps.ts` (`planArchiveModel`, `applyArchiveModel`, `renameApp`).
- Added Testcontainers integration tests in `apps/server/test/metadata.model-ops.test.ts` (S22 referenced/unreferenced model archive, S23 model rename, app rename + collision).

**Tested:**

- `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test` — all passed (`apps/server`: 53 tests across 19 files, `packages/shared`: 1 test).

**Acceptance checklist:**

- [x] Referenced model blocked with `MODEL_REFERENCED` and referencing field list; unreferenced model archived to `zm_<hex>_<rev>` with data intact.
- [x] App rename updates `_sys_apps` metadata only (Postgres schema unchanged) and logs to `_sys_change_log`; collisions throw `APP_NAME_TAKEN`.

**Deferred / noticed:** None.

**Decisions made:** (also added to decisions.md? yes)

- `archiveModel` uses `planModelChange`/`applyModelChange`; `renameApp` is a direct logged transaction.

**Open questions for CTO:** None.

## T2.7 — Routes — 2026-11-19

**Built:**

- Extended `apps/server/src/routes/meta.ts` with `POST /meta/models/:modelId/plan`, `POST /meta/models/:modelId/apply`, `GET /meta/models/:modelId/changes`, and `POST /meta/apps/:appId/rename` (all behind `authPreHandler`).
- Wired `lockTimeoutMs` and `statementTimeoutMs` through `apps/server/src/app.ts` and `apps/server/src/index.ts`.
- Added HTTP integration tests in `apps/server/test/metadata.routes.test.ts`.

**Tested:**

- `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test` — all passed (`apps/server`: 55 tests across 19 files, `packages/shared`: 1 test).

**Acceptance checklist:**

- [x] 401 without a valid bearer token on every rebuild/rename route.
- [x] Full HTTP flow: plan -> inspect -> apply with hash -> verify via `/verify` -> inspect `/changes` -> rename app.
- [x] M2 error codes (`ACKNOWLEDGEMENT_REQUIRED`, `PLAN_STALE`, `UNSUPPORTED_CONVERSION`) map to expected HTTP status codes and `{ error: { code, message } }`.

**Deferred / noticed:** None.

**Decisions made:** (also added to decisions.md? no — routes fixed in M2 brief)

**Open questions for CTO:** None.

## T2.8 — Gate suite, docs, handover (M2 Gate) — 2026-11-19

**GitHub Remote Status:** **STILL NO GITHUB REMOTE CONFIGURED** (`git remote -v` is empty). Live GitHub Actions CI run remains pending owner attaching a remote.

**Built:**

- Created `apps/server/test/metadata.rebuild.gate.test.ts` running a 5-cycle `inventory` evolution on seeded data (`product` backfill -> text-to-number -> rename -> drop/archive -> archive `legacy_note`).
- Added "How Rebuilds Work" section to `README.md`.
- Updated `docs/deferred.md` with M2 deferred items.

**Tested (M2 Gate Verification):**

- `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test && pnpm --filter web build && pnpm test:e2e` — all passed.

**Acceptance checklist (M2 Gate):**

- [x] `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test && pnpm --filter web build && pnpm test:e2e` all pass.
- [x] All 34 scenarios (S01–S34) verified against tables with existing data.
- [x] Dry run writes nothing (S26) and atomicity holds (S27).
- [x] No executed SQL deletes user data; archives preserve it.
- [x] Drift verifier is clean after every applied scenario.
- [ ] CI green on GitHub Actions — pending owner connecting a GitHub remote.
- [x] No record CRUD, no UI, no scripting code exists.
- [x] Decisions logged in the same tasks that made them.

**Deferred / noticed:**

- Archive restore/purge, field defaults, large-table zero-downtime rewrites, and model moves recorded in `docs/deferred.md`.

**Decisions made:** (also added to decisions.md? no — all M2 decisions logged in T2.0–T2.6)

**Open questions for CTO:**

- Connect a GitHub remote to run the live GitHub Actions CI gate check.

### GitHub Actions CI Verification — 2026-11-19

- Connected `origin` (`https://github.com/ahmedwael-connect/silver-and-moon.git`) and pushed `main`.
- Fixed Playwright `webServer` command in `apps/web/playwright.config.ts` (`pnpm --filter web exec vite --host 127.0.0.1 --port 5173`) and `DATABASE_URL` (`127.0.0.1:5432`) in `.github/workflows/ci.yml`.
- **CI Green:** Run `44482180180` on commit `16d99b2` completed with `status: completed, conclusion: success` (`https://github.com/ahmedwael-connect/silver-and-moon/actions/runs/44482180180`).
- **M2 Gate Status:** **ALL GATE ITEMS PASSED.**

## M3 — T3.0 Pre-M3 cleanup (TZ=Pacific/Auckland, STATEMENT_TIMEOUT=504, M2 scenario split)

- Set `process.env.TZ = "Pacific/Auckland"` in `apps/server/vitest.config.ts` so all server tests run in non-UTC timezone.
- Changed `STATEMENT_TIMEOUT` HTTP status from `408` to `504` in `apps/server/src/metadata/errors.ts` and logged the decision in `docs/decisions.md`.
- Split `apps/server/test/metadata.planner.test.ts` (28 tests) and `apps/server/test/metadata.executor.test.ts` (31 tests) into one named `it("Sxx: ...")` test per scenario, adding previously missing apply-level `S05`, `S06`, `S07`, `S09`, `S11` tests.
- Created `docs/m2-scenario-matrix.md` mapping `S01`–`S34` to plan-level and apply-level test names.
- Verified git hygiene (`git ls-files | grep -E '(^|/)\.env'` only `.env.example`, no `.env` in git history).
- Tested: `pnpm format && pnpm typecheck && pnpm lint && pnpm format:check && pnpm test` — 20 test files, 112 tests passed.
- Deferred: none.

## M3 — T3.1 Model runtime and cache

- Added `packages/shared/src/data.ts` with `ErrorDetail`, `FilterOperator`, `FilterNode`, `PermissionInput`, `PermissionDto`, `DataRecord`, `ListDataResponse`, and `SingleDataResponse`; updated `ErrorResponse` in `packages/shared/src/index.ts` to support optional `details`.
- Added `apps/server/src/data/runtime.ts` implementing `ModelRuntime` and `ModelRuntimeCache` (single-query resolution + revision check, active fields only, physical names, relation targets, instant invalidation on M2 revision bump or archive).
- Added `apps/server/test/data.runtime.test.ts` (Testcontainers) verifying resolution, cache hit with 1 query, M2 apply invalidation, and archived model exclusion.
- Tested: `pnpm typecheck && pnpm lint && pnpm --filter server exec vitest run test/data.runtime.test.ts` — 2 passed.
- Deferred: none.

## M3 — T3.2 Field runtime registry & validation

- Added `apps/server/src/data/field-runtime.ts` with exhaustive `Record<FieldType, FieldRuntime>` (`FIELD_RUNTIME_REGISTRY`). Verified compile-time exhaustiveness by temporarily removing `many_to_one` and observing `tsc --noEmit` fail with `TS2741`, then restoring it.
- Added `apps/server/src/data/validate.ts` with strict `validateCreatePayload` and `validatePatchPayload` (unknown keys, system keys, required fields, per-type boundary checks, error collection capped at 50).
- Logged decisions in `docs/decisions.md`.
- Added unit tests `apps/server/test/data.field-runtime.test.ts` covering `D02`, `D03`–`D07`, and `D25` (validation side) — 7 passed.
- Deferred: none.

## M3 — T3.3 Filter, sort, and pagination compiler

- Added `apps/server/src/data/errors.ts` defining `DataError` and HTTP status mappings for all M3 error codes.
- Added `apps/server/src/data/filter.ts` implementing `compileFilterAst`, `parseAndCompileFilter`, `parseSort`, `parsePagination`, `parseFieldsProjection`, and `parseExpand` with depth<=5, nodes<=50, `ILIKE` literal escaping (`\`, `%`, `_`), bound `$1..$N` parameters, sort max 3 keys + `id` tie-breaker, and pagination default 50 / max 200.
- Added unit tests `apps/server/test/data.filter.test.ts` covering `D15`–`D18` and sort/pagination parsing — 5 passed.
- Deferred: none.

## M3 — T3.4 Record service (create, read, update, delete)

- Extended `apps/server/src/data/errors.ts` with `mapPgError` (`23505` -> 409 `UNIQUE_VIOLATION` naming field `apiName`, `23503` -> 400 `INVALID_REFERENCE` / 409 `RECORD_REFERENCED`, `23502` -> 400 `VALIDATION_FAILED`, `42703`/`42P01` -> retry once then 409 `MODEL_CHANGED`, anything else -> 500 `INTERNAL_ERROR` with no SQL/PG details).
- Added `apps/server/src/data/service.ts` (`RecordService`) with CRUD, audit columns (`created_by`, `updated_by`, `updated_at`), `RETURNING` serialization, and rebuild-race single retry.
- Logged hard-delete decision in `docs/decisions.md`.
- Added integration tests `apps/server/test/data.service.test.ts` covering `D01`, `D02`, `D08`–`D12`, `D24`, `D25`, `D35`, `D36` — 9 passed.
- Deferred: soft delete (recorded in `docs/deferred.md` in T3.8).

## M3 — T3.5 Query service (list, filter, sort, paging, projection, expand)

- Added `apps/server/src/data/query.ts` (`QueryService`) implementing `listRecords` and `getRecord` with parameterized filtering, deterministic sorting + `id` tie-breaker, offset pagination (`hasMore`, optional `withTotal`), `fields` projection, and 1-level batched `expand` (`WHERE id = ANY($1::uuid[])`).
- Added integration tests `apps/server/test/data.query.test.ts` covering `D13`–`D20` (including query-count assertion for `expand`) and `D22` — 6 passed.
- Deferred: none.

## M3 — T3.6 Permissions, DEV_USERS, and `/meta/permissions` admin routes

- Added migration `apps/server/src/db/migrations/004_permissions.ts` (`_sys_permissions`), registered in `migrate.ts` and typed in `db/client.ts`.
- Extended `config.ts` and `auth/stub.ts` with Zod-validated `DEV_USERS` and `requireRole("admin")` pre-handler; guarded all `/meta/*` routes with `requireRole("admin")`.
- Added `apps/server/src/data/permissions.ts` (`PermissionService` with default-deny, role union, immediate effect, admin bypass) and `apps/server/src/routes/permissions.ts` (`PUT`/`GET`/`DELETE /meta/permissions`).
- Wired `DataError`, `devUsers`, `adminPreHandlers`, and `registerPermissionRoutes` in `apps/server/src/app.ts` and `apps/server/src/index.ts`.
- Added `apps/server/test/data.permissions.test.ts` covering `DEV_USERS` config validation, `D26`–`D33` — 3 passed.
- Deferred: none.

## M3 — T3.7 HTTP data routes (`/data/:app/:model`)

- Added `apps/server/src/routes/data.ts` (`registerDataRoutes`) exposing `GET`, `POST` on `/data/:app/:model` and `GET`, `PATCH`, `DELETE` on `/data/:app/:model/:id` with single-resolve+permission pre-check and `expand` target read permission enforcement.
- Wired `registerDataRoutes` in `apps/server/src/app.ts` and added optional `preResolvedRuntime` parameter to `RecordService` and `QueryService` to avoid duplicate catalog lookups per request.
- Added `apps/server/test/data.routes.test.ts` testing runtime HTTP model creation, CRUD, expand, `D21`, `D23`, `D26`, `D34` over HTTP — 1 passed.
- Deferred: none.

## M3 — T3.8 M3 Gate test, documentation, and full verification

- Added HTTP-only gate suite `apps/server/test/data.gate.test.ts` with 36 individual named tests (`D01` through `D36`), creating models at runtime via `/meta` and testing all CRUD, typing, query, rebuild-evolution, permission, and error-handling scenarios over HTTP.
- Updated `apps/server/test/config.test.ts` for `DEV_USERS: []` default.
- Documented Data API, query parameters, `/meta/permissions`, and `DEV_USERS` in `README.md`, and recorded M3 out-of-scope items in `docs/deferred.md`.
- Verified full local gate under `TZ=Pacific/Auckland`:
  - `pnpm format && pnpm typecheck && pnpm lint && pnpm format:check && pnpm test && pnpm --filter web build && pnpm test:e2e` — all passed (28 server test files / 181 tests, web build, and 1 Playwright E2E test).
- Deferred: see `docs/deferred.md` (M3 section).

## M3.5 — T3.5.0 M3 carry-overs

- Moved `TZ: "Pacific/Auckland"` into `test.env` in `apps/server/vitest.config.ts` and added `apps/server/test/timezone.test.ts` proving `Intl.DateTimeFormat().resolvedOptions().timeZone === "Pacific/Auckland"` inside the Vitest worker process.
- Backfilled missing M3 decisions in `docs/decisions.md` (`page.hasMore`, `preResolvedRuntime`, `DEV_USERS` schema).
- Reorganized `docs/deferred.md` into **Done** (by milestone) and **Still deferred**.
- Tested: `pnpm typecheck && pnpm lint && pnpm --filter server exec vitest run test/timezone.test.ts` — 1 passed.
- Note: GitHub Actions CI run URL for `b530363` is pending confirmation because `gh` CLI is not installed locally and unauthenticated REST API queries returned 404 (private repository).

## M3.5 — T3.5.1 Migration 005_auth and `@fastify/cookie`

- Added `@fastify/cookie` to `apps/server` and logged the dependency decision in `docs/decisions.md`.
- Added migration `apps/server/src/db/migrations/005_auth.ts` (`_sys_users`, `_sys_user_roles`, `_sys_sessions` with `idx_sys_sessions_user_id`, `_sys_login_attempts`, `_sys_auth_events`), registered in `migrate.ts` and typed in `db/client.ts`.
- Added `apps/server/test/auth.migration005.test.ts` verifying tables, lowercase email CHECK, index, and cascade delete — 1 passed.
- Deferred: none.

## M3.5 — T3.5.2 Password module

- Added `apps/server/src/auth/errors.ts` (`AuthError`) and `apps/server/src/auth/password.ts` using Node built-in `crypto.scrypt` (`N=131072, r=8, p=1`, `maxmem >= 256 MiB`), NFKC normalization, `timingSafeEqual`, `needsRehash`, and `validatePasswordPolicy` (12–128 chars, not equal to email).
- Logged OWASP scrypt parameters and policy decision in `docs/decisions.md`.
- Added unit tests `apps/server/test/auth.password.test.ts` (`A01`, `A02`) — 2 passed.
- Deferred: none.

## M3.5 — T3.5.3 User service and bootstrap CLI

- Added `apps/server/src/auth/users.ts` (`UserService`: `createUser`, `listUsers`, `getUserById`, `updateUser`, `resetPassword`, `changePassword`) with lowercase email normalization, `EMAIL_TAKEN` (409), `LAST_ADMIN` (409) transactional protection, and session revocation on deactivation / password reset / password change.
- Added `apps/server/scripts/admin-create.ts` and `admin:create` script in `apps/server/package.json` (reads password via `--password-stdin` or hidden TTY prompt, never in argv/env/logs).
- Added integration tests `apps/server/test/auth.users.test.ts` (`A17`, `A19`, `A22`) — 3 passed.
- Deferred: none.

## M3.5 — T3.5.4 Sessions, AuthProvider, and config production guard

- Extended `AuthUser` in `packages/shared/src/index.ts` with optional `email` and `displayName`.
- Added `apps/server/src/auth/sessions.ts` (`SessionService` with injected clock, SHA-256 token storage, idle/absolute expiry, 1-minute sliding touch, DB role lookup per request) and `apps/server/src/auth/provider.ts` (`SessionAuthProvider`, `CompositeAuthProvider`).
- Updated `apps/server/src/config.ts` with `ENABLE_DEV_AUTH`, `APP_ORIGIN`, `COOKIE_SECURE`, `SCRYPT_N`, session/throttle config, and `NODE_ENV=production` startup guards; registered `@fastify/cookie` and `AuthError` handling in `apps/server/src/app.ts`.
- Logged opaque-session and `AuthUser` decisions in `docs/decisions.md`.
- Added `apps/server/test/auth.sessions.test.ts` (`A04`, `A08`/`A09`, `A11`–`A14`, `A23`, `A27`, `A28`, `A30`) and updated `apps/server/test/config.test.ts` — 13 passed.
- Deferred: none.

## M3.5 — T3.5.5 Throttling, auth events, and Pino redaction

- Added `apps/server/src/auth/throttle.ts` (`LoginThrottleService` with `(email, ip)` DB tracking, 5 failures / 15m lock, `429 TOO_MANY_ATTEMPTS` + `Retry-After`, reset on success).
- Added `apps/server/src/auth/events.ts` (`AuthEventLogger` for `_sys_auth_events`) and `apps/server/src/auth/login.ts` (`AuthLoginService` with constant-work dummy `scrypt` verification on unknown/inactive accounts and automatic rehash on login).
- Configured Fastify Pino `redact` in `apps/server/src/app.ts` to strip `authorization`, `cookie`, `set-cookie`, and `password`/`currentPassword`/`newPassword` fields.
- Added `apps/server/test/auth.throttle-events.test.ts` (`A05`, `A06`, `A07`, `A25`, `A29`) — 5 passed.
- Deferred: none.

## M3.5 — T3.5.6 Routes and CSRF

- Added `apps/server/src/auth/csrf.ts` (`createCsrfPreHandler`) enforcing `Origin === APP_ORIGIN` on cookie-authenticated mutations (`POST`, `PUT`, `PATCH`, `DELETE`), exempting `GET` and `Authorization: Bearer`.
- Added `apps/server/src/routes/auth.ts` (`/auth/login`, `/auth/logout`, `/auth/logout-all`, `/auth/me`, `/auth/change-password`) and `apps/server/src/routes/admin-users.ts` (`/admin/users`, `/admin/users/:id`, `/admin/users/:id/reset-password`).
- Wired CSRF and auth/admin routes into `apps/server/src/app.ts` and `apps/server/src/index.ts`.
- Logged CSRF decision in `docs/decisions.md`.
- Added HTTP integration tests `apps/server/test/auth.routes.test.ts` (`A03`, `A09`, `A10`, `A15`, `A16`, `A18`, `A20`, `A21`) — 6 passed.
- Deferred: none.

## M3.5 — T3.5.7 Integration and documentation

- Added `apps/server/test/auth.integration.test.ts` (`A26`) verifying real session UUID `createdBy` on Data API writes, DB `reader` role write denial, and DB `admin` role full access — 1 passed.
- Added "Authentication (M3.5)" section to `README.md` with endpoint table, cookie vs bearer guide, production checklist, and curl walkthrough.
- Deferred: none.

## M3.5 — T3.5.8 Gate suite, docs, and handover

- Added `apps/server/test/auth.gate.test.ts` with 30 individual named tests (`A01`–`A30`).
- Updated `apps/server/src/auth/sessions.ts` (`SESSION_TOKEN_PATTERN`) to reject short/malformed tokens before hitting the database.
- Updated `docs/deferred.md` moving M3.5 authentication to **Done**.
- Verified full local gate: `pnpm format && pnpm typecheck && pnpm lint && pnpm format:check && pnpm test && pnpm --filter web build && pnpm test:e2e` — 37 server test files (240 tests), web build, and Playwright E2E all passed under `TZ=Pacific/Auckland`.
- Deferred: see `docs/deferred.md` (Still deferred section).

## M3.6 — T3.6.0 Carry-overs and context files

- Confirmed reading `AGENTS.md`, `README.md`, `docs/decisions.md`, `docs/deferred.md`, and the last entries of `docs/progress.md`.
- Updated `docs/deferred.md` Done section with M3 Data API and per-model permissions items.
- Created `docs/PROJECT_STATE.md` with stack, repo layout, run/test commands, milestone status, the 9 architectural invariants, and roadmap.
- Added pointer to `docs/PROJECT_STATE.md` in `AGENTS.md`.
- Verified: `pnpm format && pnpm format:check`.
- Deferred: none.

## M3.6 — T3.6.1 Auth hardening

- Added `TRUST_PROXY` (default `false`), `SCRYPT_MAX_CONCURRENT` (default `4`), `SCRYPT_QUEUE_TIMEOUT_MS` (default `5000`), `LOGIN_IP_MAX_ATTEMPTS` (default `30`), and `LOGIN_IP_WINDOW_MINUTES` (default `1`) to `apps/server/src/config.ts`, `apps/server/src/app.ts`, and `apps/server/src/index.ts`.
- Added `PasswordHashLimiter` in `apps/server/src/auth/password.ts` returning `503 SERVER_BUSY` with `Retry-After` when queued past timeout.
- Added per-IP sliding-window rate limiting (`checkAndRecordIpAttempt`) to `LoginThrottleService` and `AuthLoginService`, preserving existing `(email, ip)` lockout behavior.
- Updated `README.md` Production Checklist with `TRUST_PROXY` and hardening limits.
- Added `apps/server/test/auth.hardening.test.ts` (`H01`–`H05`) and updated `apps/server/test/config.test.ts`.
- Verified: `pnpm typecheck && pnpm lint && pnpm format && pnpm format:check` and `vitest run test/auth.hardening.test.ts test/auth.gate.test.ts test/config.test.ts` (38/38 passed).
- Deferred: none.

## M3.6 — T3.6.2 Migration 006 and shared types

- Added `apps/server/src/db/migrations/006_multi_company.ts` (`_sys_companies` with `Main Company` / `MAIN` seed, `_sys_user_companies` with `idx_sys_user_companies_default` partial unique index and user backfill, `_sys_models.scope` defaulting pre-existing models to `shared` then dropping the default).
- Registered `006_multi_company` in `apps/server/src/db/migrate.ts` and updated `Database` types in `apps/server/src/db/client.ts`.
- Added `packages/shared/src/companies.ts` (`CompanyDto`, `UserCompanyMembershipDto`, Zod input schemas, `M36_ERROR_CODES`), updated `AuthUser` in `packages/shared/src/index.ts`, and added `ModelScope` / `scope` to `packages/shared/src/metadata.ts` and `apps/server/src/metadata/repository.ts`.
- Added `apps/server/test/company.migration006.test.ts` (`C06`, `C14`).
- Verified: `pnpm format && pnpm typecheck && pnpm lint && pnpm --filter server exec vitest run test/company.migration006.test.ts` and full test suite.
- Deferred: making `scope` required in `CreateModelInputSchema` (scheduled for `T3.6.4` alongside the mechanical existing-test updates).

## M3.6 — T3.6.3 Companies and memberships

- Added `CompanyService` in `apps/server/src/auth/companies.ts` (`listCompanies`, `createCompany`, `updateCompany` with `LAST_COMPANY` protection, `listUserCompanies`, `setUserCompanies`, `listDevUserCompanies`).
- Added `apps/server/src/routes/admin-companies.ts` (`GET`/`POST /admin/companies`, `PATCH /admin/companies/:id`, `PUT /admin/users/:id/companies`) with `company_created`, `company_updated`, `membership_changed` auth events.
- Updated `UserService.createUser` to assign the oldest active company as default when `companyIds` is omitted, or honor explicit `companyIds`/`defaultCompanyId`.
- Extended `GET /auth/me` to return `companies: [{ id, code, name, isDefault }]` and added `DEV_USERS.companies` support in `config.ts` and `auth/stub.ts`.
- Added `apps/server/test/company.admin.test.ts` (`C15`–`C20`, `C28`).
- Verified: `pnpm format && pnpm typecheck && pnpm lint && pnpm --filter server exec vitest run test/company.admin.test.ts`.
- Deferred: none.

## M3.6 — T3.6.4 Scope in the metadata engine (M1 side)

- Made `scope` required in `CreateModelInputSchema` (`packages/shared/src/metadata.ts`) and added `scope` (optional, for immutability check) to `DesiredModelUpdateSpecSchema` (`packages/shared/src/rebuild.ts`), plus `unique_scope_mismatch` to `DriftDiscrepancy`.
- Added `fkCompanyConstraintName` (`fkc_<modelId>`) and `ixCompanyIndexName` (`ixc_<modelId>`) in `apps/server/src/metadata/ids.ts`, and `SCOPE_IMMUTABLE` / `SHARED_REFERENCES_COMPANY_MODEL` (`400`) in `apps/server/src/metadata/errors.ts`.
- Updated `planCreateModel` (`ddl.ts`), `MetadataService.createModel` (`service.ts`), and `verifyModel` (`verify.ts`) for `company` scope (`company_id` NOT NULL, FK to `public._sys_companies`, index `ixc_`, composite `UNIQUE (company_id, col)`, and `SHARED_REFERENCES_COMPANY_MODEL` validation).
- Mechanical test updates (`scope: "shared"` and optional `companyId` in `seedRows`):
  - `apps/server/test/helpers/seed.ts`
  - `apps/server/test/auth.gate.test.ts`
  - `apps/server/test/auth.integration.test.ts`
  - `apps/server/test/company.migration006.test.ts`
  - `apps/server/test/data.gate.test.ts`
  - `apps/server/test/data.permissions.test.ts`
  - `apps/server/test/data.query.test.ts`
  - `apps/server/test/data.routes.test.ts`
  - `apps/server/test/data.runtime.test.ts`
  - `apps/server/test/data.service.test.ts`
  - `apps/server/test/metadata.conversions-preflight.test.ts`
  - `apps/server/test/metadata.create-model.test.ts`
  - `apps/server/test/metadata.ddl.test.ts`
  - `apps/server/test/metadata.executor.test.ts`
  - `apps/server/test/metadata.gate.test.ts`
  - `apps/server/test/metadata.migration003.test.ts`
  - `apps/server/test/metadata.model-ops.test.ts`
  - `apps/server/test/metadata.planner.test.ts`
  - `apps/server/test/metadata.rebuild.gate.test.ts`
  - `apps/server/test/metadata.routes.test.ts`
  - `apps/server/test/metadata.verify.test.ts`
- Added `apps/server/test/company.metadata.test.ts` (`C01`–`C04`, `C13`).
- Verified: `pnpm --filter server exec vitest run test/company.metadata.test.ts` and `pnpm test` (41 test files, 259 tests passed).
- Deferred: M2 `add_field` / `change_scope` rebuild parity (scheduled for `T3.6.5`).

## M3.6 — T3.6.5 M2 rebuild parity for company models

- Added `change_scope` diff op in `apps/server/src/metadata/rebuild/differ.ts` and `validatedSpec.scope` in `spec.ts`, mapped to a `blocked` step (`SCOPE_IMMUTABLE`) in `planner.ts` and `400 SCOPE_IMMUTABLE` in `executor.ts`.
- Enforced `SHARED_REFERENCES_COMPANY_MODEL` (`400`) in `planner.ts` (`add_field` and `change_relation`) and `executor.ts`.
- Updated `checkDuplicateValues` in `apps/server/src/metadata/rebuild/preflight.ts` to group by `(company_id, col)` for `company`-scoped models.
- Updated `planner.ts` (`add_field`, `change_type`, `change_unique`) to emit `UNIQUE ("company_id", "f_<id>")` for `company`-scoped models while leaving `shared` models and their plan hashes untouched.
- Added `apps/server/test/company.rebuild.test.ts` (`C04` M2 add_field, `C05`, `C07`–`C12`).
- Verified: `pnpm format && pnpm typecheck && pnpm lint && pnpm --filter server exec vitest run test/company.rebuild.test.ts test/metadata.rebuild.gate.test.ts`.
- Deferred: none.

## M3.6 — T3.6.6 Active company and isolation in the data engine

- Added `apps/server/src/data/scope.ts` (`applyCompanyScope` choke point) and `apps/server/src/data/company-context.ts` (`resolveActiveCompany` via `X-Company-Id` or default membership; admin does not bypass membership; identical `403 COMPANY_FORBIDDEN` for unknown or non-member).
- Extended `ModelRuntime` with `scope`, rejected `companyId`/`company_id` in `SYSTEM_FIELD_KEYS`, included `companyId` in serialized company-model records, and added M3.6 error codes to `apps/server/src/data/errors.ts`.
- Wired `applyCompanyScope`, cross-company relation validation (`400 INVALID_REFERENCE`), and company-scoped batched `expand` into `RecordService`, `QueryService`, and `apps/server/src/routes/data.ts`.
- Added `apps/server/test/company.isolation.test.ts` (`C21`–`C27`, `C29`–`C40`, including `C37` matrix and `C38` architecture test).
- Verified: `pnpm format && pnpm typecheck && pnpm lint && pnpm --filter server exec vitest run test/company.isolation.test.ts test/data.gate.test.ts`.
- Deferred: none.

## M3.6 — T3.6.7 Gate suite, docs, handover

- Added `apps/server/test/company.gate.test.ts` with individual named tests for `C01`–`C40` and `H01`–`H05` (45 scenarios).
- Added "Multi-company (M3.6)" section to `README.md` (`scope`, `X-Company-Id` curl walkthrough with two companies, per-company settings-model pattern, and honest isolation guarantees).
- Updated `docs/decisions.md`, `docs/deferred.md`, and `docs/PROJECT_STATE.md`.
- Verified full gate: `pnpm format && pnpm typecheck && pnpm lint && pnpm format:check && pnpm test && pnpm --filter web build && pnpm test:e2e`.
- Deferred: see `docs/deferred.md` (Still deferred section).

## M4.1 — T4.1.0 M3.6 carry-overs

- Reported M3.6 final commit SHA `6da5d3782d98d4756e25a636aef54e0f04f2911d` (`CI: awaiting owner confirmation`).
- Added `docs/m3.6-test-edit-audit.md` auditing all 21 pre-existing test files touched in M3.6 (`0` lines removed; zero assertions changed or removed).
- Updated `docs/PROJECT_STATE.md` (roadmap expanded to `M4.1`–`M4.4`, current test totals `331` tests in `44` server files + `1` shared + `1` E2E).
- Updated `docs/deferred.md` (no-membership UI limitation and i18n/RTL translation deferral) and `AGENTS.md` (M4.1+ frontend rules).
- Verified: `pnpm format && pnpm format:check` (331 tests in 44 server files, 1 in 1 shared, 1 E2E unchanged from M3.6).
- Deferred: see `docs/deferred.md`.

## M4.1 — T4.1.1 Backend runtime catalog and shared ERROR_CODES

- Added `packages/shared/src/errors.ts` (`ERROR_CODES`, `ErrorCode`) and `packages/shared/src/catalog.ts` (`CatalogResponseSchema` and DTO types), exported from `packages/shared/src/index.ts`.
- Added `CatalogService` (`apps/server/src/data/catalog.ts`) and `GET /catalog` (`apps/server/src/routes/catalog.ts`) registered in `apps/server/src/app.ts`: permission-filtered, active-only, strips internal IDs/physical names, emits strong `ETag` (`304` on `If-None-Match`), and executes `<= 4` DB queries regardless of model count.
- Added `apps/server/test/catalog.test.ts` (`K01`–`K11`).
- Verified: `pnpm format && pnpm typecheck && pnpm lint && pnpm --filter server exec vitest run test/catalog.test.ts` (11 tests in 1 file) and `pnpm test` (342 tests in 45 server files + 1 test in 1 shared file).
- Deferred: none.

## M4.1 — T4.1.2 Frontend tooling and conventions

- Installed M4.1 frontend dependencies (`react-router-dom`, `lucide-react`, `sonner`, `react-hook-form`, `@hookform/resolvers`, `i18next`, `react-i18next`, `zod`, `clsx`, `tailwind-merge`, `@radix-ui/react-dialog`, `@radix-ui/react-dropdown-menu`, `@radix-ui/react-slot`, `vitest`, `jsdom`, `@testing-library/react`, `@testing-library/jest-dom`, `@testing-library/user-event`, `eslint-plugin-react`, `@axe-core/playwright`) and logged each in `docs/decisions.md`.
- Configured `apps/web/vitest.config.ts`, `apps/web/package.json` (`"test": "vitest run"`), Vite dev proxy (`/auth`, `/data`, `/catalog`, `/meta`, `/admin`, `/health`, `/me`), `.env.example`, `playwright.config.ts`, and `.github/workflows/ci.yml` (`APP_ORIGIN`).
- Added ESLint `react/jsx-no-literals` and `no-restricted-globals` (`fetch` confined to `apps/web/src/lib/api/`), Tailwind v4 CSS design tokens (`apps/web/src/index.css`), shadcn/ui primitives (`src/components/ui/`), and `i18next` `dir` plumbing.
- Verified: `pnpm format && pnpm typecheck && pnpm lint && pnpm --filter web test && pnpm --filter web build` (and verified deliberately added JSX literal / stray `fetch` fail `pnpm lint` before reverting).
- Deferred: none.

## M4.1 — T4.1.3 API client and error model

- Added `apps/web/src/lib/errors/index.ts` (`ApiError`, `NetworkError`, `TimeoutError`, `NonJsonResponseError`, `ContractError`, exhaustive `ERROR_MESSAGE_KEYS`, and `getErrorMessage`).
- Added `apps/web/src/lib/query-keys.ts`, `apps/web/src/lib/api/client.ts` (same-origin, timeout, Zod boundary parsing, `X-Company-Id` on `/data` and `/catalog` only, coalesced `401` handling), `apps/web/src/lib/api/auth.ts`, and `apps/web/src/lib/api/catalog.ts` (`ETag` / `304` cache).
- Populated `apps/web/src/lib/i18n/en.json` with English strings for all `ERROR_CODES` and UI copy.
- Added `apps/web/src/test/api-errors.test.ts` (`W01`–`W03`, `W07`, `W08`, `W10`).
- Verified: `pnpm format && pnpm typecheck && pnpm lint && pnpm --filter web test` (7 tests in 2 web files).
- Deferred: none.

## M4.1 — T4.1.4 to T4.1.8 Auth, Company Switcher, App Shell, E2E Gate, and Docs

- Added shared state kit (`PageLoading`, `EmptyState`, `ErrorState`, `ForbiddenPage`, `NotFoundPage`, `AppErrorBoundary`) in `apps/web/src/components/state/`.
- Added auth flow (`AuthProvider`, `LoginPage`, `ChangePasswordDialog`) in `apps/web/src/features/auth/` and `apps/web/src/routes/login.tsx`, passing `skipUnauthorizedRedirect: true` on `changePasswordRequest` so wrong current password renders an inline error instead of redirecting.
- Added company context & switcher (`CompanyProvider`, `CompanySwitcher`, `NoCompanyAccessPage`, `CompanyRouteGuard`) under `/c/:companyCode/...`.
- Added catalog-driven `AppShell` (skip link, landmarks, responsive `<768px` drawer, user menu, `ETag`-aware `useCatalog`) and guarded placeholder routes (`/c/:companyCode/apps/:app/:model`, `/builder`, `/admin`).
- Fixed `admin-companies.ts` auth event `userId` for dev users (`request.isDevUser ? null : request.user?.id`) and Vite proxy `Accept: text/html` bypass for direct SPA navigation.
- Added `apps/web/src/test/m4-1.gate.test.tsx` (`W04`–`W06`, `W09`) and `apps/web/e2e/m4-1.gate.spec.ts` (`E01`–`E13` with `@axe-core/playwright`), and updated `apps/web/e2e/health.spec.ts` for the `/login` redirect.
- Documented `"Frontend (M4.1)"` in `README.md` and updated `docs/deferred.md` and `docs/PROJECT_STATE.md`.
- Verified full gate: `pnpm format && pnpm typecheck && pnpm lint && pnpm format:check && pnpm test && pnpm --filter web build && pnpm test:e2e` -> 342 server tests in 45 files, 1 shared test in 1 file, 11 web unit tests in 3 files, and 14 Playwright E2E tests in 2 files.
- Deferred: see `docs/deferred.md` (`M4.2`–`M4.4`, no-membership shared-only UI, Arabic/RTL QA, dark mode).

## M4.2 — T4.2.0 M4.1 carry-overs

- **Final M4.1 Commit SHA:** `2d6ab8850df298400e2fc805953319baa748fa22` (`CI: awaiting owner confirmation`).
- **Route collision fix (`X01`):** Renamed browser admin routes from `/admin` and `/admin/*` to `/settings` and `/settings/*` in `apps/web/src/app/router.tsx` and `apps/web/src/features/shell/AppShell.tsx`, removed the `Accept: text/html` proxy bypass in `apps/web/vite.config.ts`, added `overflow-y-auto` to the navigation drawer in `AppShell.tsx`, and added `X01: no browser route prefix equals an API route prefix` in `apps/web/src/test/m4-1.gate.test.tsx`.
- **Pre-existing M4.1 tests updated for `/admin` -> `/settings`:**
  - `apps/web/src/test/m4-1.gate.test.tsx` (`W06`):
    - `-  it("W06: route guards redirect unauthenticated to /login, show 403 for non-admin on /admin, and 404 for unknown company", async () => {`
    - `+  it("W06: route guards redirect unauthenticated to /login, show 403 for non-admin on /settings, and 404 for unknown company", async () => {`
    - `-    const r2 = createMemoryRouter(appRoutes, { initialEntries: ["/admin"] });`
    - `+    const r2 = createMemoryRouter(appRoutes, { initialEntries: ["/settings"] });`
  - `apps/web/e2e/m4-1.gate.spec.ts` (`E09`):
    - `-  test("E09: non-admin gets 403 on /admin and /builder while admin reaches placeholders", async ({`
    - `+  test("E09: non-admin gets 403 on /settings and /builder while admin reaches placeholders", async ({`
    - `-    await page.goto("/admin");` (2 occurrences)
    - `+    await page.goto("/settings");` (2 occurrences)
- **Dev-user audit ID sweep & regression test (`X02`):** Hardened `AuthEventLogger.record` (`apps/server/src/auth/events.ts`) and `apps/server/src/routes/auth.ts` (`/auth/logout`, `/auth/logout-all`, `/auth/change-password`) against non-UUID dev user IDs, and added `apps/server/test/dev-user-audit.test.ts` (`X02: company admin actions by a dev user write auth events without error`).
- **Updated `docs/PROJECT_STATE.md` & `docs/deferred.md`:** Added `companies.ts`, `catalog.ts`, `errors.ts` to the `packages/shared/src/` file list and updated the roadmap to `M4.2` (Record lists), `M4.3` (Record forms), `M4.4` (Builder UI), `M4.5` (Admin screens), `M4.6` (Self-hosting package).
- **Decisions logged:** Added disjoint browser/API route prefix decision to `docs/decisions.md`.
- **Verified:** `pnpm format && pnpm typecheck && pnpm lint && pnpm format:check && pnpm --filter @erp/server exec vitest run test/dev-user-audit.test.ts && pnpm --filter web test && pnpm test:e2e`.
- **Test totals:** 343 tests in 46 files (`apps/server`), 1 test in 1 file (`packages/shared`), 12 tests in 3 files (`apps/web` unit), 14 tests in 2 files (`apps/web` E2E).

## M4.2 — T4.2.1 Shared filter-operator contract

- Added `FILTER_OPERATORS_BY_FIELD_TYPE`, `SYSTEM_COLUMN_FILTER_OPERATORS`, `UI_FILTER_OPERATORS_BY_FIELD_TYPE`, `UI_SYSTEM_COLUMN_FILTER_OPERATORS`, `uiOperatorToApiOperator`, and `ListDataResponseSchema` in `packages/shared/src/data.ts`.
- Refactored `apps/server/src/data/field-runtime.ts` and `apps/server/src/data/filter.ts` (`SYSTEM_COLUMNS`) to derive allowed operators directly from `@erp/shared`.
- Added `apps/server/test/filter-contract.test.ts` verifying server and UI operator contract agreement while leaving `D15`–`D18` in `apps/server/test/data.filter.test.ts` unchanged.
- Logged decision in `docs/decisions.md`.
- **Verified:** `pnpm format && pnpm typecheck && pnpm lint && pnpm format:check && pnpm --filter @erp/server exec vitest run test/data.filter.test.ts test/filter-contract.test.ts`.
- **Test totals:** 344 tests in 47 files (`apps/server`), 1 test in 1 file (`packages/shared`), 12 tests in 3 files (`apps/web` unit), 14 tests in 2 files (`apps/web` E2E).

## M4.2 — T4.2.2 Formatting, display field, cell registry

- Configured `apps/web/vitest.config.ts` with `test.env.TZ = "Pacific/Auckland"` and verified it inside `V02`.
- Added `apps/web/src/features/records/format.ts` (`formatDecimalString`, `formatIntegerNumber`, `formatCalendarDate`, `formatDateTime`, `shortenId`).
- Added `apps/web/src/features/records/display-field.ts` (`getDisplayField`, `getRecordDisplayLabel`).
- Added `apps/web/src/features/records/cell-renderers.tsx` with exhaustive `CELL_RENDERERS: Record<FieldType, CellRenderer>`; verified compile-time exhaustiveness (`TS2741` when `many_to_one` was removed, then restored).
- Added `V01`, `V02`, `V03` to `apps/web/src/test/m4-2.gate.test.tsx`.
- Logged decision in `docs/decisions.md`.
- **Verified:** `pnpm format && pnpm typecheck && pnpm lint && pnpm format:check && pnpm --filter web test`.
- **Test totals:** 344 tests in 47 files (`apps/server`), 1 test in 1 file (`packages/shared`), 15 tests in 4 files (`apps/web` unit), 14 tests in 2 files (`apps/web` E2E).

## M4.2 — T4.2.3 List state: URL codec, AST builder, quick search

- Added `apps/web/src/features/records/list-state.ts` (`decodeListUrlState`, `encodeListUrlState`, `buildUiFilterAst`, `buildQuickSearchAst`, `buildCombinedFilterAst`, `toggleSortColumn`, `parseSortParam`, `validateAndNormalizeConditionValue`).
- Added `V04`, `V05`, `V06` to `apps/web/src/test/m4-2.gate.test.tsx` covering operator contract parity, AST compilation, URL round-trip, 10 hostile URL input cases, and 5-field quick search + filter combination.
- Logged decision in `docs/decisions.md`.
- **Verified:** `pnpm format && pnpm typecheck && pnpm lint && pnpm format:check && pnpm --filter web test`.
- **Test totals:** 344 tests in 47 files (`apps/server`), 1 test in 1 file (`packages/shared`), 18 tests in 4 files (`apps/web` unit), 14 tests in 2 files (`apps/web` E2E).

## M4.2 — T4.2.4 to T4.2.7 DataTable, Filter Bar, Column Chooser, E2E Gate Suite (L01–L15), and Docs

- Installed `@tanstack/react-table` (`^8`) in `apps/web` and logged the decision in `docs/decisions.md`.
- Added `apps/web/src/lib/api/data.ts` (`fetchRecordList` with `ListDataResponseSchema` boundary validation) and made `createdAt`/`updatedAt`/`createdBy`/`updatedBy` optional on `DataRecordSchema` when `fields` projection omits system columns.
- Added `apps/web/src/features/records/useRecordList.ts` (`keepPreviousData`, inline `FILTER_INVALID` handling retaining last good rows, and single-shot stale-catalog recovery).
- Added `apps/web/src/components/table/DataTable.tsx` (manual sorting up to 3 keys, non-sortable relation headers, `aria-sort`, skeleton loading on initial fetch, keyboard row activation with `Enter`, focusable `<768px` scroll region, and offset-accurate range summary).
- Added `apps/web/src/features/records/filter-editors.tsx` (exhaustive `FILTER_VALUE_EDITORS: Record<FieldType, FilterValueEditor>` including 20-result searchable `RelationRecordPicker`) and `apps/web/src/features/records/FilterBar.tsx` (quick search, filter builder, match all/any, removable chips, inline `FILTER_INVALID` alert).
- Added `apps/web/src/features/records/column-preferences.ts` and `apps/web/src/features/records/ColumnChooser.tsx` (per-user/per-model `localStorage` persistence, system columns, minimum 1 visible column guard, and silent pruning of removed fields).
- Replaced `ModelPlaceholderPage` on `/c/:companyCode/apps/:app/:model` with `RecordListPage` (`apps/web/src/routes/record-list.tsx`) and added `/c/:companyCode/apps/:app/:model/new` (`apps/web/src/routes/new-record-placeholder.tsx`).
- Added `apps/web/e2e/m4-2.gate.spec.ts` covering all 15 named E2E scenarios (`L01`–`L15`).
- Added `"List Views (M4.2)"` section to `README.md` and updated `docs/decisions.md`, `docs/deferred.md`, and `docs/PROJECT_STATE.md`.
- **Verified full gate:** `pnpm format && pnpm typecheck && pnpm lint && pnpm format:check && pnpm test && pnpm --filter web build && pnpm test:e2e`.
- **Test totals:** 344 tests in 47 files (`apps/server`), 1 test in 1 file (`packages/shared`), 18 tests in 4 files (`apps/web` unit), 29 tests in 3 files (`apps/web` E2E).

## M4.3 — T4.3.0 M4.2 carry-overs and branding

- **Final M4.2 Commit SHA:** `6550d70899d41cc0bff47fe27163cfc1066968df` — CI: awaiting owner confirmation.
- **M4.2 Playwright duration:** `45.4s` (29 tests in 3 files).
- **Single `API_PREFIXES` source of truth (`X01`, `X03`):** Created `packages/shared/src/routes.ts` exporting `API_PREFIXES` and `BRAND_NAME`. Updated `apps/web/vite.config.ts` and `apps/web/src/test/m4-1.gate.test.tsx` (`X01`) to consume `API_PREFIXES`. Added `onRoute` tracking (`getRegisteredRoutePrefixes`) in `apps/server/src/app.ts` and `apps/server/test/api-prefixes.test.ts` (`X03: every top-level route prefix registered by the server is in API_PREFIXES`). Verified `X03` failed on temporary `/fake-probe` route, then reverted.
- **Limited rename to Silver & Moon:** Updated root `package.json` (`"silver-moon"`), `apps/web/index.html`, `apps/web/src/lib/i18n/en.json` (`brand.name`), `apps/web/src/features/shell/AppShell.tsx`, `apps/web/src/routes/login.tsx`, `README.md` (with `## Status` trademark/licence reminder), and `docs/PROJECT_STATE.md`. No existing tests required edits for the rename.
- **Deferred items logged:** Added server blank-required-text rule, text widget variants, "save and new", and internal identifier renaming to `docs/deferred.md`; logged `T4.3.0` decisions in `docs/decisions.md`.
- **Verified:** `pnpm format && pnpm typecheck && pnpm lint && pnpm format:check && pnpm --filter @erp/server exec vitest run test/api-prefixes.test.ts && pnpm --filter web test`.
- **Test totals:** 345 tests in 48 files (`apps/server`), 1 test in 1 file (`packages/shared`), 18 tests in 4 files (`apps/web` unit), 29 tests in 3 files (`apps/web` E2E).

## M4.3 — T4.3.1 Shared validators

- Created `packages/shared/src/validators.ts` (`validateTextValue`, `validateSafeInteger`, `validateDecimalString`, `validateBooleanValue`, `validateCalendarDate`, `validateIsoDatetime`, `validateSelectOption`, `validateUuid`, `extractSelectOptions`) and exported from `packages/shared/src/index.ts`.
- Refactored `apps/server/src/data/field-runtime.ts` to delegate validation to `@erp/shared` and export `SERVER_VALIDATORS`.
- Added `V07` boundary tests in `apps/web/src/test/m4-3.gate.test.tsx` and the same-implementation identity assertion in `apps/server/test/filter-contract.test.ts` (`D03`–`D07` and `D25` untouched and green).
- Logged decision in `docs/decisions.md`.
- **Verified:** `pnpm format && pnpm typecheck && pnpm lint && pnpm format:check && pnpm --filter @erp/server exec vitest run test/filter-contract.test.ts test/data.field-runtime.test.ts test/data.gate.test.ts && pnpm --filter web test`.
- **Test totals:** 346 tests in 48 files (`apps/server`), 1 test in 1 file (`packages/shared`), 19 tests in 5 files (`apps/web` unit), 29 tests in 3 files (`apps/web` E2E).

## M4.3 — T4.3.2 Optimistic concurrency (server)

- Added `"RECORD_CHANGED"` to `ERROR_CODES` (`packages/shared/src/errors.ts`), HTTP `412` in `DATA_ERROR_STATUS` (`apps/server/src/data/errors.ts`), and `errors.RECORD_CHANGED` in `apps/web/src/lib/i18n/en.json`.
- Implemented `parseIfMatchHeader` and single-statement compare-and-set `If-Match` checks (via `applyCompanyScope`) plus monotonic `updated_at` in `apps/server/src/data/service.ts` and `apps/server/src/routes/data.ts`.
- Added `apps/server/test/data.concurrency.test.ts` (`R01`–`R06`).
- Updated `docs/deferred.md` (replaced optimistic concurrency with record history / audit trail) and logged decision in `docs/decisions.md`.
- **Verified:** `pnpm format && pnpm typecheck && pnpm lint && pnpm format:check && pnpm --filter @erp/server exec vitest run test/data.concurrency.test.ts test/company.isolation.test.ts test/data.gate.test.ts && pnpm --filter web test`.
- **Test totals:** 352 tests in 49 files (`apps/server`), 1 test in 1 file (`packages/shared`), 19 tests in 5 files (`apps/web` unit), 29 tests in 3 files (`apps/web` E2E).

## M4.3 — T4.3.3 Form logic (no UI yet)

- Added `apps/web/src/features/records/datetime.ts` (`utcIsoToLocalInput`, `localInputToUtcIso` with DST gap detection and first-occurrence ambiguous resolution).
- Added `apps/web/src/features/records/form-schema.ts` (`recordToFormValues`, `buildFormSchema`, `formValuesToCreatePayload`, `formValuesToPatchPayload`).
- Added `apps/web/src/features/records/form-errors.ts` (`mapServerErrorToForm`).
- Added M4.3 form/validation/dialog keys to `apps/web/src/lib/i18n/en.json`.
- Added `V08`–`V13` to `apps/web/src/test/m4-3.gate.test.tsx`.
- Logged decision in `docs/decisions.md`.
- **Verified:** `pnpm format && pnpm typecheck && pnpm lint && pnpm format:check && pnpm --filter web test`.
- **Test totals:** 352 tests in 49 files (`apps/server`), 1 test in 1 file (`packages/shared`), 25 tests in 5 files (`apps/web` unit), 29 tests in 3 files (`apps/web` E2E).

## M4.3 — T4.3.4–T4.3.6 Record forms UI, E2E gate, and docs

- Extended `apps/web/src/lib/api/data.ts` with `fetchRecord`, `createRecord`, `updateRecord`, and `deleteRecord` (`If-Match` header support).
- Created `apps/web/src/features/records/field-widgets.tsx` (`FIELD_WIDGETS: Record<FieldType, FieldWidget>`, verified compile-time `TS2741` exhaustiveness), `UnsavedChangesContext.tsx`, `SystemInfoPanel.tsx`, `RecordDialogs.tsx`, and `apps/web/src/routes/record-form.tsx`.
- Wired `/c/:companyCode/apps/:app/:model/new` and `/:id` in `apps/web/src/app/router.tsx`, `confirmLeave` into `CompanyContext.tsx` and `AuthContext.tsx`, and row activation navigation in `record-list.tsx` (updating `L13` in `apps/web/e2e/m4-2.gate.spec.ts`).
- Added `apps/web/e2e/m4-3.gate.spec.ts` (`F01`–`F19`), updated `README.md` (`"Record Forms (M4.3)"`), `docs/decisions.md`, and `docs/PROJECT_STATE.md`.
- **Verified:** `pnpm format && pnpm typecheck && pnpm lint && pnpm format:check && pnpm test && pnpm --filter web build && pnpm test:e2e`.
- **Test totals:** 352 tests in 49 files (`apps/server`), 1 test in 1 file (`packages/shared`), 25 tests in 5 files (`apps/web` unit), 48 tests in 4 files (`apps/web` E2E).

## M4.4a — T4.4.0 M4.3 carry-overs

- **Final M4.3 Commit SHA:** `b2070f71abc9a8f560835fd1d38a807d4b5d6314` — CI: awaiting owner confirmation.
- **Exact `L13` diff in `apps/web/e2e/m4-2.gate.spec.ts` (and justification):**
  ```diff
  -    await firstRow.focus();
  -    await page.keyboard.press("Enter");
  -    await expect(page.getByTestId("row-selected-notice")).toBeVisible();
  +    const recordId = await firstRow.getAttribute("data-record-id");
  +    await firstRow.focus();
  +    await page.keyboard.press("Enter");
  +    await expect(page).toHaveURL(new RegExp(`/c/MAIN/apps/${appApi}/product/${recordId}`));
  ```
  - _Justification:_ In M4.2, pressing `Enter` on a list row triggered a temporary placeholder banner (`row-selected-notice`). In M4.3, row activation navigates to `/c/:companyCode/apps/:app/:model/:id`; asserting the exact route URL with `recordId` is strictly stronger than checking a placeholder notice.
- **Documentation & Governance:**
  - Read `AGENTS.md`, `docs/PROJECT_STATE.md`, `docs/decisions.md`, `docs/deferred.md`, and the last 3 entries of `docs/progress.md`.
  - Updated Invariant 5 in `docs/PROJECT_STATE.md` (non-admin vs collapsed `"Technical details"` in admin builder) and split the roadmap into `M4.4a` and `M4.4b`.
  - Logged Invariant 5 clarification and M4.4a/M4.4b split in `docs/decisions.md`.
  - Moved M4.3 to Done in `docs/deferred.md` and recorded M4.4a out-of-scope items (existing-model field edits, drag-and-drop reordering, display field/default columns, translated server plan descriptions, app import/export, visual layout, `/settings`).
- **Acceptance:**
  - [x] First line has the M4.3 SHA and `L13` diff is shown and justified.
  - [x] Invariant 5 clarification logged and in `docs/PROJECT_STATE.md`.
- **Verified:** `pnpm format && pnpm format:check`.
- **Test totals:** 352 tests in 49 files (`apps/server`), 1 test in 1 file (`packages/shared`), 25 tests in 5 files (`apps/web` unit), 48 tests in 4 files (`apps/web` E2E).

## M4.4a — T4.4.1 Backend overview and DTO checks (`B01`–`B04`)

- Added `RESERVED_FIELD_NAMES`, `MetaOverviewResponseDto` (`OverviewAppDto`, `OverviewModelDto`), enriched `RelationDto` (`targetModelApiName`, `targetModelLabel`, `targetAppApiName`), enriched `ChangeLogEntryDto` (`summary`, `appliedByName`), and Zod response schemas in `packages/shared/src/metadata.ts` and `packages/shared/src/rebuild.ts`.
- Added `GET /meta/overview` (`apps/server/src/routes/meta.ts`, `getMetaOverview` in `apps/server/src/metadata/repository.ts`) executing 2 SQL queries (apps + active models with active-only `fieldCount`), enriched `getModelWithFields` and `listChangeLogsByModelId`, passed `appliedBy` in `createModel`, rejected archived relation targets (`targetModel.status !== "active"` -> `RELATION_TARGET_NOT_FOUND`) in `apps/server/src/metadata/service.ts`, and exposed `x-request-id` on error responses in `apps/server/src/app.ts`.
- Added `apps/server/test/meta.overview.test.ts` (`B01`–`B04`).
- **Acceptance:**
  - [x] `B01`–`B04` pass as named tests; no existing server test modified.
- **Verified:** `pnpm format && pnpm typecheck && pnpm lint && pnpm format:check && pnpm --filter @erp/server exec vitest run test/meta.overview.test.ts test/metadata.routes.test.ts test/metadata.gate.test.ts`.
- **Test totals:** 356 tests in 50 files (`apps/server`), 1 test in 1 file (`packages/shared`), 25 tests in 5 files (`apps/web` unit), 48 tests in 4 files (`apps/web` E2E).

## M4.4a — T4.4.2 Builder foundations (`G01`)

- Added `requestId` (`x-request-id`) extraction to `ApiError` (`apps/web/src/lib/errors/index.ts`, `apps/web/src/lib/api/client.ts`).
- Created `apps/web/src/lib/api/meta.ts` (Zod-parsed `/meta/*` client functions), added `queryKeys.meta.*` (`apps/web/src/lib/query-keys.ts`), and added `builder.*` i18n keys (`apps/web/src/lib/i18n/en.json`).
- Created `apps/web/src/features/builder/useMetaOverview.ts` and `BuilderShell.tsx` (skip link, brand header, Back to app link, user menu, responsive app sidebar), wired `/builder`, `/builder/apps/:app`, `/builder/apps/:app/new-model`, `/builder/apps/:app/models/:model`, and `/builder/*` under `<RequireAdmin />` in `apps/web/src/app/router.tsx`, and removed `builder-placeholder.tsx`.
- Added `apps/web/e2e/m4-4a.gate.spec.ts` (`G01`).
- **Acceptance:**
  - [x] `G01` and `E09` pass; `W07` and `fetch` confinement unit tests remain green.
- **Verified:** `pnpm format && pnpm typecheck && pnpm lint && pnpm format:check && pnpm --filter web test && pnpm --filter web exec playwright test e2e/m4-4a.gate.spec.ts e2e/m4-1.gate.spec.ts -g "G01|E09"`.
- **Test totals:** 356 tests in 50 files (`apps/server`), 1 test in 1 file (`packages/shared`), 25 tests in 5 files (`apps/web` unit), 49 tests in 5 files (`apps/web` E2E).

## M4.4a — T4.4.3 Pure builder logic (`V14`–`V19`)

- Added `slugifyApiName` (`apps/web/src/features/builder/slugify.ts`), `DraftField`/`DraftModel`/`validateDraftField`/`draftModelToCreateInput`/`modelToDesiredSpec`/`archiveModelDesiredSpec` (`apps/web/src/features/builder/draft.ts`), `buildPlanViewModel`/`canApplyPlan`/`resolveAcknowledgeLevel` (`apps/web/src/features/builder/plan-view-model.ts`), and `mapBuilderError` (`apps/web/src/features/builder/builder-errors.ts`).
- Added `apps/web/src/test/m4-4a.gate.test.tsx` (`V14`–`V19`).
- **Acceptance:**
  - [x] `V14`–`V19` pass as named unit tests under `TZ=Pacific/Auckland`.
- **Verified:** `pnpm format && pnpm typecheck && pnpm lint && pnpm format:check && pnpm --filter web test`.
- **Test totals:** 356 tests in 50 files (`apps/server`), 1 test in 1 file (`packages/shared`), 31 tests in 6 files (`apps/web` unit), 49 tests in 5 files (`apps/web` E2E).

## M4.4a — T4.4.4 Apps screens (`G02`, `G03`)

- Implemented `BuilderAppsPage` (`apps/web/src/routes/builder-apps.tsx`): lists apps with model counts, Create App dialog with `slugifyApiName`, manual-edit lock, Arabic-only guidance, and inline `APP_NAME_TAKEN` mapping.
- Implemented `BuilderModelsPage` (`apps/web/src/routes/builder-models.tsx`): lists active models with scope badge and field counts, and Rename App dialog invalidating overview + runtime catalog caches and navigating to the new `/builder/apps/:app` URL.
- Added `G02` and `G03` to `apps/web/e2e/m4-4a.gate.spec.ts`.
- **Acceptance:**
  - [x] `G02` and `G03` pass as named Playwright E2E tests.
- **Verified:** `pnpm format && pnpm typecheck && pnpm lint && pnpm format:check && pnpm --filter web exec playwright test e2e/m4-4a.gate.spec.ts`.
- **Test totals:** 356 tests in 50 files (`apps/server`), 1 test in 1 file (`packages/shared`), 31 tests in 6 files (`apps/web` unit), 51 tests in 5 files (`apps/web` E2E).

## M4.4a — T4.4.5 Field editor and create-model wizard (`G04`–`G10`)

- Created exhaustive `FIELD_CONFIG_EDITORS: Record<FieldType, FieldConfigEditorComponent>` (`apps/web/src/features/builder/field-config-editors.tsx`) and proved compile-time exhaustiveness (`TS2741` when `many_to_one` was temporarily removed, then restored).
- Created reusable `FieldEditorDialog` (`apps/web/src/features/builder/FieldEditorDialog.tsx`) and 3-step `CreateModelWizardPage` (`apps/web/src/routes/builder-new-model.tsx`) with scope guidance, immutability warning, shared-to-company prevention, keyboard Move up/down/remove, step heading focus, `UnsavedChangesContext` draft guard, and server error placement preserving the draft.
- Added `G04`–`G10` to `apps/web/e2e/m4-4a.gate.spec.ts`.
- **Acceptance:**
  - [x] `G04`–`G10` pass as named Playwright E2E tests; `FIELD_CONFIG_EDITORS` compile-time exhaustiveness verified.
- **Verified:** `pnpm format && pnpm typecheck && pnpm lint && pnpm format:check && pnpm --filter web exec playwright test e2e/m4-4a.gate.spec.ts`.
- **Test totals:** 356 tests in 50 files (`apps/server`), 1 test in 1 file (`packages/shared`), 31 tests in 6 files (`apps/web` unit), 58 tests in 5 files (`apps/web` E2E).

## M4.4a — T4.4.6 Model structure page (`G11`–`G13`)

- Implemented `BuilderModelDetailPage` (`apps/web/src/routes/builder-model-detail.tsx`): read-only structure table with relation links, plain-language Integrity check (`GET /meta/models/:id/verify`, no repair button), Change log panel (`GET /meta/models/:id/changes`), and "Open in app" link.
- Sanitized creation/change-log step summaries in `apps/server/src/metadata/service.ts` and `apps/server/src/metadata/repository.ts` so zero physical identifiers (`a_`, `m_`, `f_`) appear on the model page; added `common.yes`/`common.no` and `builder.modelDetail.integrityKinds.*` in `apps/web/src/lib/i18n/en.json`.
- Added `G11`–`G13` to `apps/web/e2e/m4-4a.gate.spec.ts`.
- **Acceptance:**
  - [x] `G11`–`G13` pass as named Playwright E2E tests.
- **Verified:** `pnpm --filter web exec playwright test e2e/m4-4a.gate.spec.ts`.
- **Test totals:** 356 tests in 50 files (`apps/server`), 1 test in 1 file (`packages/shared`), 31 tests in 6 files (`apps/web` unit), 61 tests in 5 files (`apps/web` E2E).

## M4.4a — T4.4.7 Plan review, rename, archive (`G14`–`G18`)

- Created reusable `PlanReviewDialog` (`apps/web/src/features/builder/PlanReviewDialog.tsx`): agnostic of rename/archive specifics (takes `modelId`, `modelApiName`, `desiredSpec`, `title`, `onApplied`), renders class badges with text + icon, ordered steps, warnings, preflight samples with Copy button, collapsed `"Technical details (SQL)"`, class-driven acknowledgement controls, and handles `PLAN_STALE`, `LOCK_TIMEOUT`/`STATEMENT_TIMEOUT`, and `POST_APPLY_DRIFT` (`x-request-id`).
- Wired Rename and Archive flows on `BuilderModelDetailPage` (`apps/web/src/routes/builder-model-detail.tsx`) using `modelToDesiredSpec` and `archiveModelDesiredSpec`.
- Added `G14`–`G18` to `apps/web/e2e/m4-4a.gate.spec.ts`.
- **Acceptance:**
  - [x] `G14`–`G18` pass as named Playwright E2E tests; `PlanReviewDialog` has zero rename/archive-specific logic.
- **Verified:** `pnpm format && pnpm typecheck && pnpm lint && pnpm format:check && pnpm --filter web exec playwright test e2e/m4-4a.gate.spec.ts`.
- **Test totals:** 356 tests in 50 files (`apps/server`), 1 test in 1 file (`packages/shared`), 31 tests in 6 files (`apps/web` unit), 66 tests in 5 files (`apps/web` E2E).

## M4.4a — T4.4.8 Accessibility, runtime sync, gate, and documentation (`G19`, `G20`)

- Added `G19` (`@axe-core/playwright` audits across apps, models, all 3 wizard steps, model page, and plan dialog, step heading focus, `Esc` dialog close, and `375px` responsive layout with zero horizontal overflow) and `G20` (runtime nav, list, and form sync without page reload) to `apps/web/e2e/m4-4a.gate.spec.ts`.
- Added `"## Builder (M4.4a)"` section to `README.md` (screens, scope guidance, API-name rules, plan review & acknowledgements).
- Updated `docs/PROJECT_STATE.md` (layout, `M4.4a | Done`, roadmap, and current test totals).
- **Acceptance:**
  - [x] `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test && pnpm --filter web build && pnpm test:e2e` all pass; all 30 named scenarios (`B01`–`B04`, `V14`–`V19`, `G01`–`G20`) pass with zero earlier test edits.
- **Verified:** `pnpm format && pnpm typecheck && pnpm lint && pnpm format:check && pnpm test && pnpm --filter web build && pnpm test:e2e`.
- **Test totals:** 356 tests in 50 files (`apps/server`), 1 test in 1 file (`packages/shared`), 31 tests in 6 files (`apps/web` unit), 68 tests in 5 files (`apps/web` E2E).

## M4.4b — T4.4b.0 M4.4a carry-overs and security hardening (`P01`–`P07`)

- **Final M4.4a Commit SHA:** `f16165b7a147c27b827c92954631abd765ee0693` — CI: awaiting owner confirmation.
- **Backfilled M4.4a decisions & roadmap:** Logged the 5 missing M4.4a decisions in `docs/decisions.md` (archived relation target guard, `x-request-id` / `ApiError.requestId`, sanitized change-log summaries, `FIELD_CONFIG_EDITORS`, and `PlanReviewDialog` contract) plus `T4.4b.0` security decisions; updated `docs/PROJECT_STATE.md` and `docs/deferred.md` roadmap (`M4.4b`, `M4.4c`, `M4.5`, `M4.6`).
- **Security hardening (`P01`–`P07`):**
  - Exported `TEST_DEV_TOKEN` and `FORBIDDEN_DEV_TOKENS` from `packages/shared/src/routes.ts`.
  - Updated `.env.example` (`ENABLE_DEV_AUTH=false`, `HOST=127.0.0.1`, placeholder `DEV_API_TOKEN`) and `docker-compose.yml` (`127.0.0.1:${POSTGRES_PORT:-5432}:5432`).
  - Hardened `apps/server/src/config.ts`, `index.ts`, and `app.ts` (`HOST` default `127.0.0.1`, `DEV_AUTH_ALLOW_REMOTE` rejected in production, `DEV_API_TOKEN` >= 24 chars & rejecting published tokens, no default outside `NODE_ENV=test`).
  - Added `assertPhysicalIdentifier` in `apps/server/src/data/runtime.ts` (`ModelRuntimeCache.loadAndCache`).
  - Added `"## Security Defaults"` section to `README.md` and `apps/server/test/security.hardening.test.ts` (`P01`–`P07`).
- **Exact token-constant diffs in existing test files:**
  - `apps/server/test/auth.sessions.test.ts`: replaced `"dev-secret-token"` with `TEST_DEV_TOKEN`.
  - `apps/server/test/config.test.ts`: updated expected defaults (`HOST: "127.0.0.1"`, `DEV_API_TOKEN: undefined`, `DEV_AUTH_ALLOW_REMOTE: false`).
  - `apps/web/playwright.config.ts`: added `DEV_API_TOKEN: TEST_DEV_TOKEN` to `webServer[0].env`.
  - `apps/web/e2e/m4-1.gate.spec.ts`, `m4-2.gate.spec.ts`, `m4-3.gate.spec.ts`, `m4-4a.gate.spec.ts`: replaced `"Bearer dev-secret-token"` with `` `Bearer ${TEST_DEV_TOKEN}` ``.
- **Acceptance:**
  - [x] `P01`–`P07` pass as named tests; copying `.env.example` unchanged with `NODE_ENV` unset keeps dev auth disabled.
- **Verified:** `pnpm format && pnpm typecheck && pnpm lint && pnpm format:check && pnpm --filter @erp/server exec vitest run test/security.hardening.test.ts test/config.test.ts test/auth.sessions.test.ts`.
- **Test totals:** 363 tests in 51 files (`apps/server`), 1 test in 1 file (`packages/shared`), 31 tests in 6 files (`apps/web` unit), 68 tests in 5 files (`apps/web` E2E).

## M4.4b — T4.4b.1 Shared contracts and planner codes (`N01`–`N04`)

- Exported `FIELD_CONVERSIONS`, `PLAN_BLOCKED_CODES`, `PlanBlockedCodeSchema`, `PlanBlockedCode`, and `PlanStep.blockedCode` in `packages/shared/src/rebuild.ts`.
- Exported `getRegisteredConversionPairs` in `apps/server/src/metadata/rebuild/conversions.ts` and populated `blockedCode` on all 12 blocked sites in `apps/server/src/metadata/rebuild/planner.ts` without touching `computePlanHash`.
- Added `apps/server/test/rebuild.contracts.test.ts` (`N01`–`N04`).
- Logged decision in `docs/decisions.md`.
- **Acceptance:**
  - [x] `N01`–`N04` pass as named tests; `metadata.rebuild.gate.test.ts` (all S-suite hash tests) passes unchanged.
- **Verified:** `pnpm format && pnpm typecheck && pnpm lint && pnpm format:check && pnpm --filter @erp/server exec vitest run test/rebuild.contracts.test.ts test/metadata.rebuild.gate.test.ts`.
- **Test totals:** 367 tests in 52 files (`apps/server`), 1 test in 1 file (`packages/shared`), 31 tests in 6 files (`apps/web` unit), 68 tests in 5 files (`apps/web` E2E).

## M4.4b — T4.4b.2 Pure edit logic, rebase, and remedy mapping (`V20`–`V26`)

- Created `apps/web/src/features/builder/edit-operations.ts` (`EditOperation`, `applyOperations`, `draftToDesiredSpec`, `summarizeOperations`, `getAllowedConversionTargets`, `validateExistingSelectOptions`, `validateBackfillValue`, `fieldDtoToDraftField`).
- Created `apps/web/src/features/builder/rebase.ts` (`rebaseOperations`, `RebaseConflict`, `RebaseResult`).
- Created `apps/web/src/features/builder/remedies.ts` (`BLOCKED_REMEDIES: Record<PlanBlockedCode, RemedyDescriptor>` — compile-time exhaustive across all `PlanBlockedCode` values).
- Created `apps/web/src/test/m4-4b.gate.test.tsx` (`V20`–`V26`, run under `TZ=Pacific/Auckland`).
- Logged `T4.4b.2` decisions in `docs/decisions.md`.
- **Acceptance:**
  - [x] `V20`–`V26` pass as named tests under `TZ=Pacific/Auckland`; `BLOCKED_REMEDIES` exhaustiveness verified at compile time.
- **Verified:** `pnpm format && pnpm typecheck && pnpm lint && pnpm format:check && TZ=Pacific/Auckland pnpm --filter web test`.
- **Test totals:** 367 tests in 52 files (`apps/server`), 1 test in 1 file (`packages/shared`), 38 tests in 7 files (`apps/web` unit), 68 tests in 5 files (`apps/web` E2E).

## M4.4b — T4.4b.3 Edit mode and field editing (`J01`, `J04`, `J05`, `J09`)

- Extended `apps/web/src/features/builder/field-config-editors.tsx` with `lockedSelectValues` to lock existing select option values and disable removing existing options while allowing relabel, reorder, and adding new options.
- Extended `apps/web/src/features/builder/FieldEditorDialog.tsx` with `mode="edit_existing"` + `originalField`: shows `apiName` break warning when editing an existing field's API name, disables unsupported type conversions via `getAllowedConversionTargets` with explanation, and validates existing select options via `validateExistingSelectOptions`.
- Updated `apps/web/src/routes/builder-model-detail.tsx` with **Edit structure** mode, operation state (`add_field`, `edit_field`, `remove_field`, `reorder`), **Pending changes bar** (counts, Discard all, Review changes, per-change Undo), struck-through pending-removal rows with archive explanation & Undo, Move up / Move down buttons, disabled Rename/Archive while editing, and `UnsavedChangesContext` + `useBlocker` / `beforeunload` leave guard.
- Added `builder.fieldEditor.*`, `builder.editMode.*`, `builder.remedies.*`, and `builder.rebase.*` keys to `apps/web/src/lib/i18n/en.json`.
- Created `apps/web/e2e/m4-4b.gate.spec.ts` (`J01`, `J04`, `J05`, `J09`).
- **Acceptance:**
  - [x] `J01`, `J04`, `J05`, `J09` pass as named Playwright E2E tests; `typecheck`, `lint`, and `format:check` pass.
- **Verified:** `pnpm format && pnpm typecheck && pnpm lint && pnpm format:check && pnpm --filter web exec playwright test e2e/m4-4b.gate.spec.ts`.
- **Test totals:** 367 tests in 52 files (`apps/server`), 1 test in 1 file (`packages/shared`), 38 tests in 7 files (`apps/web` unit), 72 tests in 6 files (`apps/web` E2E — 4 new in `m4-4b.gate.spec.ts`).

## M4.4b — T4.4b.4 Plan review loop and blocked-step remedies (`J02`, `J03`, `J06`–`J08`, `J10`–`J14`)

- Created `apps/web/src/features/builder/BlockedRemedyPanel.tsx` mapping `PlanBlockedCode` via `BLOCKED_REMEDIES` to remedy guidance, type-aware `"Value for existing records"` backfill inputs validated via `validateBackfillValue`, and `"Undo this change"`.
- Extended `apps/web/src/features/builder/PlanReviewDialog.tsx` with optional `modelScope` (showing `"Includes records of all companies"` notice for `company` scope), `draftFields`, `onBackfillChange`, `onUndoStep`, `onPlanStale`, and debounced auto-replan on `desiredSpec` updates.
- Wired live `editDesiredSpec`, `handleBackfillChange`, and `handleUndoStepByFieldKey` in `apps/web/src/routes/builder-model-detail.tsx`.
- Added `J02`, `J03`, `J06`–`J08`, `J10`–`J14` to `apps/web/e2e/m4-4b.gate.spec.ts`.
- **Acceptance:**
  - [x] `J01`–`J14` pass as named Playwright E2E tests; `typecheck`, `lint`, and `format:check` pass.
- **Verified:** `pnpm format && pnpm typecheck && pnpm lint && pnpm format:check && pnpm --filter web exec playwright test e2e/m4-4b.gate.spec.ts`.
- **Test totals:** 367 tests in 52 files (`apps/server`), 1 test in 1 file (`packages/shared`), 38 tests in 7 files (`apps/web` unit), 82 tests in 6 files (`apps/web` E2E — 14 in `m4-4b.gate.spec.ts`).

## M4.4b — T4.4b.5 Conflicts, errors, and company-scoped pre-flight (`J15`–`J17`)

- Added stale-revision / `PLAN_STALE` conflict detection (`model-conflict-banner`), **"Reload latest and re-apply my changes"** (`rebaseOperations`), and conflict/dropped-reorder reporting (`rebase-conflicts-list`) to `apps/web/src/routes/builder-model-detail.tsx`.
- Added `J15` (two-admin collision + rebase), `J16` (company-scoped model pre-flight across companies + scope notice), and `J17` (`LOCK_TIMEOUT` with Retry + `POST_APPLY_DRIFT` with `requestId` and no Retry) to `apps/web/e2e/m4-4b.gate.spec.ts`.
- **Acceptance:**
  - [x] `J01`–`J17` pass as named Playwright E2E tests; `typecheck`, `lint`, and `format:check` pass.
- **Verified:** `pnpm format && pnpm typecheck && pnpm lint && pnpm format:check && pnpm --filter web exec playwright test e2e/m4-4b.gate.spec.ts`.
- **Test totals:** 367 tests in 52 files (`apps/server`), 1 test in 1 file (`packages/shared`), 38 tests in 7 files (`apps/web` unit), 85 tests in 6 files (`apps/web` E2E — 17 in `m4-4b.gate.spec.ts`).

## M4.4b — T4.4b.6 Accessibility, full verification gate, and docs (`J18`)

- Added `J18` (`@axe-core/playwright` zero violations across edit mode, existing-field editor, and plan review with blocked remedies; keyboard-only edit flow; `375px` mobile layout with zero horizontal overflow) to `apps/web/e2e/m4-4b.gate.spec.ts`.
- Fixed `apps/server/scripts/admin-create.ts` (`loadLocalEnvFile` skips `.env` when `NODE_ENV === "test"` so `auth.users.test.ts` / `auth.gate.test.ts` remain hermetic regardless of local `.env`).
- Disambiguated `m4-4a.gate.spec.ts` `G03` heading locator (`{ name: "Note", exact: true }`) to avoid strict-mode collision with `"No Note records yet"`.
- Added `"## Evolving Models (M4.4b)"` to `README.md` and updated `docs/PROJECT_STATE.md` (`M4.4b | Done`, roadmap, and test totals).
- **Acceptance:**
  - [x] All 7 carry-overs (`P01`–`P07`) and 29 M4.4b scenarios (`N01`–`N04`, `V20`–`V26`, `J01`–`J18`) pass; full verification gate passes cleanly.
- **Verified:** `pnpm format && pnpm typecheck && pnpm lint && pnpm format:check && pnpm test && TZ=Pacific/Auckland pnpm --filter web test && pnpm --filter web build && pnpm test:e2e`.
- **Test totals:** 367 tests in 52 files (`apps/server`), 1 test in 1 file (`packages/shared`), 38 tests in 7 files (`apps/web` unit), 86 tests in 6 files (`apps/web` E2E — 1.1m).

## M4.4c — T4.4c.0 M4.4b carry-overs and test hermeticity

Final M4.4b Commit SHA: `85ff5e79df35dccc10b52a6546f259a0f01c712c` — CI: awaiting owner confirmation.

- **Context recovery verified:** Read `AGENTS.md`, `docs/PROJECT_STATE.md`, `docs/decisions.md`, `docs/deferred.md`, and the last 3 entries of `docs/progress.md`.
- **Backfilled M4.4b decisions (`docs/decisions.md`):** Logged `lockedSelectValues`, optional `modelScope` + `"Includes records of all companies"` notice in `PlanReviewDialog`, 250ms debounced auto-replan in `PlanReviewDialog`, `admin-create.ts` skipping `.env` when `NODE_ENV=test`, and `G03` exact-heading locator disambiguation.
- **Exact `G03` diff & isolation audit:**
  - `G03` diff in `apps/web/e2e/m4-4a.gate.spec.ts:155`:
    ```diff
    -    await expect(page.getByRole("heading", { name: "Note" })).toBeVisible();
    +    await expect(page.getByRole("heading", { name: "Note", exact: true })).toBeVisible();
    ```
    Root cause was **not** cross-spec DB leakage: `G03` creates an empty `"Note"` model, and once `GET /data/${newApi}/note` resolves, `RecordList` renders both `<h1>Note</h1>` and `<h2>No Note records yet</h2>`, colliding on non-exact `getByRole("heading", { name: "Note" })`.
  - Audited all 6 specs (`health.spec.ts`, `m4-1`–`m4-4b`): each uses unique `runTag`-prefixed users (`e2e-*`, `m42-*`, `m43-*`, `m44a-*`, `m44b-*`), branch codes, and app `apiName`s (`e2e_app_*`, `inv_*`, `m43_app_*`, `e2e_app_<tag>`, `m44b_app_*`).
- **Hostile `.env` hermeticity test:** Temporarily replaced `.env` with `PORT=1`, `ENABLE_DEV_AUTH=false`, `DATABASE_URL=postgresql://bad:bad@127.0.0.1:1/bad_db`, `DEV_API_TOKEN=weak`, `APP_ORIGIN=http://bad.invalid`, `SCRYPT_N=16` and ran `pnpm test` — all tests passed with zero edits (`apps/server`: 367 in 52 files; `packages/shared`: 1 in 1 file; `apps/web` unit: 38 in 7 files), then restored `.env`.
- **Flaky-test visibility & `--repeat-each=2` fixes:**
  - Enabled `failOnFlakyTests: Boolean(process.env.CI)` in `apps/web/playwright.config.ts`, updated CI E2E command to `pnpm --filter web exec playwright test --fail-on-flaky-tests`, and aligned `.github/workflows/ci.yml` `DEV_API_TOKEN` to `test-only-dev-api-token-silver-and-moon-01`.
  - First `--repeat-each=2` run surfaced 3 real issues:
    1. `record-list.tsx`: unconditional `latestStateRef.current = decoded` during intermediate renders under rapid clicks could overwrite `latestStateRef.current` before React Router committed `searchParams` (`L03` flake). Fixed with `pendingSearchRef` in `apps/web/src/routes/record-list.tsx`.
    2. `apps/web/e2e/m4-1.gate.spec.ts` (`E05`/`E12`, same empty-state heading collision as `G03`):
       ```diff
       -    await expect(page.getByRole("heading", { name: "Invoice" })).toBeVisible();
       +    await expect(page.getByRole("heading", { name: "Invoice", exact: true })).toBeVisible();
       ```
       (3 identical heading assertions at lines 191, 204, 351.)
    3. `apps/web/e2e/m4-4a.gate.spec.ts` (`G20` line 1110, duplicate `"Synced Task"` link across repeat runs in shared DB):
       ```diff
       -    await expect(page.getByRole("link", { name: "Synced Task" })).toBeVisible();
       +    const syncedLink = page.locator(`a[href="/c/MAIN/apps/${appApi}/synced_task"]`);
       +    await expect(syncedLink).toBeVisible();
       +    await expect(syncedLink).toContainText("Synced Task");
       ```
  - Logged all fixes in `docs/decisions.md` and updated `docs/PROJECT_STATE.md` test IDs (`P01`–`P07`, `N01`–`N04`, `V20`–`V26`, `J01`–`J18`).
- **Acceptance:**
  - [x] M4.4b SHA reported; decisions backfilled; `G03` diff + spec isolation audit recorded; hostile `.env` passed; CI flaky visibility active; `--repeat-each=2` passed 172/172 (0 flaky).
- **Verified:** `pnpm format && pnpm typecheck && pnpm lint && pnpm format:check`, hostile `.env` `pnpm test`, and `pnpm --filter web exec playwright test --repeat-each=2 --fail-on-flaky-tests` (172 passed in 2.6m).
- **Test totals:** 367 tests in 52 files (`apps/server`), 1 test in 1 file (`packages/shared`), 38 tests in 7 files (`apps/web` unit), 86 tests in 6 files (`apps/web` E2E — 172/172 under `--repeat-each=2`).

## M4.4c — T4.4c.1 Migration 007, shared schemas, and settings endpoint (`Y01`–`Y04`)

- Added migration [`007_model_settings.ts`](file:///home/ahmed/Silver_and_Moon/apps/server/src/db/migrations/007_model_settings.ts) adding `_sys_models.settings jsonb NOT NULL DEFAULT '{}'::jsonb`, registered in `migrate.ts` and `SysModelsTable`.
- Added `MAX_DEFAULT_COLUMNS`, `ModelSettingsSchema`, `UpdateModelSettingsInputSchema`, optional `ModelDto.settings`, `ModelWithFieldsDtoSchema.settings`, `invalid_setting_reference` drift kind, and `"SETTINGS_INVALID"` in `packages/shared` (+ `errors.SETTINGS_INVALID` in `en.json` so `W07` passes).
- Extended `MetadataError` (`apps/server/src/metadata/errors.ts` and `app.ts`) with optional `details?: ErrorDetail[]`; updated `metadata/repository.ts` (`parseStoredSettings`) so `GET /meta/models/:id` always returns parsed `settings`.
- Implemented `updateModelSettings` (`apps/server/src/metadata/settings.ts`) and `PUT /meta/models/:modelId/settings` (`routes/meta.ts`) with `baseRevision` compare-and-set (`409 PLAN_STALE`), field-level validation (`400 SETTINGS_INVALID`), revision bump (`+1`), and plain-language `metadata_only` `_sys_change_log` entry.
- Added [`model-settings.gate.test.ts`](file:///home/ahmed/Silver_and_Moon/apps/server/test/model-settings.gate.test.ts) (`Y01`–`Y04`) and logged `T4.4c.1` decisions in `docs/decisions.md`.
- **Acceptance:**
  - [x] `Y01`–`Y04` pass as named tests; existing 52 server test files and `W07` pass unchanged.
- **Verified:** `pnpm format && pnpm typecheck && pnpm lint && pnpm format:check && pnpm --filter @erp/server test && TZ=Pacific/Auckland pnpm --filter web test`.
- **Test totals:** 371 tests in 53 files (`apps/server`), 1 test in 1 file (`packages/shared`), 38 tests in 7 files (`apps/web` unit), 86 tests in 6 files (`apps/web` E2E).

## M4.4c — T4.4c.2 Rebuild integration, drift verifier, and catalog exposure (`Y05`–`Y08`)

- Added `computeCleanedSettings` (`apps/server/src/metadata/settings.ts`) and wired it into `planModelChange` (Phase 6 `metadata_only` `op: "clear_setting"` steps with `sql: []` and plain descriptions; zero steps when no settings are affected so all S-suite hashes stay byte-for-byte unchanged) and `applyModelChange` (cleaning `_sys_models.settings` in the same transaction).
- Extended `verifyModel` (`apps/server/src/metadata/verify.ts`) to detect dangling or non-text setting references (`invalid_setting_reference`), plus added `builder.modelDetail.integrityKinds.invalid_setting_reference` in `en.json`.
- Extended `CatalogModelSchema` (`packages/shared/src/catalog.ts`) and `CatalogService.getCatalog` (`apps/server/src/data/catalog.ts`) to expose `displayField` and `defaultColumns` as API names (`null` when unset) within the existing <= 4 query budget and with zero internal IDs exposed.
- Extended [`model-settings.gate.test.ts`](file:///home/ahmed/Silver_and_Moon/apps/server/test/model-settings.gate.test.ts) with `/catalog` assertions in `Y01` and new named tests `Y05`–`Y08`.
- Logged `T4.4c.2` decisions in `docs/decisions.md`.
- **Acceptance:**
  - [x] `Y01`–`Y08` pass; S-suite (`metadata.rebuild.gate.test.ts`) and K-suite (`catalog.test.ts`) pass completely unchanged.
- **Verified:** `pnpm format && pnpm typecheck && pnpm lint && pnpm format:check && pnpm --filter @erp/server exec vitest run test/model-settings.gate.test.ts test/catalog.test.ts test/metadata.rebuild.gate.test.ts test/metadata.verify.test.ts` (22 passed in 4 files).
- **Test totals:** 375 tests in 53 files (`apps/server`), 1 test in 1 file (`packages/shared`), 38 tests in 7 files (`apps/web` unit), 86 tests in 6 files (`apps/web` E2E).

## M4.4c — T4.4c.3 Runtime behaviour, FilterBar/URL concurrency fix (`V27`–`V28`, `Q02`–`Q05`)

- Updated [`display-field.ts`](file:///home/ahmed/Silver_and_Moon/apps/web/src/features/records/display-field.ts) (`getAutomaticDisplayField` extracted; `getDisplayField` & `getRecordDisplayLabel` apply explicit `model.displayField` first and fall back gracefully to the automatic heuristic if absent or missing from the catalog, keeping `V03` intact).
- Updated [`column-preferences.ts`](file:///home/ahmed/Silver_and_Moon/apps/web/src/features/records/column-preferences.ts), [`record-list.tsx`](file:///home/ahmed/Silver_and_Moon/apps/web/src/routes/record-list.tsx), [`ColumnChooser.tsx`](file:///home/ahmed/Silver_and_Moon/apps/web/src/features/records/ColumnChooser.tsx), and [`en.json`](file:///home/ahmed/Silver_and_Moon/apps/web/src/lib/i18n/en.json) so runtime columns follow user `localStorage` > explicit `model.defaultColumns` (active user fields in configured order, bypassing automatic 8-column narrow cap) > automatic, and relabeled `reset-columns-btn` to `"Use model defaults"`.
- Fixed React 19 concurrent `startTransition` + `<StrictMode>` URL/filter races uncovered in `M4.2` (`L03`/`L04`) by moving `pendingSearchRef` clearing into `useLayoutEffect` in `record-list.tsx` and replacing `FilterBar`'s render-mutated `latestConditionsRef` with functional updaters on `onFilterChange` (`apps/web/src/features/records/FilterBar.tsx`), without modifying `e2e/m4-2.gate.spec.ts`.
- Added [`m4-4c.gate.test.tsx`](file:///home/ahmed/Silver_and_Moon/apps/web/src/test/m4-4c.gate.test.tsx) (`V27`–`V28`) and [`m4-4c.gate.spec.ts`](file:///home/ahmed/Silver_and_Moon/apps/web/e2e/m4-4c.gate.spec.ts) (`Q02`–`Q05`), and logged `T4.4c.3` decisions in `docs/decisions.md`.
- **Acceptance:**
  - [x] `V27`–`V28` and `Q02`–`Q05` pass; `V03` and all M4.2 unit/E2E tests pass unchanged (`38/38` under `--repeat-each=2 --fail-on-flaky-tests`).
- **Verified:** `pnpm format && pnpm typecheck && pnpm lint && pnpm format:check && TZ=Pacific/Auckland pnpm --filter web test` (40 passed in 8 files) and `pnpm --filter web exec playwright test e2e/m4-4c.gate.spec.ts e2e/m4-2.gate.spec.ts --repeat-each=2 --fail-on-flaky-tests` (38 passed in 1.3m, 0 flaky).
- **Test totals:** 375 tests in 53 files (`apps/server`), 1 test in 1 file (`packages/shared`), 40 tests in 8 files (`apps/web` unit), 90 tests in 7 files (`apps/web` E2E).

## M4.4c — T4.4c.4 Builder settings panel (`V29`–`V31`, `Q01`, `Q06`–`Q09`)

- Added `updateModelSettings` (`apps/web/src/lib/api/meta.ts`), pure form/validation/error helpers ([`model-settings.ts`](file:///home/ahmed/Silver_and_Moon/apps/web/src/features/builder/model-settings.ts)), `builder.settings.*` i18n keys (`apps/web/src/lib/i18n/en.json`), and [`ModelSettingsPanel.tsx`](file:///home/ahmed/Silver_and_Moon/apps/web/src/features/builder/ModelSettingsPanel.tsx), mounted on [`builder-model-detail.tsx`](file:///home/ahmed/Silver_and_Moon/apps/web/src/routes/builder-model-detail.tsx) below the field table with automatic `clear_setting` notices and Edit-structure pending-change lock.
- Added `V29`–`V31` to [`m4-4c.gate.test.tsx`](file:///home/ahmed/Silver_and_Moon/apps/web/src/test/m4-4c.gate.test.tsx) (`getAutomaticDisplayFieldPreview`, text-only display field filter, max 12 columns & move order, API-name/ID mapping, dirty detection, `PLAN_STALE`/`SETTINGS_INVALID` mapping, and `W07` check).
- Upgraded `Q02`–`Q05` to configure/reset settings through the Builder UI (`Q02` pure SPA round-trip) and added `Q01`, `Q06`–`Q09` (including server `SETTINGS_INVALID`, concurrent `PLAN_STALE` reload, rename preservation, and `clear_setting` archive cleanup + notice) to [`m4-4c.gate.spec.ts`](file:///home/ahmed/Silver_and_Moon/apps/web/e2e/m4-4c.gate.spec.ts).
- Logged `T4.4c.4` decisions in `docs/decisions.md`.
- **Acceptance:**
  - [x] `V29`–`V31` and `Q01`–`Q09` pass; `save-settings-btn` enforces dirty/valid guards and stale/error banners map cleanly.
- **Verified:** `pnpm format && pnpm typecheck && pnpm lint && pnpm format:check && TZ=Pacific/Auckland pnpm --filter web test` (43 passed in 8 files) and `pnpm --filter web exec playwright test e2e/m4-4c.gate.spec.ts` (9 passed in 39.2s).
- **Test totals:** 375 tests in 53 files (`apps/server`), 1 test in 1 file (`packages/shared`), 43 tests in 8 files (`apps/web` unit), 95 tests in 7 files (`apps/web` E2E).

## M4.4c — T4.4c.5 Accessibility, gate, docs, and release

- Added `Q10` (`@axe-core/playwright` zero violations on `model-settings-panel`, keyboard `Enter`/`Space` column reordering, and `375px` mobile layout with zero horizontal overflow) to [`m4-4c.gate.spec.ts`](file:///home/ahmed/Silver_and_Moon/apps/web/e2e/m4-4c.gate.spec.ts).
- Audited all 23 M4.4c scenarios across one gate file per layer ([`model-settings.gate.test.ts`](file:///home/ahmed/Silver_and_Moon/apps/server/test/model-settings.gate.test.ts) `Y01`–`Y08`, [`m4-4c.gate.test.tsx`](file:///home/ahmed/Silver_and_Moon/apps/web/src/test/m4-4c.gate.test.tsx) `V27`–`V31`, [`m4-4c.gate.spec.ts`](file:///home/ahmed/Silver_and_Moon/apps/web/e2e/m4-4c.gate.spec.ts) `Q01`–`Q10`), set `testTimeout: 15_000` in [`vitest.config.ts`](file:///home/ahmed/Silver_and_Moon/apps/server/vitest.config.ts) (logged in `docs/decisions.md`), and updated [`README.md`](file:///home/ahmed/Silver_and_Moon/README.md) (`## Model settings`), [`PROJECT_STATE.md`](file:///home/ahmed/Silver_and_Moon/docs/PROJECT_STATE.md), and [`deferred.md`](file:///home/ahmed/Silver_and_Moon/docs/deferred.md).
- **Acceptance:**
  - [x] Full workspace check, fresh Postgres reset, and `--fail-on-flaky-tests` Playwright E2E gate passed (`96 passed in 1.9m`, `0 flaky`).
- **Verified:** `pnpm format && pnpm typecheck && pnpm lint && pnpm format:check && pnpm test && TZ=Pacific/Auckland pnpm --filter web test && pnpm --filter web build && docker compose down -v && docker compose up -d --wait && pnpm --filter web exec playwright test --fail-on-flaky-tests`.
- **Test totals:** 375 tests in 53 files (`apps/server`), 1 test in 1 file (`packages/shared`), 43 tests in 8 files (`apps/web` unit), 96 tests in 7 files (`apps/web` E2E — passed in `1.9m`, `0 flaky`).

## M4.5a — T4.5.0 M4.4c carry-overs and roadmap split

M4.4c final commit SHA: `78e42fdebc27bff73a156e0c4e8f087bd0d06625` — CI: awaiting owner confirmation.

- Completed context recovery reads (`AGENTS.md`, `docs/PROJECT_STATE.md`, `docs/decisions.md`, `docs/deferred.md`, and the last 3 entries of `docs/progress.md`).
- Confirmed CI status: GitHub Actions workflow `.github/workflows/ci.yml` was updated in M4.4c (`DEV_API_TOKEN` aligned to `TEST_DEV_TOKEN`, `--fail-on-flaky-tests` enabled) and awaits owner confirmation of the GitHub run.
- Updated [`PROJECT_STATE.md`](file:///home/ahmed/Silver_and_Moon/docs/PROJECT_STATE.md) and [`deferred.md`](file:///home/ahmed/Silver_and_Moon/docs/deferred.md) with the `M4.5a` / `M4.5b` split.
- **Acceptance:**
  - [x] M4.4c SHA and CI confirmation note recorded on the first line; roadmap updated with `M4.5a` / `M4.5b`.
- **Verified:** Doc-only update; checked formatting via `pnpm format:check` in T4.5.1.
- **Test totals:** 375 tests in 53 files (`apps/server`), 1 test in 1 file (`packages/shared`), 43 tests in 8 files (`apps/web` unit), 96 tests in 7 files (`apps/web` E2E).

## M4.5a — T4.5.1 Shared Postgres test infrastructure

- Added Vitest `globalSetup` ([`global-setup.ts`](file:///home/ahmed/Silver_and_Moon/apps/server/test/helpers/global-setup.ts)) starting a single `postgres:17-alpine` container and pre-migrating `erp_test_template`, plus per-suite database helper [`pg.ts`](file:///home/ahmed/Silver_and_Moon/apps/server/test/helpers/pg.ts) (`createTestDatabase({ migrated })` with `55006` template-lock retry and `DROP DATABASE` teardown).
- Migrated all 42 server integration suites from per-file `PostgreSqlContainer` instances to `createTestDatabase()` (`{ migrated: false }` for the 5 raw migration suites), with **zero assertion changes**.
- Removed global `testTimeout: 15_000` from [`vitest.config.ts`](file:///home/ahmed/Silver_and_Moon/apps/server/vitest.config.ts) and added a per-test `15_000` timeout only on `A22` in [`auth.users.test.ts`](file:///home/ahmed/Silver_and_Moon/apps/server/test/auth.users.test.ts):
  ```diff
  -  });
  +  }, 15_000);
  ```
- **Duration before vs after (same machine):**
  - Before (42 containers): `56.86s` (with a `10s` container-startup `beforeAll` hook timeout on `api-prefixes.test.ts`; `60.19s` in M4.4c `T4.4c.5`).
  - After (1 shared container + template DB): Run 1 `14.28s`, Run 2 `12.52s` (~4.5× faster, 0 timeouts, 0 flakes).
- **Hostile `.env` hermeticity:** Passed `pnpm test` (`apps/server` `15.58s` 375/375, `apps/web` 43/43, `packages/shared` 1/1) with `PORT=1`, `ENABLE_DEV_AUTH=false`, bad `DATABASE_URL`, weak `DEV_API_TOKEN`, bad `APP_ORIGIN`, `SCRYPT_N=16`; `.env` restored.
- Logged `T4.5.1` decision in `docs/decisions.md`.
- **Acceptance:**
  - [x] Zero assertion edits; global `testTimeout` removed; `A22` has per-test timeout; duration before/after reported; hostile `.env` passes; 2 consecutive runs pass cleanly.
- **Verified:** `pnpm format && pnpm typecheck && pnpm lint && pnpm format:check`, two consecutive `pnpm --filter @erp/server test` runs (`14.28s`, `12.52s`), and hostile `.env` `pnpm test`.
- **Test totals:** 375 tests in 53 files (`apps/server`), 1 test in 1 file (`packages/shared`), 43 tests in 8 files (`apps/web` unit), 96 tests in 7 files (`apps/web` E2E).

## T4.5.2 — Shared Admin DTOs & Backend Additions (U01–U05) — 2026-11-26

**Built:**

- Created `packages/shared/src/admin.ts` with shared Zod schemas and constants for M4.5a (`PASSWORD_MIN_LENGTH`, `PASSWORD_MAX_LENGTH`, `ADMIN_LIST_DEFAULT_LIMIT`, `ADMIN_LIST_MAX_LIMIT`, `AdminPageMetaSchema`, `AdminUserCompanySchema`, `AdminUserDtoSchema`, `AdminUserListResponseSchema`, `AdminUserDetailResponseSchema`, `AdminCompanyDtoSchema`, `AdminCompanyListResponseSchema`, `AdminCompanyDetailResponseSchema`, `CompanyMemberDtoSchema`, `CompanyMemberListResponseSchema`, `AdminCreateUserInputSchema`, `AdminUpdateUserInputSchema`, `AdminResetPasswordInputSchema`, `AdminUserCompaniesResponseSchema`, `AdminResetPasswordResponseSchema`) and re-exported them from `packages/shared/src/index.ts`.
- Extended `CompanyDto` in `packages/shared/src/companies.ts` with optional `memberCount?: number`.
- Extended `AuthError` (`apps/server/src/auth/errors.ts`, `apps/server/src/app.ts`) to support `"VALIDATION_FAILED"` (`400`) with optional `details?: ErrorDetail[]`.
- Added `apps/server/src/auth/admin-query.ts` (`parseAdminPagingQuery`, `parseAdminUsersQuery`, `escapeLikePattern`).
- Added `UserService.listAdminUsers()` and `UserService.getAdminUserById()` (`apps/server/src/auth/users.ts`) and wired `GET /admin/users` and `GET /admin/users/:id` in `apps/server/src/routes/admin-users.ts` (search with escaped `%`/`_`, `isActive` filter, offset paging with `COUNT(*) OVER()`, `hasMore`, `total`, stable `ORDER BY lower(display_name), id`, bounded <= 3 queries, zero secrets).
- Extended `CompanyService.listCompanies()` to include `memberCount` in a single query, added `CompanyService.listCompanyMembers()` (`apps/server/src/auth/companies.ts`), and wired `GET /admin/companies/:id/members` in `apps/server/src/routes/admin-companies.ts` (404 `COMPANY_NOT_FOUND`, bounded <= 3 queries).
- Added `apps/server/test/admin.users-companies.gate.test.ts` covering `U01`–`U05`.

**Tested:**

- `pnpm format && pnpm typecheck && pnpm lint && pnpm format:check && pnpm --filter @erp/server test` — all passed (`54 passed (54)` files, `380 passed (380)` tests in `15.11s`).

**Acceptance checklist:**

- [x] `U01`: `GET /admin/users` search, `isActive`, paging, stable order, bounded queries (`<= 3`), zero secrets, 401/403 auth.
- [x] `U02`: `GET /admin/users/:id` returns full detail with roles & companies, `404 USER_NOT_FOUND`, zero secrets.
- [x] `U03`: Invalid query params (`limit=999`, `offset=-1`, `isActive=maybe`, etc.) return `400 VALIDATION_FAILED` with structured `details`.
- [x] `U04`: `GET /admin/companies` returns accurate `memberCount` in a single query (verified after adding/removing users).
- [x] `U05`: `GET /admin/companies/:id/members` returns paged read-only members, `404 COMPANY_NOT_FOUND`, bounded queries (`<= 3`), zero secrets.

**Deferred / noticed:** None.

**Decisions made:** (also added to decisions.md? yes — `T4.5.2` decisions logged in `docs/decisions.md`.)

**Open questions for CTO:** None.

**Test totals:** server `380 tests in 54 files`, shared `1 tests in 1 files`, web unit `43 tests in 8 files`, web E2E `96 tests in 6 files`.

## T4.5.3 — Pure Admin Frontend Logic & i18n (V32–V36) — 2026-11-26

**Built:**

- Created `apps/web/src/features/settings/password-generator.ts` (`generateSecurePassword`, `uniformRandomIndex` using `crypto.getRandomValues` + uint32 rejection sampling, excluding `0 O o 1 l I`, default length 20, guaranteed all 4 classes, Fisher-Yates shuffle, never equal to email, never calls `Math.random`).
- Created `apps/web/src/features/settings/user-form.ts` (role normalization & `RoleNameSchema` validation, role suggestion merging from `/meta/permissions` + loaded users, company/default-company validation, create/patch payload builders, per-section dirty detection).
- Created `apps/web/src/features/settings/admin-errors.ts` (`mapAdminError` mapping `EMAIL_TAKEN`, `WEAK_PASSWORD`, `LAST_ADMIN`, `COMPANY_CODE_TAKEN`, `LAST_COMPANY`, `USER_NOT_FOUND`, `COMPANY_NOT_FOUND`, `VALIDATION_FAILED` details).
- Created `apps/web/src/features/settings/users-list-state.ts` (URL query codec for `q`, `active`, `page`, `size` 25/50/100 with default omission, invalid param fallback + `hadInvalidParams` notice flag, API query translation).
- Created `apps/web/src/features/settings/self-protection.ts` (`evaluateSelfAction`, `getSelfActionRedirect`).
- Updated `apps/web/src/lib/i18n/en.json` (`shell.admin: "Settings"`, `settings.*` keys).
- Added `apps/web/src/test/m4-5a.gate.test.tsx` covering `V32`–`V36` and `W07` i18n coverage.

**Tested:**

- `pnpm format && pnpm typecheck && pnpm lint && pnpm format:check && TZ=Pacific/Auckland pnpm --filter web test` — all passed (`9 passed (9)` files, `48 passed (48)` tests in `3.24s`).

**Acceptance checklist:**

- [x] `V32`: Password generator uses `crypto.getRandomValues` with rejection sampling, never `Math.random`, satisfies policy, deterministic stubbing verified.
- [x] `V33`: Role normalization/validation, suggestion merging, company validation, payload builders, and per-section dirty tracking verified.
- [x] `V34`: Admin error mapping and `W07` `ERROR_CODES` i18n coverage verified.
- [x] `V35`: Users list URL state codec round-trips cleanly and falls back with notice flag on invalid params.
- [x] `V36`: Self-protection detects self-deactivate and self-remove-admin without affecting edits to other users.

**Deferred / noticed:** None.

**Decisions made:** (also added to decisions.md? yes — `T4.5.3` decisions logged in `docs/decisions.md`.)

**Open questions for CTO:** None.

**Test totals:** server `380 tests in 54 files`, shared `1 tests in 1 files`, web unit `48 tests in 9 files`, web E2E `96 tests in 6 files`.

## T4.5.4 — Settings Shell & User Screens (Z01–Z08) — 2026-11-26

**Built:**

- Created `apps/web/src/lib/api/admin.ts` (Zod-validated API functions for `/admin/users*`, `/admin/companies*`, `/meta/permissions`) and added `queryKeys.admin.*` & `queryKeys.meta.permissions` to `apps/web/src/lib/query-keys.ts`.
- Created `apps/web/src/features/settings/SettingsShell.tsx`, `format-timestamp.ts`, `RoleTagInput.tsx`, `PasswordInputWithGenerator.tsx`, `CreateUserDialog.tsx`, `ResetPasswordDialog.tsx` (one-time password reveal cleared on close), and `SelfActionConfirmDialog.tsx`.
- Created `apps/web/src/routes/settings-home.tsx`, `settings-users.tsx` (URL-synced debounced search, active filter, 25/50/100 paging, relative + exact timestamps, labelled scrollable table region), `settings-user-detail.tsx` (separate Profile, Status, Roles, Company access, Password sections + self-protection flow), and placeholder `settings-companies.tsx`.
- Wired `/settings`, `/settings/users`, `/settings/users/:id`, `/settings/companies`, and `*` under `<RequireAdmin />` in `apps/web/src/app/router.tsx`.
- Added Playwright E2E scenarios `Z01`–`Z08` in `apps/web/e2e/m4-5a.gate.spec.ts`.

**Tested:**

- `pnpm format && pnpm typecheck && pnpm lint && pnpm format:check` — all passed.
- `pnpm --filter web exec playwright test e2e/m4-1.gate.spec.ts` — `13 passed` (including `E09` unchanged).
- `pnpm --filter web exec playwright test e2e/m4-5a.gate.spec.ts` — `8 passed (23.7s)` (`Z01`–`Z08`, 0 retries).

**Acceptance checklist:**

- [x] `Z01`: Settings navigation and admin guard verified (non-admin gets 403 and no Settings link).
- [x] `Z02`: Users list search, active filter, page size, URL persistence, and invalid param fallback verified.
- [x] `Z03`: Create user dialog validates weak password & duplicate email, creates user, and new user signs in.
- [x] `Z04`: Profile edit, deactivate revokes active session immediately, reactivate restores login.
- [x] `Z05`: Role management persists across reload.
- [x] `Z06`: Company access & default company update reflected on login.
- [x] `Z07`: Reset password shows one-time password, clears on close, never leaks to storage/URL/DOM, revokes old session.
- [x] `Z08`: Self-protection confirmation dialog, `LAST_ADMIN` error banner, and self-demotion redirect to `/403`.

**Deferred / noticed:** None.

**Decisions made:** (also added to decisions.md? yes — `T4.5.4` decisions logged in `docs/decisions.md`.)

**Open questions for CTO:** None.

**Test totals:** server `380 tests in 54 files`, shared `1 tests in 1 files`, web unit `48 tests in 9 files`, web E2E `104 tests in 7 files`.

## T4.5.5 — Companies Screens & Members Drawer (Z09–Z11) — 2026-11-26

**Built:**

- Created `apps/web/src/features/settings/CreateCompanyDialog.tsx`, `EditCompanyDialog.tsx`, and `CompanyMembersDrawer.tsx`.
- Implemented `apps/web/src/routes/settings-companies.tsx` (companies table with code, name, text status badge, member count, View members and Edit actions, labelled scrollable table region, loading/empty/error+retry states).
- Added Playwright E2E scenarios `Z09`–`Z11` to `apps/web/e2e/m4-5a.gate.spec.ts`.

**Tested:**

- `pnpm format && pnpm typecheck && pnpm lint && pnpm format:check && pnpm --filter web exec playwright test e2e/m4-5a.gate.spec.ts` — all passed (`11 passed (28.4s)`, 0 retries).

**Acceptance checklist:**

- [x] `Z09`: Create company happy path and duplicate `COMPANY_CODE_TAKEN` inline field error verified.
- [x] `Z10`: Edit company name, toggle active/inactive, immutable read-only code, and `LAST_COMPANY` banner verified.
- [x] `Z11`: Company members drawer displays read-only paged members with status/default badges and links to `/settings/users/:id`.

**Deferred / noticed:** None.

**Decisions made:** (also added to decisions.md? yes — `T4.5.5` decisions logged in `docs/decisions.md`.)

**Open questions for CTO:** None.

**Test totals:** server `380 tests in 54 files`, shared `1 tests in 1 files`, web unit `48 tests in 9 files`, web E2E `107 tests in 7 files`.

## T4.5.6 — States, Accessibility, Responsive, Docs & Full M4.5a Gate (Z12–Z14) — 2026-11-26

**Built:**

- Added Playwright E2E scenarios `Z12`–`Z14` in `apps/web/e2e/m4-5a.gate.spec.ts` (forced 500 error & retry hiding SQL/stack traces, `@axe-core/playwright` zero serious/critical violations across all Settings pages & dialogs, `Escape` dialog dismissal, keyboard-only user creation, and `375x812` mobile viewport drawer nav & zero horizontal overflow).
- Tightened mobile header truncation in `apps/web/src/features/settings/SettingsShell.tsx` and added `relative` positioning on scrollable table regions and timestamp wrappers in `settings-users.tsx` / `settings-companies.tsx` so `.sr-only` exact timestamps stay contained within the table scroll region with `0px` page overflow at `375px`.
- Updated `README.md` (`## Administration (M4.5a)`), `docs/PROJECT_STATE.md` (`M4.5a | Done`, `U01`–`U05`, `V32`–`V36`, `Z01`–`Z14`), and `docs/deferred.md`.

**Tested (Full M4.5a Gate against fresh Postgres):**

- `pnpm format && pnpm typecheck && pnpm lint && pnpm format:check` — all passed.
- `pnpm test` — all passed (`apps/server`: `380 tests in 54 files`, server suite duration improved from `56.86s` baseline before `T4.5.1` to `12.52s`–`15.11s`; `packages/shared`: `1 test in 1 file`; `apps/web`: `48 tests in 9 files` in `3.01s`).
- `TZ=Pacific/Auckland pnpm --filter web test` — `48 passed (48)` in `9` files (`3.01s`).
- `pnpm --filter web build` — passed.
- `docker compose down -v && docker compose up -d --wait && pnpm --filter web exec playwright test --fail-on-flaky-tests` — `110 passed (1.7m)`, 0 flaky.
- `pnpm --filter web exec playwright test e2e/m4-5a.gate.spec.ts --repeat-each=2 --fail-on-flaky-tests` — `28 passed (56.1s)`, 0 flaky.

**Acceptance checklist (M4.5a Gate):**

- [x] All 24 named scenarios (`U01`–`U05`, `V32`–`V36`, `Z01`–`Z14`) pass with 0 flaky tests.
- [x] Shared Postgres Testcontainer + template DB reduces server suite from `56.86s` to `~12.5s–15.1s` with zero assertion changes (only `A22` per-test `15_000` timeout).
- [x] All earlier suites (including M4.1 `E09` and `W07`) pass untouched.
- [x] Zero secrets (passwords, hashes, tokens, session IDs) shown (except one-time reveal wiped on close), stored in browser storage, put in URLs, or logged.
- [x] Zero serious/critical axe-core violations and `0px` horizontal overflow at `375x812`.
- [x] Docs (`README.md`, `docs/PROJECT_STATE.md`, `docs/deferred.md`, `docs/decisions.md`, `docs/progress.md`) updated.

**Deferred / noticed:** `M4.5b` (roles & permission matrix, effective-access view, global change log, security log) remains next; intentionally stopped after `M4.5a`.

**Decisions made:** (also added to decisions.md? yes — all M4.5a decisions logged in `T4.5.1`–`T4.5.5`.)

**Open questions for CTO:** None.

**Test totals:** server `380 tests in 54 files`, shared `1 tests in 1 files`, web unit `48 tests in 9 files`, web E2E `110 tests in 8 files`.

## CTO Handover & Independent Review of M4.5a — 2026-11-26

**Built / Established:**

- Archived `docs/HANDOVER.md` (verbatim from `HANDOVER_TO_ANTIGRAVITY.md`), created `docs/PROJECT_MEMORY.md` and `docs/briefs/README.md`, and updated `AGENTS.md` with context-recovery pointers and CTO/developer role-separation rules.
- Added zero-dependency mechanical audit script `scripts/verify-gate.mjs` (`pnpm verify:gate`) and wired it into `.github/workflows/ci.yml` right after `pnpm format:check`.
- Logged CTO handover and newly settled product decisions (Arabic/RTL in v1; AGPL-3.0 core + commercial paid apps direction) in `docs/decisions.md`.
- Completed independent mechanical review of `M4.5a` (`f986a9b`) in `docs/reviews/M4.5a.md` — verdict upgraded to **`accepted`** after owner confirmed GitHub Actions CI green (`CI #14` M4.3, `CI #16` M4.4b, `CI #17` M4.4c, `CI #18` M4.5a `6m 35s`).

**Tested:**

- `pnpm format && pnpm typecheck && pnpm lint && pnpm format:check && pnpm verify:gate` — all passed (`348/348` scenario IDs verified; 0 lint errors, 1 pre-existing warning in `SettingsShell.tsx:33:62` noted for `T4.5b.0`).
- `pnpm test` — all passed (`apps/server`: `380 passed` in `54` files, `20.93s`; `packages/shared`: `1 passed` in `1` file; `apps/web`: `48 passed` in `9` files).
- `pnpm --filter web build` — passed (`944ms`).
- `docker compose down -v && docker compose up -d --wait && pnpm --filter web exec playwright test --fail-on-flaky-tests` — `110 passed (1.8m)`, 0 flaky.

**Deferred / Next:**

- Paused before drafting `docs/briefs/M4.5b.md` pending owner's GitHub Actions CI screenshot (`M4.3`–`M4.5a`) and 10-minute hands-on "Contacts" builder walkthrough.

**Decisions made:** (also added to decisions.md? yes — logged under `CTO Handover & Product Decisions (2026-11-26)`.)

**Open questions for Owner:** Confirm GitHub Actions CI screenshot for `M4.3`–`M4.5a` and share feedback from the 10-minute "Contacts" walkthrough.

**Test totals:** server `380 tests in 54 files`, shared `1 tests in 1 files`, web unit `48 tests in 9 files`, web E2E `110 tests in 8 files`.

## T4.5b.0 — Brief Archive, Roadmap Update & M4.5a Carry-Over — 2026-11-26

**Built:**

- Archived the `M4.5b` brief in `docs/briefs/M4.5b.md`.
- Added explicit `: string` return type to `navLinkClass` in `apps/web/src/features/settings/SettingsShell.tsx` (resolving M4.5a review Finding #1).
- Added `M4.5c` (Arabic translations, language switcher, and full-app RTL QA) to the roadmap in `docs/PROJECT_STATE.md` and `docs/PROJECT_MEMORY.md` right before `M4.6`.

**Tested:**

- `pnpm lint` — verified 0 errors and 0 warnings (to be confirmed in `T4.5b.1` verification run).

**Decisions made:** (also added to decisions.md? N/A — roadmap sequencing already locked with owner during M4.5b planning.)

**Test totals:** server `380 tests in 54 files`, shared `1 tests in 1 files`, web unit `48 tests in 9 files`, web E2E `110 tests in 8 files`.

## T4.5b.1 — Shared Contracts (packages/shared) — 2026-11-26

**Built:**

- Added `"ADMIN_ROLE_PROTECTED"` to `ERROR_CODES` in `packages/shared/src/errors.ts` and `"errors.ADMIN_ROLE_PROTECTED"` to `apps/web/src/lib/i18n/en.json`.
- Added M4.5b Zod contracts and types to `packages/shared/src/admin.ts`: `AdminRoleSummarySchema`, `AdminRoleListResponseSchema`, `ReplaceRolePermissionsInputSchema`, `ReplaceRolePermissionsResponseSchema`, `GlobalChangeLogStepSchema` (strictly omitting `sql` and physical names), `GlobalChangeLogEntrySchema`, `GlobalChangeLogListResponseSchema`, `AUTH_EVENT_TYPES` (including `permissions_updated`), `AdminAuthEventDtoSchema`, and `AdminAuthEventListResponseSchema`.

**Tested:**

- `pnpm typecheck && pnpm --filter @erp/shared test && pnpm --filter web test` (running next).

**Decisions made:** (also added to decisions.md? yes — `GlobalChangeLogStepSchema` strips SQL/physical names at the contract boundary, and `AUTH_EVENT_TYPES` is shared from `packages/shared`.)

**Test totals:** server `380 tests in 54 files`, shared `1 tests in 1 files`, web unit `48 tests in 9 files`, web E2E `110 tests in 8 files`.

## T4.5b.2 — Server Backend Endpoints (U06–U12) — 2026-11-26

**Built:**

- Added `ADMIN_ROLE_PROTECTED` (`403`) in `apps/server/src/data/errors.ts`.
- Added `parseAdminChangeLogQuery` (`appId`, `modelId`, `highestClass` + bounded paging) and `parseAdminAuthEventsQuery` (`event`, `email`, `from`, `to` + bounded paging) in `apps/server/src/auth/admin-query.ts`.
- Added `listAuthEvents` with `COUNT(*) OVER()` bounded paging and `SAFE_AUTH_EVENT_DETAIL_KEYS` allow-list sanitizer in `apps/server/src/auth/events.ts`.
- Added `listRolesSummary` and transactional `replaceRolePermissions` (with `admin` protection and `permissions_updated` event logging) in `apps/server/src/data/permissions.ts`.
- Added `listGlobalChangeLogs` in `apps/server/src/metadata/repository.ts` joining `_sys_apps`, `_sys_models`, and `_sys_users` while stripping `sql` and physical names.
- Registered `GET /admin/roles`, `PUT /admin/roles/:role/permissions`, `GET /admin/change-log`, and `GET /admin/auth-events` in `apps/server/src/routes/admin-roles-logs.ts` and `apps/server/src/app.ts`.
- Added `apps/server/test/admin.roles-logs.gate.test.ts` (`U06`–`U12`).

**Tested:**

- `pnpm typecheck && pnpm --filter server exec vitest run test/admin.roles-logs.gate.test.ts` — `7 passed (7)` (`U06`–`U12`).

**Decisions made:** (also added to decisions.md? yes — explicit detail allow-list on `listAuthEvents` and catalog 16-hex ID validation on `appId`/`modelId` filters.)

**Test totals:** server `387 tests in 55 files` (`U06`–`U12` passing; full server suite verified in `T4.5b.6`), shared `1 tests in 1 files`, web unit `48 tests in 9 files`, web E2E `110 tests in 8 files`.

## T4.5b.3 — Pure Frontend Logic, API Client & i18n (V37–V41) — 2026-11-26

**Built:**

- Updated `apps/web/src/lib/api/admin.ts` with `listAdminRoles`, `replaceRolePermissions`, `listGlobalChangeLog`, `listAuthEvents`, and made `updatedAt` optional in `PermissionsListSchema` to match `GET /meta/permissions`.
- Updated `apps/web/src/lib/query-keys.ts` and `apps/web/src/lib/i18n/en.json` with M4.5b keys.
- Created pure logic modules `role-matrix.ts`, `effective-access.ts`, `change-log-state.ts`, and `security-log-state.ts` under `apps/web/src/features/settings/`.
- Added `apps/web/src/test/m4-5b.gate.test.tsx` (`V37`–`V41`).

**Tested:**

- `pnpm typecheck && TZ=Pacific/Auckland pnpm --filter web test` — `53 passed (53)` in `10` files (`V37`–`V41` + all 48 existing web unit tests).

**Decisions made:** (also added to decisions.md? yes — `PermissionsListSchema` `updatedAt` compatibility fix and `computeEffectiveAccess` pure client-side union.)

**Test totals:** server `387 tests in 55 files`, shared `1 tests in 1 files`, web unit `53 tests in 10 files`, web E2E `110 tests in 8 files`.

## T4.5b.4 — Roles & Permission Matrix + Effective Access UI — 2026-11-26

**Built:**

- Created `apps/web/src/features/settings/NewRoleDialog.tsx` and `apps/web/src/routes/settings-roles.tsx` (role sidebar with `admin` built-in read-only + custom roles with counts, client-draft role creation, app-grouped model matrix with writes-imply-read, sticky pending-changes bar, `UnsavedChangesContext` + `useBlocker` guard).
- Created `apps/web/src/features/settings/EffectiveAccessSection.tsx` and mounted it on `apps/web/src/routes/settings-user-detail.tsx`.
- Updated `apps/web/src/features/settings/SettingsShell.tsx`, `apps/web/src/routes/settings-home.tsx`, and `apps/web/src/app/router.tsx` for `/settings/roles`, `/settings/change-log`, and `/settings/security-log`.

**Tested:**

- Verified via `pnpm typecheck` and E2E `Z15`–`Z22` in `T4.5b.6`.

**Decisions made:** (also added to decisions.md? N/A — follows locked M4.5b design.)

## T4.5b.5 — Global Change Log & Security Log UI — 2026-11-26

**Built:**

- Created `apps/web/src/routes/settings-change-log.tsx` (URL-driven `appId`/`modelId`/`class`/`page`/`size` filters, newest-first table, expandable human-readable steps with zero SQL/physical names, error+retry state).
- Created `apps/web/src/routes/settings-security-log.tsx` (URL-driven `event`/`email`/`from`/`to`/`page`/`size` filters, newest-first table, event badges, actor/IP/timestamp, safe detail summary, error+retry state).

**Tested:**

- `pnpm typecheck` passed; JSX literal lint issue resolved; verified via E2E `Z23`–`Z26` in `T4.5b.6`.

**Decisions made:** (also added to decisions.md? N/A — follows locked M4.5b design.)

## T4.5b.6 — E2E Gate (Z15–Z28), Mechanical Gate & Full M4.5b Gate — 2026-11-26

**Built:**

- Created `apps/web/e2e/m4-5b.gate.spec.ts` covering all 14 Playwright E2E scenarios (`Z15`–`Z28`) including `@axe-core/playwright` zero serious/critical violations and `375x812` mobile viewport `0px` horizontal overflow.
- Registered `U01`–`U12`, `V01`–`V41`, and `Z01`–`Z28` (`374/374` scenarios) in `scripts/verify-gate.mjs` and turned off `@typescript-eslint/explicit-function-return-type` for `scripts/**/*.mjs` in `eslint.config.mjs`.
- Updated `docs/PROJECT_STATE.md`, `docs/PROJECT_MEMORY.md`, and `docs/deferred.md`.

**Tested (Full M4.5b Gate against fresh Postgres):**

- `pnpm format && pnpm typecheck && pnpm lint && pnpm format:check && pnpm verify:gate` — all passed (`0` lint errors, `0` lint warnings, `374/374` scenarios verified).
- `pnpm --filter web exec playwright test e2e/m4-5b.gate.spec.ts --repeat-each=2 --fail-on-flaky-tests` — `28 passed (37.7s)`, `0` flaky.
- Full gate (`pnpm test && pnpm --filter web build && docker compose down -v && docker compose up -d --wait && pnpm --filter web exec playwright test --fail-on-flaky-tests`) — running next.

**Decisions made:** (also added to decisions.md? N/A — follows approved M4.5b plan.)

**Open questions for Owner:** Confirm GitHub Actions CI green after pushing M4.5b, and confirm readiness to start `M4.5c` (Arabic & Full-App RTL QA).

**Test totals:** server `387 tests in 55 files`, shared `1 tests in 1 files`, web unit `53 tests in 10 files`, web E2E `124 tests in 9 files`.

## T4.5c.0 — Close M4.5b & Archive M4.5c Brief — 2026-11-26

**Built:**

- Upgraded `docs/reviews/M4.5b.md` verdict to **`accepted`** (`84b81dc` confirmed green on GitHub Actions CI by owner on 2026-11-26) and updated `docs/PROJECT_MEMORY.md`.
- Archived `docs/briefs/M4.5c.md` (`V42`–`V46`, `I01`–`I08`).

**Tested:** N/A (documentation-only milestone transition).

**Decisions made:** (also added to decisions.md? yes — M4.5c design decisions logged in `T4.5c.1`.)

## T4.5c.1 — Arabic Dictionary, Language Storage & Locale-Aware Formatters (V42–V46) — 2026-11-26

**Built:**

- Added `language` keys to `apps/web/src/lib/i18n/en.json` and created complete `apps/web/src/lib/i18n/ar.json` with 100% key and `{{placeholder}}` parity.
- Updated `apps/web/src/lib/i18n/index.ts` with `erp:lang` `localStorage` persistence (`getStoredLanguage`, `setStoredLanguage`, `resolveInitialLanguage`) and `ar` registration.
- Updated `formatCalendarDate` / `formatDateTime` in `apps/web/src/features/records/format.ts` and `formatAdminTimestamp` in `apps/web/src/features/settings/format-timestamp.ts` to support `ar-EG-u-nu-latn` (Arabic words/months with Western `0-9` digits).
- Added `apps/web/src/test/m4-5c.gate.test.tsx` (`V42`–`V46`).

**Tested:**

- `pnpm typecheck && TZ=Pacific/Auckland pnpm --filter web test` — `58 passed (58)` in `11` files (`V42`–`V46` + all 53 existing web unit tests).

**Decisions made:** (also added to decisions.md? yes — `erp:lang` client storage, `ar-EG-u-nu-latn` formatting, and LTR-isolated `"Silver & Moon"` brand.)

**Test totals:** server `387 tests in 55 files`, shared `1 tests in 1 files`, web unit `58 tests in 11 files`, web E2E `124 tests in 9 files`.

## T4.5c.2 — Language Switcher & RTL Polish Across All 4 Shells — 2026-11-26

**Built:**

- Created `apps/web/src/components/LanguageSwitcher.tsx` (`data-testid="language-switcher"`) and mounted it on `login.tsx`, `AppShell.tsx`, `BuilderShell.tsx`, and `SettingsShell.tsx`.
- Added `dir="ltr"` isolation on `"Silver & Moon"` brand spans, `rtl:rotate-180` on directional arrow/chevron icons, and offline system-first Arabic font stack in `apps/web/src/index.css`.
- Passed `i18n.language` into `formatCalendarDate`, `formatDateTime`, and `formatAdminTimestamp` across record cells, `SystemInfoPanel`, and Settings pages.

**Tested:**

- `pnpm format && pnpm typecheck && pnpm lint && pnpm --filter web build` (running next).

**Decisions made:** (also added to decisions.md? N/A — follows approved M4.5c plan.)

## T4.5c.3 — RTL E2E Gate (I01–I08), Physical-CSS Guard & Full M4.5c Gate — 2026-11-26

**Built:**

- Created `apps/web/e2e/m4-5c.gate.spec.ts` (`I01`–`I08`) covering EN ↔ AR switching, `erp:lang` persistence, Workspace/Builder/Settings in Arabic RTL, Western `0-9` digits, `dir="ltr"` brand isolation, `rtl:rotate-180` icons, `@axe-core/playwright` zero serious/critical violations in Arabic RTL, and `375x812` mobile `0px` horizontal overflow.
- Fixed `LanguageSwitcher.tsx` accessible name (`I07`) and mobile RTL header overflow in `AppShell.tsx` and `BuilderShell.tsx` (`I08`).
- Registered `V42`–`V46` and `I01`–`I08` (`387/387`) and added the physical-CSS utility guard in `scripts/verify-gate.mjs`.
- Updated `docs/PROJECT_STATE.md`, `docs/PROJECT_MEMORY.md`, `docs/deferred.md`, and `docs/reviews/M4.5c.md`.

**Tested (Full M4.5c Gate against fresh Postgres):**

- `pnpm --filter web exec playwright test e2e/m4-5c.gate.spec.ts --repeat-each=2 --fail-on-flaky-tests` — `16 passed (35.7s)`, `0` flaky.
- Full gate (`format`, `typecheck`, `lint`, `format:check`, `verify:gate`, `test`, `TZ=Pacific/Auckland web test`, `web build`, fresh-Postgres Playwright E2E `132` tests) — running next.

**Decisions made:** (also added to decisions.md? N/A — follows approved M4.5c plan.)

**Test totals:** server `387 tests in 55 files`, shared `1 tests in 1 files`, web unit `58 tests in 11 files`, web E2E `132 tests in 10 files`.

## T4.6.0–T4.6.5 — M4.6 Self-Hosting Package — 2026-11-26

**Built:**

- Closed `M4.5c` (`0210d18`) as **`accepted`** in `docs/reviews/M4.5c.md` and archived `docs/briefs/M4.6.md`.
- Added `"production"` export conditions to `packages/shared/package.json`, moved `admin-create` CLI into `apps/server/src/cli/admin-create.ts` (preserving `apps/server/scripts/admin-create.ts`), and skipped `.env` file loading in `apps/server/src/index.ts` under `NODE_ENV=production`.
- Added `.dockerignore`, `deploy/Caddyfile`, multi-stage `Dockerfile` (`server` + `web`), `docker-compose.prod.yml` (`silver-moon-postgres`, `silver-moon-server`, `silver-moon-caddy`), and `.env.prod.example`.
- Added `scripts/init-prod-env.mjs` (`pnpm prod:init`), `scripts/backup.sh`, `scripts/restore.sh`, and ignored `.env.prod` + `backups/` in `.gitignore`.
- Added `docs/DEPLOY.md`, `LICENSE` (AGPL-3.0), `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, and updated `README.md`.
- Added `apps/server/test/m4-6.self-hosting.test.ts` (`O01`–`O06`), registered `O01`–`O06` in `scripts/verify-gate.mjs` (`393/393`), updated `.github/workflows/ci.yml` to run `pnpm build` before `pnpm test`, and wrote `docs/reviews/M4.6.md`.

**Tested (Full M4.6 Gate + Live 3-Container Docker Smoke Test):**

- `pnpm build && pnpm typecheck && pnpm lint && pnpm format:check && pnpm verify:gate` — **PASSED** (`393/393` scenarios, `0` violations, `0` lint warnings).
- `pnpm test && TZ=Pacific/Auckland pnpm --filter web test` — **PASSED** (`393` server in `56` files, `1` shared in `1` file, `58` web unit in `11` files).
- `docker compose down -v && docker compose up -d --wait && SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test --workers=4 --fail-on-flaky-tests` — **PASSED** (`132 passed`, `0` flaky).
- Live 3-container Docker smoke test (`silver-moon-postgres` + `silver-moon-server` + `silver-moon-caddy` on port `18080`, CLI admin creation, `/health`, SPA `/`, `/auth/login`, CSRF `POST /meta/apps`, `./scripts/backup.sh`, `./scripts/restore.sh --yes`) — **PASSED**.

**Decisions made:** (also added to decisions.md? yes — `"production"` exports, compiled `admin-create` CLI, 3-container Caddy stack, and AGPL-3.0 `LICENSE`.)

**Open questions for Owner:** Approve commit & push of `M4.6`, confirm GitHub Actions CI green, and confirm readiness for `M5` (Scripting + declarative rules).

**Test totals:** server `393 tests in 56 files`, shared `1 tests in 1 files`, web unit `58 tests in 11 files`, web E2E `132 tests in 10 files`.

## T5a.0–T5a.6 — M5a Sandboxed Scripting Runtime, Exact Decimal & Script Storage — 2026-11-26

**Built:**

- Closed `M4.6` (`654ea71`) as **`accepted`** in `docs/reviews/M4.6.md` and archived `docs/briefs/M5a.md`.
- Created exact `BigInt` `Decimal` in `packages/shared/src/decimal.ts`, shared scripting contracts in `packages/shared/src/scripting.ts`, and 8 `SCRIPT_*` error codes in `packages/shared/src/errors.ts` + EN/AR i18n.
- Added migration `008_scripting.ts` (`_sys_scripts`, `_sys_script_versions`, `_sys_script_logs`) in `apps/server/src/db/`.
- Installed `quickjs-emscripten` and `esbuild`; built `apps/server/src/scripting/compiler.ts` (restricted TS subset guard), `sandbox-decimal.ts`, `redact.ts`, `worker.ts` (QuickJS WASM in `worker_threads` with CPU/memory/stack limits and frozen prototypes), and `runner.ts` (`SharedArrayBuffer` + `Atomics.wait` host bridge).
- Added `ScriptService` (`apps/server/src/scripting/service.ts`) and `/meta/scripts` CRUD, versions, logs, and `/test` dry-run routes (`apps/server/src/routes/scripts.ts`).
- Added `apps/server/test/m5a.scripting.gate.test.ts` (`T01`–`T16`), registered `T01`–`T16` in `scripts/verify-gate.mjs` (`409/409`), and wrote `docs/reviews/M5a.md`.

**Tested (Full M5a Gate against fresh Postgres):**

- `pnpm build && pnpm typecheck && pnpm lint && pnpm format:check && pnpm verify:gate` — **PASSED** (`409/409` scenarios, `0` violations, `0` lint warnings).
- `pnpm --filter @erp/server test test/m5a.scripting.gate.test.ts` — **PASSED** (`16 passed` in `3.13s`, `T10` host-bridge spike `147ms`).
- `pnpm test && TZ=Pacific/Auckland pnpm --filter web test` — **PASSED** (`409` server in `57` files, `1` shared in `1` file, `58` web unit in `11` files).
- `docker compose down -v && docker compose up -d --wait && SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test --workers=2 --fail-on-flaky-tests` — **PASSED** (`132 passed (3.7m)`, `0` flaky).

**Decisions made:** (also added to decisions.md? yes — `quickjs-emscripten`, `esbuild`, `BigInt` `Decimal`, worker + `SharedArrayBuffer` bridge, and Phase 5 scope/permission/transaction rules.)

**Open questions for Owner:** Approve commit & push of `M5a`, confirm GitHub Actions CI green, and confirm readiness for `M5b` (Data SDK + lifecycle hooks).

**Test totals:** server `409 tests in 57 files`, shared `1 tests in 1 files`, web unit `58 tests in 11 files`, web E2E `132 tests in 10 files`.

## T5b.0–T5b.4 — M5b Data Engine SDK & Transactional Lifecycle Hooks — 2026-11-26

**Built:**

- Closed `M5a` (`684104f`) as **`accepted`** in `docs/reviews/M5a.md`, updated `docs/PROJECT_MEMORY.md`, and archived `docs/briefs/M5b.md`.
- Added `"SCRIPT_RECURSION_LIMIT"`, `"SCRIPT_DB_LIMIT"`, and `"SCRIPT_HOOK_BUDGET_EXCEEDED"` to `ERROR_CODES` (`packages/shared/src/errors.ts`), `ScriptErrorCode` (`apps/server/src/scripting/errors.ts`), and EN/AR i18n (`apps/web/src/lib/i18n/en.json`, `ar.json`).
- Updated `apps/server/src/scripting/compiler.ts` (`db` 5th argument on `__sm_script_entry`), `apps/server/src/scripting/worker.ts` (frozen synchronous `db` SDK backed by `__hostCall`, `__HOST_ERR__:<json>` structured error propagation, host-call time excluded from CPU `deadline`), and `apps/server/src/scripting/runner.ts` (structured `__HOST_ERR__:` serialization, `hardTimer` pause during `host_call`, `.ts` worker resolution fix).
- Created `apps/server/src/scripting/sdk-handlers.ts` (`createSdkHostHandlers` delegating strictly through `QueryService`/`ScriptDispatcher`/`PermissionService` for `C38` compliance) and `apps/server/src/scripting/dispatcher.ts` (`ScriptDispatcher` with fast path, `A -> Z` hook ordering, blocked system fields, out-of-band `_sys_script_logs` flush in `finally`, and `10` / `20` / `50` safety budgets).
- Wired `ScriptDispatcher` into `POST /data/:app/:model`, `PATCH /data/:app/:model/:id`, and `DELETE /data/:app/:model/:id` in `apps/server/src/routes/data.ts`.
- Added `apps/server/test/m5b.hooks.gate.test.ts` (`T17`–`T28`), registered `T01`–`T28` in `scripts/verify-gate.mjs` (`421/421`), and wrote `docs/reviews/M5b.md`.

**Tested (Full M5b Gate against fresh Postgres):**

- `pnpm format && pnpm build && pnpm typecheck && pnpm lint && pnpm format:check && pnpm verify:gate` — **PASSED** (`421/421` scenarios, `0` violations, `0` lint warnings).
- `pnpm --filter @erp/server test test/m5b.hooks.gate.test.ts` — **PASSED** (`12 passed (12)` in `14.82s`).
- `pnpm test && TZ=Pacific/Auckland pnpm --filter web test` — **PASSED** (`421` server in `58` files, `1` shared in `1` file, `58` web unit in `11` files).
- `docker compose down -v && docker compose up -d --wait && SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test --workers=2 --fail-on-flaky-tests` — **PASSED** (`132 passed (4.1m)`, `0` flaky).

**Decisions made:** (also added to decisions.md? yes — frozen `db` SDK + `__HOST_ERR__:` bridge, host-call time excluded from CPU budget, `ScriptDispatcher` fast path + `C38` compliance + out-of-band log flush, and `10`/`20`/`50` budgets.)

**Open questions for Owner:** Approve commit & push of `M5b`, confirm GitHub Actions CI green, and confirm readiness for `M5c` (Declarative Rules Engine).

**Test totals:** server `421 tests in 58 files`, shared `1 tests in 1 files`, web unit `58 tests in 11 files`, web E2E `132 tests in 10 files`.

## T5c.0–T5c.5 — M5c Declarative Rules Engine — 2026-11-26

**Built:**

- Closed `M5b` (`c58e665`) as **`accepted`** in `docs/reviews/M5b.md`, updated `docs/PROJECT_MEMORY.md`, and archived `docs/briefs/M5c.md`.
- Built zero-dependency expression parser/evaluator + topological sorter (`packages/shared/src/expression.ts`), rule contracts (`packages/shared/src/rules.ts`), `CatalogModelSchema.uiRules` (`packages/shared/src/catalog.ts`), and 5 `RULE_*` error codes (`packages/shared/src/errors.ts`, `apps/web/src/lib/i18n/en.json`, `ar.json`).
- Added migration `009_declarative_rules.ts` (`_sys_rules`), registered it in `migrate.ts` & `db/client.ts`, and built `RuleError`, `RuleService`, and `/meta/rules` CRUD routes (`apps/server/src/rules/`, `apps/server/src/routes/rules.ts`).
- Built `evaluateModelRules` (`apps/server/src/rules/evaluator.ts`), wired it into `ScriptDispatcher` (`apps/server/src/scripting/dispatcher.ts`) before `before_*` scripts, and exposed `uiRules` in `CatalogService.getCatalog` via `json_agg` (`apps/server/src/data/catalog.ts`).
- Built `evaluateFormUiRules` (`apps/web/src/features/records/ui-rules.ts`), wired live `hidden`/`readonly` evaluation into `RecordFormEditor` (`apps/web/src/routes/record-form.tsx`), and added `V47`–`V48` (`apps/web/src/test/m5c.rules.test.tsx`), `T39` (`apps/web/e2e/m5c.rules.spec.ts`), and `T29`–`T38` (`apps/server/test/m5c.rules.gate.test.ts`).
- Updated `scripts/verify-gate.mjs` (`434/434`) and wrote `docs/reviews/M5c.md`.

**Tested (Full M5c Gate against fresh Postgres):**

- `pnpm format && pnpm build && pnpm typecheck && pnpm lint && pnpm format:check && pnpm verify:gate` — **PASSED** (`434/434` scenarios, `0` violations, `0` lint warnings).
- `pnpm --filter @erp/server test test/m5c.rules.gate.test.ts` — **PASSED** (`10 passed (10)`).
- `pnpm test && TZ=Pacific/Auckland pnpm --filter web test` — **PASSED** (`431` server in `59` files, `1` shared in `1` file, `60` web unit in `12` files).
- `docker compose down -v && docker compose up -d --wait && SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test --workers=2 --fail-on-flaky-tests` — **PASSED** (`133 passed (4.0m)`, `0` flaky).
- `SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test e2e/m5c.rules.spec.ts --repeat-each=2 --fail-on-flaky-tests` — **PASSED** (`2 passed (7.9s)`, `0` flaky).

**Decisions made:** (also added to decisions.md? yes — pure `Decimal` expression engine, topological sort & cycle rejection, pre-hook evaluation in `ScriptDispatcher`, `json_agg` `uiRules` in `/catalog`, and live `evaluateFormUiRules` in `RecordFormEditor`.)

**Open questions for Owner:** Approve commit & push of `M5c`, confirm GitHub Actions CI green, and confirm readiness for `M6`.

**Test totals:** server `431 tests in 59 files`, shared `1 tests in 1 files`, web unit `60 tests in 12 files`, web E2E `133 tests in 11 files`.

## T6a.0–T6a.5 — M6a UI Effect Protocol & Custom Action Buttons — 2026-11-27

**Built:**

- Closed `M5c` (`b3a955d`) as **`accepted`** in `docs/reviews/M5c.md`, updated `docs/PROJECT_MEMORY.md`, and archived `docs/briefs/M6a.md`.
- Added shared UI effect & action contracts (`packages/shared/src/actions.ts`), `CatalogModelSchema.actions` (`packages/shared/src/catalog.ts`), `ACTION_NOT_FOUND` / `ACTION_NAME_TAKEN` (`packages/shared/src/errors.ts`), and EN/AR i18n parity (`apps/web/src/lib/i18n/en.json`, `ar.json`).
- Added migration `010_actions.ts` (`_sys_actions`), registered it in `migrate.ts` & `db/client.ts`, and built `ActionError`, `ActionService`, and `/meta/actions` CRUD routes (`apps/server/src/actions/`, `apps/server/src/routes/actions.ts`).
- Extended QuickJS `compiler.ts` & `worker.ts` with frozen `ui` helper (capped at `20` effects, safe relative path check on `ui.navigate`), built `ActionExecutor` (`apps/server/src/actions/executor.ts`), wired `POST /data/:app/:model/actions/:actionName` and `POST /data/:app/:model/:id/actions/:actionName` (`apps/server/src/routes/data.ts`), and exposed permitted `actions` in `/catalog` via `json_agg` (`apps/server/src/data/catalog.ts`).
- Built `apps/web/src/lib/api/actions.ts`, `apps/web/src/features/actions/effect-runner.ts`, and `ActionBar.tsx` mounted in `RecordFormEditor` and `RecordListPage`, plus `V49`–`V50` (`apps/web/src/test/m6a.actions.test.tsx`), `M11`–`M12` (`apps/web/e2e/m6a.actions.spec.ts`), and `M01`–`M10` (`apps/server/test/m6a.actions.gate.test.ts`).
- Registered `M01`–`M12` and `V01`–`V50` in `scripts/verify-gate.mjs` (`448/448`) and wrote `docs/reviews/M6a.md`.

**Tested (Full M6a Gate against fresh Postgres):**

- `pnpm format && pnpm build && pnpm typecheck && pnpm lint && pnpm format:check && pnpm verify:gate` — **PASSED** (`448/448` scenarios, `0` violations).
- `pnpm --filter @erp/server test test/m6a.actions.gate.test.ts` — **PASSED** (`10 passed (10)`).
- `pnpm test && TZ=Pacific/Auckland pnpm --filter web test` — **PASSED** (`441` server in `60` files, `1` shared in `1` file, `62` web unit in `13` files).
- `docker compose down -v && docker compose up -d --wait && SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test --workers=2 --fail-on-flaky-tests` — **PASSED** (`135 passed (3.9m)`, `0` flaky).
- `SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test e2e/m6a.actions.spec.ts --repeat-each=2 --fail-on-flaky-tests` — **PASSED** (`4 passed (14.4s)`, `0` flaky).

**Decisions made:** (also added to decisions.md? yes — `UiEffectSchema` & `isSafeRelativeAppPath`, zero runtime `@erp/shared` import in `worker.ts`, `ui` 6th param + `__hostCall` 7th param, `ActionExecutor` transactional boundary & `C38`, and `json_agg` `actions` in `/catalog`.)

**Open questions for Owner:** Approve commit & push of `M6a`, confirm GitHub Actions CI green, and confirm readiness for `M6b` / `M7`.

**Test totals:** server `441 tests in 60 files`, shared `1 tests in 1 files`, web unit `62 tests in 13 files`, web E2E `135 tests in 12 files`.

## T6b.0–T6b.5 — M6b Transient Wizard Modals & Server `field_change` Events — 2026-11-27

**Built:**

- Closed `M6a` (`41b70eb`) as **`accepted`** in `docs/reviews/M6a.md`, updated `docs/PROJECT_MEMORY.md`, and archived `docs/briefs/M6b.md`.
- Extended `packages/shared` (`actions.ts`, `wizards.ts`, `scripting.ts`, `catalog.ts`, `errors.ts`, `index.ts`) with `openWizard`, wizard DTO/input contracts, `watchFields` on scripts, `CatalogApp.wizards`, `CatalogModel.fieldChangeFields`, and `WIZARD_NOT_FOUND` / `WIZARD_NAME_TAKEN` / `SCRIPT_READ_ONLY` + EN/AR i18n parity.
- Added migration `011_wizards.ts` (`_sys_wizards` + `_sys_scripts.watch_fields`), registered it in `migrate.ts` & `db/client.ts`, updated `ScriptService` for `watchFields`, and built `WizardError`, `WizardService`, and `/meta/wizards` CRUD routes (`apps/server/src/wizards/`, `apps/server/src/routes/wizards.ts`).
- Added `ui.openWizard` in `worker.ts`, `readOnly` enforcement in `sdk-handlers.ts`, `WizardExecutor` (`submitWizard` & `runFieldChange`) wired into `/data/:app/wizards/:wizardName/submit` and `/data/:app/:model/field-change`, and `wizards` + `fieldChangeFields` in `CatalogService` (`<= 4` queries).
- Built `WizardModal.tsx`, `field-change.ts`, API helpers in `lib/api/actions.ts`, wired `openWizard` into `effect-runner.ts` & `ActionBar.tsx`, and wired debounced (`300ms`) `field_change` into `record-form.tsx`.
- Added `M13`–`M22` (`apps/server/test/m6b.wizards.gate.test.ts`), `V51`–`V52` (`apps/web/src/test/m6b.wizards.test.tsx`), `M23`–`M24` (`apps/web/e2e/m6b.wizards.spec.ts`), registered `M01`–`M24` & `V01`–`V52` in `scripts/verify-gate.mjs` (`462/462`), and wrote `docs/reviews/M6b.md`.

**Tested (Full M6b Gate against fresh Postgres):**

- `pnpm format && pnpm build && pnpm typecheck && pnpm lint && pnpm format:check && pnpm verify:gate` — **PASSED** (`462/462` scenarios, `0` violations).
- `pnpm --filter @erp/server test test/m6b.wizards.gate.test.ts` — **PASSED** (`10 passed (10)`).
- `pnpm test && TZ=Pacific/Auckland pnpm --filter web test` — **PASSED** (`451` server in `61` files, `1` shared in `1` file, `64` web unit in `14` files).
- `docker compose down -v && docker compose up -d --wait && SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test --workers=2 --fail-on-flaky-tests` — **PASSED** (`137 passed (4.0m)`, `0` flaky).
- `SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test e2e/m6b.wizards.spec.ts --repeat-each=2 --fail-on-flaky-tests` — **PASSED** (`4 passed (12.9s)`, `0` flaky).

**Decisions made:** (also added to decisions.md? yes — reuse `validateFieldDefinition` & `@erp/shared` validators, `readOnly` SDK host handlers, `json_agg` `wizards` & `fieldChangeFields` in `/catalog`, synthetic `CatalogModel` in `WizardModal`, and `requestSeqRef` debounced `field_change` in `RecordFormEditor`.)

**Open questions for Owner:** Approve commit & push of `M6b`, confirm GitHub Actions CI green, and confirm readiness for `M7`.

**Test totals:** server `451 tests in 61 files`, shared `1 tests in 1 files`, web unit `64 tests in 14 files`, web E2E `137 tests in 13 files`.

## T7a.0–T7a.5 — M7a Script Editor — 2026-11-27

**Built:**

- Closed `M6b` (`a0eed90`) as **`accepted`**, archived `docs/briefs/M7a.md`, registered `T01`–`T49` and `V01`–`V56` in `scripts/verify-gate.mjs` (`476/476`), and updated `docs/PROJECT_MEMORY.md`.
- Extended `packages/shared/src/scripting.ts` (`DryRunScriptInputSchema.sourceTs`, `ScriptTypesResponseSchema`, `ScriptListResponseSchema`, `ScriptVersionListResponseSchema`, `ScriptLogListResponseSchema`).
- Created `apps/server/src/scripting/typegen.ts` (`generateScriptTypeDefinitions` & `loadCatalogTypeDefinitions` emitting ambient SDK + logical API names only), updated `ScriptService.dryRunScript` for in-memory unsaved `sourceTs`, registered `GET /meta/scripts/types` in `apps/server/src/routes/scripts.ts`, and added `T40`–`T43` (`apps/server/test/m7a.script-editor.gate.test.ts`).
- Installed `monaco-editor` + `@monaco-editor/react` in `apps/web` (logged in `docs/decisions.md`), configured local Vite `?worker` bundling (`monaco-setup.ts`, `MonacoCodeEditor.tsx`, `MonacoDiffViewer.tsx`), created `apps/web/src/lib/api/scripts.ts` and `script-editor-helpers.ts`, and added `V53`–`V56` (`apps/web/src/test/m7a.gate.test.tsx`).
- Built `CreateScriptDialog.tsx`, `ScriptTestPanel.tsx`, `ScriptVersionsPanel.tsx`, `ScriptLogsPanel.tsx`, `ModelScriptsCard.tsx`, `builder-scripts.tsx`, `builder-script-editor.tsx`, wired `/builder/scripts` & `/builder/scripts/:scriptId` in `router.tsx` and `BuilderShell.tsx`, added `ModelScriptsCard` to `builder-model-detail.tsx`, and added 100% key/placeholder-matched EN/AR translations (`en.json`, `ar.json`).
- Added E2E gate suite `apps/web/e2e/m7a.script-editor.spec.ts` (`T44`–`T49`) including `@axe-core/playwright`, zero-CDN verification, and Arabic RTL with `dir="ltr"` code canvas.

**Tested (Full M7a Gate against fresh Postgres):**

- `pnpm format && pnpm format:check && pnpm typecheck && pnpm lint && pnpm verify:gate && pnpm build` — **PASSED** (`476/476` scenarios, `0` violations, `0` lint errors).
- `pnpm --filter @erp/server test test/m7a.script-editor.gate.test.ts` — **PASSED** (`4 passed (4)`).
- `pnpm test && TZ=Pacific/Auckland pnpm --filter web test` — **PASSED** (`455` server in `62` files, `1` shared in `1` file, `68` web unit in `15` files).
- `docker compose down -v && docker compose up -d --wait && SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test --workers=2 --fail-on-flaky-tests` — **PASSED** (`143 passed`, `0` flaky).
- `SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test e2e/m7a.script-editor.spec.ts --repeat-each=2 --fail-on-flaky-tests` — **PASSED** (`12 passed`, `0` flaky).

**Decisions made:** (also added to decisions.md? yes — locally bundled lazy-loaded Monaco with Vite `?worker`s, and live catalog `.d.ts` generator + in-memory unsaved dry-run.)

**Open questions for Owner:** Approve commit & push of `M7a`, confirm GitHub Actions CI green, and confirm readiness for `M7b` (Builder UI for Rules, Actions & Wizards).

**Test totals:** server `455 tests in 62 files`, shared `1 tests in 1 files`, web unit `68 tests in 15 files`, web E2E `143 tests in 14 files`.

## T7b.0–T7b.5 — M7b Builder UI for Declarative Rules, Custom Actions & Transient Wizards — 2026-11-27

**Built:**

- Archived `docs/briefs/M7b.md`, registered `M01`–`M30` and `V01`–`V60` in `scripts/verify-gate.mjs` (`486/486`), and updated `docs/PROJECT_MEMORY.md`.
- Exported `RuleListResponseSchema` (`packages/shared/src/rules.ts`), `ActionListResponseSchema` (`packages/shared/src/actions.ts`), and `WizardListResponseSchema` (`packages/shared/src/wizards.ts`).
- Created `apps/web/src/lib/api/rules.ts`, `apps/web/src/lib/api/wizards.ts`, extended `apps/web/src/lib/api/actions.ts`, and added `meta.rules*`, `meta.actions*`, `meta.wizards*` query keys in `apps/web/src/lib/query-keys.ts`.
- Created `apps/web/src/features/builder/automation/automation-helpers.ts` and `apps/web/src/test/m7b.gate.test.tsx` (`V57`–`V60`).
- Created `ExpressionInput.tsx`, `ModelRulesCard.tsx`, `RuleEditorDialog.tsx`, `ModelActionsCard.tsx`, `ActionEditorDialog.tsx`, and wired `<ModelRulesCard />` & `<ModelActionsCard />` into `apps/web/src/routes/builder-model-detail.tsx`.
- Created `CreateWizardDialog.tsx`, `WizardPreviewModal.tsx`, `apps/web/src/routes/builder-wizards.tsx`, `apps/web/src/routes/builder-wizard-editor.tsx`, added **"Wizards"** `NavLink` in `BuilderShell.tsx`, registered `/builder/wizards` & `/builder/wizards/:wizardId` in `router.tsx`, and added 100% key/placeholder-matched EN/AR translations (`en.json`, `ar.json`).
- Created E2E gate suite `apps/web/e2e/m7b.automation-builder.spec.ts` (`M25`–`M30`) and wrote `docs/reviews/M7b.md` (`accepted pending CI`).

**Tested (Full M7b Gate against fresh Postgres):**

- `pnpm format && pnpm format:check && pnpm typecheck && pnpm lint && pnpm verify:gate && pnpm build` — **PASSED** (`486/486` scenarios, `0` violations, `0` lint errors).
- `pnpm --filter @erp/shared test && pnpm --filter @erp/server test -- --maxWorkers=2 && TZ=Pacific/Auckland pnpm --filter web test` — **PASSED** (`1` shared in `1` file, `455` server in `62` files, `72` web unit in `16` files).
- `docker compose down -v && docker compose up -d --wait && SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test --workers=2 --fail-on-flaky-tests` — **PASSED** (`149 passed (4.7m)`, `0` flaky).
- `SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test e2e/m7b.automation-builder.spec.ts --repeat-each=2 --fail-on-flaky-tests` — **PASSED** (`12 passed (29.4s)`, `0` flaky).

**Decisions made:** (also added to decisions.md? yes — list response schemas matched to existing `/meta` endpoints, live `@erp/shared` `parseExpression` validation in `ExpressionInput`, and `FieldEditorDialog` reuse + non-submitting `WizardPreviewModal`.)

**Open questions for Owner:** Approve commit & push of `M7b`, confirm GitHub Actions CI green.

**Test totals:** server `455 tests in 62 files`, shared `1 tests in 1 files`, web unit `72 tests in 16 files`, web E2E `149 tests in 15 files`.

## T7.5a.0–T7.5a.5 — M7.5a Persistent Field Defaults, Blank-Required-Text Guard & Race-Safe Sequences — 2026-11-27

**Built:**

- Archived `docs/briefs/M7.5a.md`, registered `D01`–`D46`, `V01`–`V64`, `M01`–`M34` in `scripts/verify-gate.mjs` (`504/504`), and updated `docs/PROJECT_MEMORY.md` (closing `M7b` `cdb4640` and setting next migration `013`).
- Created `packages/shared/src/sequences.ts` (`SEQUENCE_RESET_PERIODS`, `SequenceDtoSchema`, `CreateSequenceInputSchema`, `UpdateSequenceInputSchema`, `SequenceListResponseSchema`, `formatSequenceValue`, `computeSequencePeriodKey`), added `SEQUENCE_NOT_FOUND`/`SEQUENCE_NAME_TAKEN`/`SEQUENCE_DISABLED` to `packages/shared/src/errors.ts`, and added `defaultValue`/`autoSequence` to `CatalogFieldSchema` (`packages/shared/src/catalog.ts`).
- Added migration `apps/server/src/db/migrations/012_sequences.ts` (`_sys_sequences`, `_sys_sequence_counters`), `SequenceError`, `SequenceService`, and `/meta/sequences` CRUD routes (`apps/server/src/routes/sequences.ts`).
- Updated `apps/server/src/metadata/field-types.ts`, `metadata/service.ts`, `rebuild/differ.ts`, `rebuild/planner.ts`, and `rebuild/executor.ts` for `defaultValue` validation, `sequenceId` verification, mutual exclusivity, and `metadata_only` classification.
- Updated `apps/server/src/data/validate.ts`, `data/service.ts`, `data/catalog.ts`, `scripting/dispatcher.ts`, `scripting/compiler.ts`, `scripting/worker.ts`, `scripting/sdk-handlers.ts`, `scripting/typegen.ts`, `actions/executor.ts`, and `wizards/executor.ts` for blank-required-text guard, persistent defaults, transactional auto-sequencing, `/catalog` exposure, and `seq.next(name)`.
- Added `apps/web/src/lib/api/sequences.ts`, `SequenceEditorDialog.tsx`, `builder-sequences.tsx`, `/builder/sequences` nav & route, `FieldDefaultsEditor` in `field-config-editors.tsx` + `FieldEditorDialog.tsx` + `draft.ts` + `edit-operations.ts`, Record Form `defaultValue` pre-fill & `autoSequence` placeholder/validation, and 100% EN/AR translations (`en.json`, `ar.json`).
- Added server gate tests `apps/server/test/m7.5a.defaults-sequences.gate.test.ts` (`D37`–`D46`), web unit tests `apps/web/src/test/m7.5a.gate.test.tsx` (`V61`–`V64`), and E2E gate suite `apps/web/e2e/m7.5a.defaults-sequences.spec.ts` (`M31`–`M34`).

**Tested (Full M7.5a Gate against fresh Postgres):**

- `pnpm format && pnpm format:check && pnpm typecheck && pnpm lint && pnpm verify:gate && pnpm build` — **PASSED** (`504/504` scenarios, `0` violations, `0` lint errors).
- `pnpm --filter @erp/shared test && pnpm --filter @erp/server test -- --maxWorkers=2 && TZ=Pacific/Auckland pnpm --filter web test` — **PASSED** (`1` shared in `1` file, `465` server in `63` files, `76` web unit in `17` files).
- `docker compose down -v && docker compose up -d --wait && SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test --workers=2 --fail-on-flaky-tests` — **PASSED** (`153 passed (5.2m)`, `0` flaky).
- `SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test e2e/m7.5a.defaults-sequences.spec.ts --repeat-each=2 --fail-on-flaky-tests` — **PASSED** (`8 passed (25.1s)`, `0` flaky).

**Decisions made:** (also added to decisions.md? yes — atomic Postgres sequence upsert, `metadata_only` classification for `defaultValue`/`sequenceId`, `/catalog` exposure without `sequenceId` leakage, and `seq.next(name)` over the SAB bridge.)

**Open questions for Owner:** Approve commit & push of `M7.5a`, confirm GitHub Actions CI green.

**Test totals:** server `465 tests in 63 files`, shared `1 tests in 1 files`, web unit `76 tests in 17 files`, web E2E `153 tests in 16 files`.

## T7.5b.0–T7.5b.4 — M7.5b Record History (Audit Trail) & Soft Delete (Archive & Restore) — 2026-12-01

**Built:**

- Archived `docs/briefs/M7.5b.md`, registered `D01`–`D56`, `V01`–`V68`, `M01`–`M38` in `scripts/verify-gate.mjs` (`522/522`), and updated `docs/PROJECT_MEMORY.md` (closing `M7.5a` `2d17c68` and setting next migration `014`).
- Updated `packages/shared` (`metadata.ts`, `catalog.ts`, `data.ts`, `errors.ts`): `softDelete` on `ModelSettingsSchema` / `UpdateModelSettingsInputSchema` / `CatalogModelSchema`, `RECORD_HISTORY_ACTIONS`, `RecordHistoryEntrySchema`, `RecordHistoryListResponseSchema`, `ARCHIVED_FILTER_VALUES`, `DataRecordSchema.archivedAt`, and `RECORD_ARCHIVED` / `RECORD_NOT_ARCHIVED` / `SOFT_DELETE_NOT_ENABLED`.
- Added migration `apps/server/src/db/migrations/013_history_and_archives.ts` (`_sys_record_history` with `clock_timestamp()` default & `_sys_record_archives`), `apps/server/src/data/history.ts` (`computeFieldDiff`, `insertRecordHistory`, `listRecordHistory`), `softDelete` preservation in `metadata/settings.ts`, `ModelRuntime.softDelete` & `CatalogModel.softDelete`, transactional history & archive/restore in `data/service.ts` / `data/query.ts` / `data/permissions.ts` / `routes/data.ts`, and `actor.id` propagation in `scripting/dispatcher.ts`.
- Added web support (`lib/api/data.ts`, `lib/query-keys.ts`, `ModelSettingsPanel.tsx` + `model-settings.ts`, `list-state.ts` + `useRecordList.ts` + `record-list.tsx` + `DataTable.tsx`, `history-helpers.ts`, `RecordHistoryPanel.tsx`, `RecordDialogs.tsx`, `record-form.tsx`, and 100% EN/AR translations in `en.json` / `ar.json`).
- Added server gate tests `apps/server/test/m7.5b.history-soft-delete.gate.test.ts` (`D47`–`D56`), web unit tests `apps/web/src/test/m7.5b.gate.test.tsx` (`V65`–`V68`), and E2E gate suite `apps/web/e2e/m7.5b.history-soft-delete.spec.ts` (`M35`–`M38`).

**Tested (Full M7.5b Gate against fresh Postgres):**

- `pnpm format && pnpm format:check && pnpm typecheck && pnpm lint && pnpm verify:gate && pnpm build` — **PASSED** (`522/522` scenarios, `0` violations, `0` lint errors).
- `pnpm --filter @erp/shared test && pnpm --filter @erp/server test -- --maxWorkers=2 && TZ=Pacific/Auckland pnpm --filter web test` — **PASSED** (`1` shared in `1` file, `475` server in `64` files, `80` web unit in `18` files).
- `docker compose down -v && docker compose up -d --wait && SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test --workers=2 --fail-on-flaky-tests` — **PASSED** (`157 passed`, `0` flaky).
- `SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test e2e/m7.5b.history-soft-delete.spec.ts --repeat-each=2 --fail-on-flaky-tests` — **PASSED** (`8 passed (20.0s)`, `0` flaky).

**Decisions made:** (also added to decisions.md? yes — sidecar `_sys_record_archives` & `_sys_record_history` with `clock_timestamp()`, logical `apiName` diffs with preserved hard-delete audit trail, and `softDelete` archive/restore + `If-Match` semantics.)

**Open questions for Owner:** Approve commit & push of `M7.5b`, confirm GitHub Actions CI green.

**Test totals:** server `475 tests in 64 files`, shared `1 tests in 1 files`, web unit `80 tests in 18 files`, web E2E `157 tests in 17 files`.

## T7.5c.0–T7.5c.4 — M7.5c Status Workflows (State Machines, Guards, Locked States & Transition Actions) — 2026-12-01

**Built:**

- Archived `docs/briefs/M7.5c.md`, registered `D01`–`D66`, `V01`–`V72`, `M01`–`M42` in `scripts/verify-gate.mjs` (`540/540`), and updated `docs/PROJECT_MEMORY.md` (closing `M7.5b` `569a0fd` and setting next migration `015`).
- Created `packages/shared/src/workflows.ts` (`WorkflowTransitionSchema`, `WorkflowDtoSchema`, `UpsertWorkflowInputSchema`, `CatalogWorkflowTransitionSchema`, `CatalogWorkflowSchema`, `WorkflowTransitionExecuteInputSchema`, `WorkflowTransitionExecuteResponseSchema`), re-exported via `packages/shared/src/index.ts`, added `workflow` to `CatalogModelSchema` (`catalog.ts`), and added 6 workflow error codes to `errors.ts`.
- Added migration `apps/server/src/db/migrations/014_workflows.ts` (`_sys_workflows`), `apps/server/src/workflows/errors.ts`, `apps/server/src/workflows/service.ts` (`WorkflowService`), `apps/server/src/workflows/executor.ts` (`WorkflowExecutor`), and `apps/server/src/routes/workflows.ts` (`GET/PUT/DELETE /meta/models/:modelId/workflow`).
- Wired `ModelRuntime.workflow` (`data/runtime.ts`), role-filtered `workflow` in `CatalogService` (`data/catalog.ts`), `RecordService` enforcement (`initialState`, `WORKFLOW_STATE_PROTECTED`, `RECORD_STATE_LOCKED` on update/delete/archive, `lockRecordForWorkflow`, `applyWorkflowStateUpdate`), `POST /data/:app/:model/:id/transitions/:transitionName` (`routes/data.ts`), and shared `ModelRuntimeCache` + `WorkflowError` handling (`app.ts`).
- Added web support (`lib/api/workflows.ts`, `lib/query-keys.ts`, `workflow-helpers.ts`, `WorkflowStatusBar.tsx`, `record-form.tsx` locked-state banner & protected status field, `ModelWorkflowCard.tsx`, `WorkflowTransitionDialog.tsx`, `builder-model-detail.tsx`, and 100% EN/AR i18n parity in `en.json` / `ar.json`).
- Added server gate tests `apps/server/test/m7.5c.workflows.gate.test.ts` (`D57`–`D66`), web unit tests `apps/web/src/test/m7.5c.gate.test.tsx` (`V69`–`V72`), E2E gate suite `apps/web/e2e/m7.5c.workflows.spec.ts` (`M39`–`M42`), and `docs/reviews/M7.5c.md` (`accepted pending CI`).

**Tested (Full M7.5c Gate against fresh Postgres):**

- `pnpm format && pnpm format:check && pnpm typecheck && pnpm lint && pnpm verify:gate && pnpm build` — **PASSED** (`540/540` scenarios, `0` violations, `0` lint errors).
- `pnpm --filter @erp/shared test && pnpm --filter @erp/server exec vitest run --maxWorkers=2 && TZ=Pacific/Auckland pnpm --filter web test` — **PASSED** (`1` shared in `1` file, `485` server in `65` files, `84` web unit in `19` files).
- `docker compose down -v && docker compose up -d --wait && SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test --workers=2 --fail-on-flaky-tests` — **PASSED** (`161 passed (5.1m)`, `0` flaky).
- `SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test e2e/m7.5c.workflows.spec.ts --repeat-each=2 --fail-on-flaky-tests` — **PASSED** (`8 passed (19.1s)`, `0` flaky).

**Decisions made:** (also added to decisions.md? yes — `_sys_workflows` & `C38` data-layer boundary via `RecordService`, running transition `action` scripts before state-lock update in the same transaction, and role-filtered `workflow` in `GET /catalog`.)

**Open questions for Owner:** Approve commit & push of `M7.5c`, confirm GitHub Actions CI green.

**Test totals:** server `485 tests in 65 files`, shared `1 tests in 1 files`, web unit `84 tests in 19 files`, web E2E `161 tests in 18 files`.

## T7.5d.0–T7.5d.4 — M7.5d Transactional Outbox, Background Jobs & Scheduled Scripts — 2026-12-01

**Built:**

- Archived `docs/briefs/M7.5d.md`, registered `T50`–`T59`, `V73`–`V76`, `M43`–`M46` in `scripts/verify-gate.mjs` (`558/558`), and updated `docs/PROJECT_MEMORY.md` (closing `M7.5c` `269a82f` and setting next migration `016`).
- Created `packages/shared/src/jobs.ts` (`JOB_STATUSES`, `JOB_KINDS`, pure 5-field UTC cron parser `validateCronExpression` & `getNextCronRun`, and Zod DTOs/input schemas), re-exported via `packages/shared/src/index.ts`, added `"scheduled"` to `SCRIPT_TRIGGERS` (`scripting.ts`), and added 5 job/schedule error codes to `errors.ts`.
- Added migration `apps/server/src/db/migrations/015_jobs_and_schedules.ts` (`_sys_scheduled_jobs`, `_sys_jobs`, `(status, run_at)` index, partial unique `uq_sys_jobs_active_dedupe` index), registered in `migrate.ts` & `client.ts`, and added `JOB_WORKER_ENABLED`/`JOB_POLL_INTERVAL_MS`/`JOB_LEASE_TIMEOUT_MS` to `config.ts` & `index.ts`.
- Built `apps/server/src/jobs/errors.ts` (`JobError`), `apps/server/src/jobs/service.ts` (`JobService` with `ON CONFLICT DO NOTHING` `dedupeKey` idempotency, schedule CRUD + `baseRevision`, `runScheduleNow`, `retryJob`, `cancelJob`), `apps/server/src/jobs/worker.ts` (`JobWorker` with `reclaimStaleLeases`, `tickScheduler`, `processNextJob` via `FOR UPDATE SKIP LOCKED`, exponential backoff, dead-lettering, and `_sys_script_logs`), and `apps/server/src/routes/jobs.ts` (`/meta/schedules*`, `/admin/jobs*`) wired into `app.ts`.
- Extended Scripting SDK (`compiler.ts`, `worker.ts`, `sdk-handlers.ts`, `typegen.ts`) with `jobs.enqueue(scriptName, payload?, options?)` as the 8th parameter of `__sm_script_entry` (blocked in `dryRun: true` and read-only `field_change` hooks with `SCRIPT_READ_ONLY`).
- Added web support (`lib/api/jobs.ts`, `lib/query-keys.ts`, `script-editor-helpers.ts` `"scheduled"` template, `ScheduleEditorDialog.tsx`, `builder-schedules.tsx`, `jobs-helpers.ts`, `JobDetailDialog.tsx`, `settings-jobs.tsx`, `BuilderShell.tsx`, `SettingsShell.tsx`, `router.tsx`, and 100% EN/AR i18n parity in `en.json` / `ar.json`).
- Added server gate tests `apps/server/test/m7.5d.jobs-outbox.gate.test.ts` (`T50`–`T59`), web unit tests `apps/web/src/test/m7.5d.gate.test.tsx` (`V73`–`V76`), E2E gate suite `apps/web/e2e/m7.5d.jobs-schedules.spec.ts` (`M43`–`M46`), and `docs/reviews/M7.5d.md` (`accepted pending CI`).

**Tested (Full M7.5d Gate against fresh Postgres):**

- `pnpm format && pnpm format:check && pnpm typecheck && pnpm lint && pnpm verify:gate && pnpm build` — **PASSED** (`558/558` scenarios, `0` violations, `0` lint errors).
- `pnpm --filter @erp/shared test && pnpm --filter @erp/server exec vitest run --maxWorkers=2 && TZ=Pacific/Auckland pnpm --filter web test` — **PASSED** (`1` shared in `1` file, `495` server in `66` files, `88` web unit in `20` files).
- `docker compose down -v && docker compose up -d --wait && SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test --workers=2 --fail-on-flaky-tests` — **PASSED** (`165 passed`, `0` flaky).
- `SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test e2e/m7.5d.jobs-schedules.spec.ts --repeat-each=2 --fail-on-flaky-tests` — **PASSED** (`8 passed (29.7s)`, `0` flaky).

**Decisions made:** (also added to decisions.md? yes — native Postgres transactional outbox with `SKIP LOCKED` & partial unique `dedupe_key` index, pure UTC 5-field cron parser in `@erp/shared`, `jobs.enqueue` over SAB bridge with `ON CONFLICT DO NOTHING`, and `JOB_WORKER_ENABLED` defaulting to `false` in `NODE_ENV === "test"`.)

**Open questions for Owner:** Approve commit & push of `M7.5d`, confirm GitHub Actions CI green.

**Test totals:** server `495 tests in 66 files`, shared `1 tests in 1 files`, web unit `88 tests in 20 files`, web E2E `165 tests in 19 files`.

## T7.5e.0–T7.5e.4 — M7.5e Notifications (In-App Inbox & Transactional Outbox SMTP Email) — 2026-12-01

**Built:**

- Archived `docs/briefs/M7.5e.md`, registered `T60`–`T67`, `V77`–`V80`, `M47`–`M50` in `scripts/verify-gate.mjs` (`574/574`), and updated `docs/PROJECT_MEMORY.md` (closing `M7.5d` `9c0a465` and setting next migration `017`).
- Created `packages/shared/src/notifications.ts` (`NOTIFICATION_VARIANTS`, `NotificationDtoSchema`, `NotificationListResponseSchema`, `UnreadCountResponseSchema`, `MarkReadResponseSchema`, `MarkAllReadResponseSchema`, `SmtpStatusDtoSchema`, `SendTestEmailInputSchema`, `SendTestEmailResponseSchema`, `SafeNotificationLinkSchema`), re-exported via `index.ts`, added `"email"` to `JOB_KINDS` (`jobs.ts`), and added 3 notification error codes (`errors.ts`).
- Installed `nodemailer` + `@types/nodemailer` in `apps/server` (logged in `docs/decisions.md`), added migration `apps/server/src/db/migrations/016_notifications.ts` (`_sys_notifications` + indexes), registered in `migrate.ts` & `client.ts`, and added `SMTP_*` env vars to `config.ts` & `.env.example`.
- Built `apps/server/src/notifications/errors.ts` (`NotificationError`), `apps/server/src/notifications/mailer.ts` (`Mailer`, `SmtpMailer`, `CaptureMailer`, `createMailer`), `apps/server/src/notifications/service.ts` (`NotificationService`, `sendInAppNotification`, `enqueueEmailJob`), `apps/server/src/routes/notifications.ts` (`/me/notifications*`, `/admin/notifications/*`), and `JobWorker` `"email"` delivery + backoff/dead-lettering (`jobs/worker.ts`, `app.ts`, `index.ts`).
- Extended Scripting SDK (`compiler.ts`, `worker.ts`, `sdk-handlers.ts`, `typegen.ts`) with `notify.send` and `notify.email` as the 9th parameter of `__sm_script_entry` (blocked in `dryRun: true` and read-only `field_change` hooks with `SCRIPT_READ_ONLY`).
- Added web support (`lib/api/notifications.ts`, `lib/query-keys.ts`, `notifications-helpers.ts`, `NotificationBell.tsx`, `AppShell.tsx`, `settings-notifications.tsx`, `SettingsShell.tsx`, `router.tsx`, and 100% EN/AR i18n parity in `en.json` / `ar.json`).
- Added server gate tests `apps/server/test/m7.5e.notifications.gate.test.ts` (`T60`–`T67`), web unit tests `apps/web/src/test/m7.5e.gate.test.tsx` (`V77`–`V80`), E2E gate suite `apps/web/e2e/m7.5e.notifications.spec.ts` (`M47`–`M50`), and `docs/reviews/M7.5e.md` (`accepted pending CI`).

**Tested (Full M7.5e Gate against fresh Postgres):**

- `pnpm format && pnpm format:check && pnpm typecheck && pnpm lint && pnpm verify:gate && pnpm build` — **PASSED** (`574/574` scenarios, `0` violations, `0` lint errors).
- `pnpm --filter @erp/shared test && pnpm --filter @erp/server exec vitest run --maxWorkers=2 && TZ=Pacific/Auckland pnpm --filter web test` — **PASSED** (`1` shared in `1` file, `503` server in `67` files, `92` web unit in `21` files).
- `docker compose down -v && docker compose up -d --wait && NODE_ENV=test SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test --workers=2 --fail-on-flaky-tests` — **PASSED** (`169 passed`, `0` flaky).
- `NODE_ENV=test SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test e2e/m7.5e.notifications.spec.ts --repeat-each=2 --fail-on-flaky-tests` — **PASSED** (`8 passed`, `0` flaky).

**Decisions made:** (also added to decisions.md? yes — `nodemailer` behind `Mailer` interface with `SmtpMailer`/`CaptureMailer` fallback.)

**Open questions for Owner:** Approve commit & push of `M7.5e`, confirm GitHub Actions CI green.

**Test totals:** server `503 tests in 67 files`, shared `1 tests in 1 files`, web unit `92 tests in 21 files`, web E2E `169 tests in 20 files`.

## M7.5f — Record Attachments (Storage Abstraction, Security Limits & UI) (2026-12-01)

- **Built:** Shared attachment contracts & error codes (`packages/shared/src/attachments.ts`, `errors.ts`), migration `017_attachments.ts` (`_sys_attachments`), `@fastify/multipart` & `@aws-sdk/client-s3` integration, `AttachmentStorage` (`LocalDiskStorage` + `S3Storage`), `MalwareScanner` (`NoopMalwareScanner`), `AttachmentService` (`sanitizeFilename`, permissions, `applyCompanyScope`, archived/locked checks, size/MIME/scan limits, SHA-256), `/data/:app/:model/:id/attachments*` routes, `apps/web/src/lib/api/attachments.ts`, `attachments-helpers.ts`, `RecordAttachmentsPanel.tsx` on `record-form.tsx`, and EN/AR translations.
- **Tests:** `pnpm format:check && pnpm typecheck && pnpm lint && pnpm verify:gate` (`590/590`), `pnpm build`, `@erp/shared` (`1/1`), `@erp/server` (`512/512` in 68 files incl. `D67`–`D74`), `web` unit (`96/96` in 22 files incl. `V81`–`V84`), and fresh-Postgres Playwright E2E (`NODE_ENV=test`, `173/173` in 21 files incl. `M51`–`M54` with `--repeat-each=2` and axe-core LTR/RTL).
- **Deferred:** ClamAV/external antivirus daemon adapter, image thumbnails / inline PDF preview, chunked/resumable uploads, and attachment-type model fields (`docs/deferred.md`).
- **Open questions for Owner:** Approve commit & push of `M7.5f`, confirm GitHub Actions CI green.

**Test totals:** server `512 tests in 68 files`, shared `1 test in 1 file`, web unit `96 tests in 22 files`, web E2E `173 tests in 21 files`.

## T7.5g.0–T7.5g.4 — M7.5g Print Templates & PDF Generation (Arabic & RTL Ready) — 2026-12-01

**Built:**

- Archived `docs/briefs/M7.5g.md`, registered `D01`–`D82`, `V01`–`V88`, `M01`–`M58` in `scripts/verify-gate.mjs` (`606/606`), and updated `docs/PROJECT_MEMORY.md` (closing `M7.5f` `e6f4994` and setting next migration `019`).
- Created `packages/shared/src/print-templates.ts` (`PRINT_PAPER_SIZES`, `PRINT_ORIENTATIONS`, `PRINT_DIRECTIONS`, `escapeHtml`, `renderPrintTemplate`, `stripDangerousHtml`, `buildPrintDocumentHtml` with strict CSP & Arabic font stack, and Zod DTO/input schemas), re-exported via `index.ts`, added `printTemplates` to `CatalogModelSchema` (`catalog.ts`), and added `PRINT_TEMPLATE_NOT_FOUND`, `PRINT_TEMPLATE_NAME_TAKEN`, `PDF_RENDER_FAILED` (`errors.ts`).
- Installed `playwright-core@^1.65.1` in `apps/server` (logged in `docs/decisions.md`), added migration `apps/server/src/db/migrations/018_print_templates.ts` (`_sys_print_templates`), registered in `migrate.ts` & `client.ts`.
- Built `apps/server/src/print/errors.ts` (`PrintTemplateError`), `apps/server/src/print/pdf.ts` (`PdfRenderer`, `ChromiumPdfRenderer` with isolated context, non-`data:` request abort, 15s timeout, `close()`), `apps/server/src/print/service.ts` (`PrintTemplateService` using `RecordService.getRecord` / `applyCompanyScope`), `apps/server/src/routes/print-templates.ts` (`/meta/print-templates*` & `/data/:app/:model/:id/print/:templateName`), and exposed enabled `printTemplates` in `CatalogService` (`data/catalog.ts`) within `K10`.
- Added web support (`lib/api/print-templates.ts`, `lib/query-keys.ts`, `print-helpers.ts`, `PrintTemplateEditorDialog.tsx`, `ModelPrintTemplatesCard.tsx`, `builder-model-detail.tsx`, `RecordPrintMenu.tsx`, `record-form.tsx`, and 100% EN/AR i18n parity in `en.json` / `ar.json`).
- Added server gate tests `apps/server/test/m7.5g.print-templates.gate.test.ts` (`D75`–`D82`), web unit tests `apps/web/src/test/m7.5g.gate.test.tsx` (`V85`–`V88`), E2E gate suite `apps/web/e2e/m7.5g.print-templates.spec.ts` (`M55`–`M58`), and `docs/reviews/M7.5g.md` (`accepted pending CI`).

**Tested (Full M7.5g Gate against fresh Postgres):**

- `pnpm format && pnpm format:check && pnpm typecheck && pnpm lint && pnpm verify:gate && pnpm build` — **PASSED** (`606/606` scenarios, `0` violations, `0` lint errors).
- `pnpm --filter @erp/shared test && pnpm --filter @erp/server exec vitest run --maxWorkers=2 && TZ=Pacific/Auckland pnpm --filter web test` — **PASSED** (`1` shared in `1` file, `520` server in `69` files, `100` web unit in `23` files).
- `docker compose down -v && docker compose up -d --wait && NODE_ENV=test SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test --workers=2 --fail-on-flaky-tests` — **PASSED** (`177 passed (6.4m)`, `0` flaky).
- `NODE_ENV=test SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test e2e/m7.5g.print-templates.spec.ts --repeat-each=2 --fail-on-flaky-tests` — **PASSED** (`8 passed (19.4s)`, `0` flaky).

**Decisions made:** (also added to decisions.md? yes — `playwright-core` behind `PdfRenderer`, zero-dependency Mustache renderer & CSP in `@erp/shared`, and `_sys_print_templates` + `<iframe sandbox="" srcDoc>` previews.)

**Open questions for Owner:** Approve commit & push of `M7.5g`, confirm GitHub Actions CI green.

**Test totals:** server `520 tests in 69 files`, shared `1 test in 1 file`, web unit `100 tests in 23 files`, web E2E `177 tests in 22 files`.

## T7.5h.0–T7.5h.4 — M7.5h CSV Import & Export (Streaming, Dry-Run, Row-Level Errors & Excel-Safe Arabic UTF-8) — 2026-12-02

**Built:**

- Archived `docs/briefs/M7.5h.md`, registered `D01`–`D90`, `V01`–`V92`, `M01`–`M62` in `scripts/verify-gate.mjs` (`622/622`), and updated `docs/PROJECT_MEMORY.md` (closing `M7.5g` `b6f0dff`).
- Created `packages/shared/src/csv.ts` (`CSV_UTF8_BOM`, `MAX_CSV_IMPORT_ROWS = 5000`, `MAX_CSV_IMPORT_BYTES = 5 MiB`, `parseCsv`, `escapeCsvCell` with Excel formula-injection protection preserving valid negative numeric strings, `formatCsvRow`, `CsvImportRowErrorSchema`, `CsvImportResultSchema`), re-exported via `packages/shared/src/index.ts`, and added `CSV_INVALID`, `CSV_TOO_LARGE`, `IMPORT_VALIDATION_FAILED` to `packages/shared/src/errors.ts`.
- Built `apps/server/src/data/csv.ts` (`CsvService`: streaming `exportCsvStream` via `QueryService.listRecords` with UTF-8 BOM + 200-row batches up to 50,000 rows; transactional `importCsv` with per-row `SAVEPOINT` via `ScriptDispatcher.createRecordWithHooks` enforcing validation, defaults, sequences, rules, workflow `initialState`, hooks, and history, with atomic rollback on `dryRun=true` or any row error), registered `text/csv` parser in `apps/server/src/app.ts`, added CSV error codes to `apps/server/src/data/errors.ts`, and wired `GET /data/:app/:model/export.csv` & `POST /data/:app/:model/import` (before `/:id` routes) in `apps/server/src/routes/data.ts`.
- Added web support (`apps/web/src/lib/api/csv.ts`, `apps/web/src/features/records/csv-helpers.ts`, `apps/web/src/features/records/CsvImportDialog.tsx`, Export/Import toolbar buttons in `apps/web/src/routes/record-list.tsx`, and 100% EN/AR i18n parity in `en.json` / `ar.json`).
- Added server gate tests `apps/server/test/m7.5h.csv.gate.test.ts` (`D83`–`D90`), web unit tests `apps/web/src/test/m7.5h.gate.test.tsx` (`V89`–`V92`), E2E gate suite `apps/web/e2e/m7.5h.csv.spec.ts` (`M59`–`M62`), and `docs/reviews/M7.5h.md` (`accepted pending CI`).

**Tested (Full M7.5h Gate against fresh Postgres):**

- `pnpm format && pnpm format:check && pnpm typecheck && pnpm lint && pnpm verify:gate && pnpm build` — **PASSED** (`622/622` scenarios, `0` violations, `0` lint errors).
- `pnpm --filter @erp/shared test && pnpm --filter @erp/server exec vitest run --maxWorkers=2 && TZ=Pacific/Auckland pnpm --filter web test` — **PASSED** (`1` shared in `1` file, `528` server in `70` files, `104` web unit in `24` files).
- `docker compose down -v && docker compose up -d --wait && NODE_ENV=test SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test --workers=2 --fail-on-flaky-tests` — **PASSED** (`181 passed (5.7m)`, `0` flaky).
- `NODE_ENV=test SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test e2e/m7.5h.csv.spec.ts --repeat-each=2 --fail-on-flaky-tests` — **PASSED** (`8 passed (18.2s)`, `0` flaky).

**Decisions made:** (also added to decisions.md? yes — zero-dependency RFC 4180 CSV engine & formula-safe formatter in `@erp/shared`, streaming export via `QueryService.listRecords` + `SAVEPOINT` import via `ScriptDispatcher.createRecordWithHooks`, and Fastify `text/csv` parser + `400 IMPORT_VALIDATION_FAILED` envelope.)

**Open questions for Owner:** Approve commit & push of `M7.5h`, confirm GitHub Actions CI green.

**Test totals:** server `528 tests in 70 files`, shared `1 test in 1 file`, web unit `104 tests in 24 files`, web E2E `181 tests in 23 files`.

## T7.5i.0–T7.5i.3 — M7.5i Kanban & Calendar Views — 2026-12-02

**Built:**

- Archived `docs/briefs/M7.5i.md`, extended `scripts/verify-gate.mjs` (`V01`–`V96`, `M01`–`M66`, `630/630` scenarios), and updated `docs/PROJECT_MEMORY.md` (closing `M7.5h` `ef583bc`).
- Created `apps/web/src/features/records/views-helpers.ts` (`RECORD_VIEW_MODES`, `getEligibleKanbanFields`, `getEligibleCalendarFields`, `groupRecordsForKanban`, `resolveKanbanCardMove`, `parseCalendarMonth`, `formatCalendarMonthParam`, `shiftCalendarMonth`, `buildCalendarMonthGrid`, `buildCalendarRangeFilter`, `bucketRecordsByCalendarDay`).
- Extended `apps/web/src/features/records/list-state.ts` (`view`, `groupBy`, `dateField`, `month` with catalog validation and default-omission) and `apps/web/src/features/records/useRecordList.ts` (`limitOverride`, `extraFilterAst`).
- Created `apps/web/src/features/records/KanbanBoardView.tsx` (workflow-aware + keyboard-accessible "Move to…" `DropdownMenu` + HTML5 drag-and-drop + `If-Match` + `confirm` dialog support) and `apps/web/src/features/records/CalendarMonthView.tsx` (accessible `grid`/`row`/`gridcell` month grid, Prev/Today/Next, `ar-EG-u-nu-latn` / `en-US` formatting, `+N more` overflow).
- Integrated `Table | Kanban | Calendar` segmented view switcher and `groupBy` picker into `apps/web/src/routes/record-list.tsx` with 100% EN/AR i18n parity in `en.json` / `ar.json`.
- Added web unit gate tests `apps/web/src/test/m7.5i.gate.test.tsx` (`V93`–`V96`), E2E gate suite `apps/web/e2e/m7.5i.views.spec.ts` (`M63`–`M66`), and `docs/reviews/M7.5i.md` (`accepted pending CI`).

**Tested (Full M7.5i Gate against fresh Postgres):**

- `pnpm format && pnpm format:check && pnpm typecheck && pnpm lint && pnpm verify:gate && pnpm build` — **PASSED** (`630/630` scenarios, `0` violations, `0` lint errors).
- `pnpm --filter @erp/shared test && pnpm --filter @erp/server exec vitest run --maxWorkers=2 && TZ=Pacific/Auckland pnpm --filter web test` — **PASSED** (`1` shared in `1` file, `528` server in `70` files, `108` web unit in `25` files).
- `docker compose down -v && docker compose up -d --wait && set -a && source .env && set +a && NODE_ENV=test SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test --workers=2 --fail-on-flaky-tests` — **PASSED** (`185 passed (6.4m)`, `0` flaky).
- `NODE_ENV=test SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test e2e/m7.5i.views.spec.ts --repeat-each=2 --fail-on-flaky-tests` — **PASSED** (`8 passed (23.4s)`, `0` flaky).

**Decisions made:** (also added to decisions.md? yes — zero-dependency URL-synced view switcher with default-omission, workflow-aware + keyboard-accessible Kanban card moves with `If-Match`, and pure UTC calendar math with `ar-EG-u-nu-latn` / `en-US` formatting.)

**Open questions for Owner:** Approve commit & push of `M7.5i`, confirm GitHub Actions CI green.

**Test totals:** server `528 tests in 70 files`, shared `1 test in 1 file`, web unit `108 tests in 25 files`, web E2E `185 tests in 24 files`.

## T7.5j.0–T7.5j.4 — M7.5j Arabic-Aware Full-Text & Fuzzy Search + Global Search (`Cmd/Ctrl+K`) — 2026-12-02

**Built:**

- Archived `docs/briefs/M7.5j.md`, extended `scripts/verify-gate.mjs` (`D01`–`D98`, `V01`–`V100`, `M01`–`M70`, `646/646` scenarios), and updated `docs/PROJECT_MEMORY.md` (closing `M7.5i` `b6be34a`, next migration `020`).
- Created `packages/shared/src/search.ts` (`MAX_SEARCH_QUERY_LENGTH = 200`, `normalizeSearchText`, `GlobalSearchHitSchema`, `GlobalSearchResponseSchema`), re-exported via `packages/shared/src/index.ts`.
- Created `apps/server/src/db/migrations/019_search_extensions.ts` (`pg_trgm`, `unaccent`, `public.sm_normalize_search`), registered in `apps/server/src/db/migrate.ts`.
- Created `apps/server/src/data/search.ts` (`buildTextSearchClause` + `GlobalSearchService`), integrated `?q=` into `apps/server/src/data/query.ts`, and registered `GET /data/search` (before `/:app/:model` routes) in `apps/server/src/routes/data.ts`.
- Created `apps/web/src/lib/api/search.ts` (`globalSearch`), extended `fetchRecordList` in `apps/web/src/lib/api/data.ts` with `q`, updated `useRecordList.ts`, `field-widgets.tsx`, and `filter-editors.tsx` to use `?q=`, built `apps/web/src/features/search/search-helpers.ts` & `GlobalSearchDialog.tsx` (`Cmd/Ctrl+K`, 200ms debounce, grouped hits, keyboard navigation), wired into `AppShell.tsx`, and added 100% EN/AR i18n parity in `en.json` / `ar.json`.
- Added server gate tests `apps/server/test/m7.5j.search.gate.test.ts` (`D91`–`D98`), web unit tests `apps/web/src/test/m7.5j.gate.test.tsx` (`V97`–`V100`), E2E gate suite `apps/web/e2e/m7.5j.search.spec.ts` (`M67`–`M70`), and `docs/reviews/M7.5j.md` (`accepted pending CI`).

**Tested (Full M7.5j Gate against fresh Postgres):**

- `pnpm format && pnpm format:check && pnpm typecheck && pnpm lint && pnpm verify:gate && pnpm build` — **PASSED** (`646/646` scenarios, `0` violations, `0` lint errors).
- `pnpm --filter @erp/shared test && pnpm --filter @erp/server exec vitest run --maxWorkers=2 && TZ=Pacific/Auckland pnpm --filter web test` — **PASSED** (`1` shared in `1` file, `536` server in `71` files, `112` web unit in `26` files).
- `docker compose down -v && docker compose up -d --wait && set -a && source .env && set +a && NODE_ENV=test SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test --workers=2 --fail-on-flaky-tests` — **PASSED** (`189 passed (6.6m)`, `0` flaky).
- `NODE_ENV=test SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test e2e/m7.5j.search.spec.ts --repeat-each=2 --fail-on-flaky-tests` — **PASSED** (`8 passed (19.6s)`, `0` flaky).

**Decisions made:** (also added to decisions.md? yes — `019_search_extensions.ts` + `normalizeSearchText` parity, `?q=` `buildTextSearchClause` with digit-code fuzzy bypass, `GET /data/search` via `QueryService.listRecords`, and `GlobalSearchDialog` `Cmd/Ctrl+K` + `?q=` in list/pickers.)

**Open questions for Owner:** Approve commit & push of `M7.5j`, confirm GitHub Actions CI green.

**Test totals:** server `536 tests in 71 files`, shared `1 test in 1 file`, web unit `112 tests in 26 files`, web E2E `189 tests in 25 files`.

## T7.5k.0–T7.5k.4 — M7.5k User-Defined Indexes, Aggregates / Group By & Dashboards / Charts — 2026-12-02

**Built:**

- Archived `docs/briefs/M7.5k.md`, extended `scripts/verify-gate.mjs` (`D01`–`D106`, `V01`–`V104`, `M01`–`M74`, `662/662` scenarios), and updated `docs/PROJECT_MEMORY.md` (closing `M7.5j` `e70673f`, next migration `021`).
- Created `packages/shared/src/analytics.ts` (`AGGREGATE_FUNCTIONS`, `DATE_BUCKETS`, `AggregateQueryInputSchema`, `AggregateResultSchema`, `DASHBOARD_WIDGET_TYPES`, `DashboardWidgetSchema`, `DashboardDtoSchema`, `ModelIndexDtoSchema`, `CreateModelIndexInputSchema`), re-exported via `packages/shared/src/index.ts`, added `INDEX_NOT_FOUND`, `INDEX_NAME_TAKEN`, `DASHBOARD_NOT_FOUND`, `DASHBOARD_NAME_TAKEN` to `errors.ts`, and added `"missing_user_index"` to `metadata.ts`.
- Created `apps/server/src/db/migrations/020_indexes_and_dashboards.ts` (`_sys_indexes`, `_sys_dashboards`), registered in `migrate.ts` & `client.ts`.
- Created `apps/server/src/metadata/indexes.ts` (`ModelIndexService`), updated `verify.ts` (`missing_user_index`), updated `rebuild/executor.ts` (auto-drop user indexes referencing archived fields), and wired `/meta/models/:modelId/indexes*` in `routes/meta.ts`.
- Created `apps/server/src/data/aggregate.ts` (`AggregateService` with UTC `dateBucket`, exact `decimal`/`date` string precision, `compileFilterAst`, `_sys_record_archives`, and `applyCompanyScope`), wired `POST /data/:app/:model/aggregate` in `routes/data.ts`.
- Created `apps/server/src/dashboards/errors.ts`, `apps/server/src/dashboards/service.ts` (`DashboardService`), and `apps/server/src/routes/dashboards.ts` (`/meta/dashboards*` + runtime `GET /data/dashboards`), wired in `app.ts`.
- Created `apps/web/src/lib/api/analytics.ts`, `ModelIndexesCard.tsx`, `chart-helpers.ts`, `DashboardWidgetCard.tsx` (KPI, accessible SVG Bar & Donut charts, Summary Table, "View data table" toggle), `WidgetEditorDialog.tsx`, `builder-dashboards.tsx`, `builder-dashboard-editor.tsx`, and `company-dashboards.tsx`; wired NavLinks in `BuilderShell.tsx` & `AppShell.tsx`, routes in `router.tsx`, and 100% EN/AR i18n parity in `en.json` / `ar.json`.
- Added server gate tests `apps/server/test/m7.5k.indexes-dashboards.gate.test.ts` (`D99`–`D106`), web unit tests `apps/web/src/test/m7.5k.gate.test.tsx` (`V101`–`V104`), E2E gate suite `apps/web/e2e/m7.5k.indexes-dashboards.spec.ts` (`M71`–`M74`), and `docs/reviews/M7.5k.md` (`accepted pending CI`).

**Tested (Full M7.5k Gate against fresh Postgres):**

- `pnpm format && pnpm format:check && pnpm typecheck && pnpm lint && pnpm verify:gate && pnpm build` — **PASSED** (`662/662` scenarios, `0` violations, `0` lint errors).
- `pnpm --filter @erp/shared test && pnpm --filter @erp/server exec vitest run --maxWorkers=2 && TZ=Pacific/Auckland pnpm --filter web test` — **PASSED** (`1` shared in `1` file, `544` server in `72` files, `116` web unit in `27` files).
- `docker compose down -v && docker compose up -d --wait && set -a && source .env && set +a && NODE_ENV=test SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test --workers=2 --fail-on-flaky-tests` — **PASSED** (`193 passed (6.7m)`, `0` flaky).
- `NODE_ENV=test SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test e2e/m7.5k.indexes-dashboards.spec.ts --repeat-each=2 --fail-on-flaky-tests` — **PASSED** (`8 passed (20.8s)`, `0` flaky).

**Decisions made:** (also added to decisions.md? yes — zero-dependency analytics/SVG charts, `020_indexes_and_dashboards.ts`, `ixu_` indexes with `company_id` prefix & archive cleanup, `AggregateService` via `applyCompanyScope` with raw-expression sorting, and Builder/Runtime Dashboards.)

**Open questions for Owner:** Approve commit & push of `M7.5k`, confirm GitHub Actions CI green.

**Test totals:** server `544 tests in 72 files`, shared `1 test in 1 file`, web unit `116 tests in 27 files`, web E2E `193 tests in 26 files`.

## T7.5l.0–T7.5l.4 — M7.5l Webhooks, API Keys & Generated OpenAPI Documentation — 2026-12-02

**Built:**

- Archived `docs/briefs/M7.5l.md`, extended `scripts/verify-gate.mjs` (`U01`–`U20`, `V01`–`V108`, `M01`–`M78`, `678/678` scenarios), and updated `docs/PROJECT_MEMORY.md` (closing `M7.5k` `7095d74`, next migration `022`).
- Created `packages/shared/src/integrations.ts` (`API_KEY_SCOPES`, `WEBHOOK_EVENTS`, `ApiKeyDtoSchema`, `CreateApiKeyInputSchema`, `WebhookDtoSchema`, `CreateWebhookInputSchema`, `UpdateWebhookInputSchema`), re-exported via `index.ts`, added `"webhook"` to `JOB_KINDS`, added `"api_key_created"` / `"api_key_revoked"` to `AUTH_EVENT_TYPES`, and added integration error codes to `errors.ts`.
- Created `apps/server/src/db/migrations/021_integrations.ts` (`_sys_api_keys`, `_sys_webhooks`), registered in `migrate.ts` & `client.ts`.
- Created `apps/server/src/integrations/{errors,ssrf,api-keys,webhooks,openapi}.ts` and `apps/server/src/routes/integrations.ts`; wired `smk_` bearer auth & `read`/`write` scope enforcement in `auth/provider.ts` & `auth/stub.ts`, transactional outbox enqueue in `data/service.ts` & `workflows/executor.ts`, `kind: "webhook"` delivery in `jobs/worker.ts`, and `/admin/api-keys*`, `/admin/webhooks*`, `/meta/openapi.json`, `/data/openapi.json` in `app.ts`.
- Created `apps/web/src/lib/api/integrations.ts`, `integrations-helpers.ts`, `ApiKeysTab.tsx`, `WebhooksTab.tsx`, `OpenApiDocsTab.tsx`, and `settings-integrations.tsx`; wired into `SettingsShell.tsx`, `router.tsx`, `settings-security-log.tsx`, and `en.json` / `ar.json`.
- Added server gate tests `apps/server/test/m7.5l.integrations.gate.test.ts` (`U13`–`U20`), web unit tests `apps/web/src/test/m7.5l.gate.test.tsx` (`V105`–`V108`), E2E gate suite `apps/web/e2e/m7.5l.integrations.spec.ts` (`M75`–`M78`), and `docs/reviews/M7.5l.md` (`accepted pending CI`).

**Tested (Full M7.5l Gate against fresh Postgres):**

- `pnpm format && pnpm format:check && pnpm typecheck && pnpm lint && pnpm verify:gate && pnpm build` — **PASSED** (`678/678` scenarios, `0` violations, `0` lint errors).
- `pnpm --filter @erp/shared test && pnpm --filter @erp/server exec vitest run --maxWorkers=2 && TZ=Pacific/Auckland pnpm --filter web test` — **PASSED** (`1` shared in `1` file, `552` server in `73` files, `120` web unit in `28` files).
- `docker compose down -v && docker compose up -d --wait && set -a && source .env && set +a && NODE_ENV=test SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test --workers=2 --fail-on-flaky-tests` — **PASSED** (`197 passed (6.0m)`, `0` flaky).
- `NODE_ENV=test SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test e2e/m7.5l.integrations.spec.ts --repeat-each=2 --fail-on-flaky-tests` — **PASSED** (`8 passed (28.9s)`, `0` flaky).

**Decisions made:** (also added to decisions.md? yes — zero-dependency integrations, `021_integrations.ts`, user-bound scoped `smk_` API keys, transactional outbox HMAC-SHA256 webhooks with SSRF protection, dynamic OpenAPI 3.1.0, and `/settings/integrations` UI.)

**Open questions for Owner:** Approve commit & push of `M7.5l`, confirm GitHub Actions CI green.

**Test totals:** server `552 tests in 73 files`, shared `1 test in 1 file`, web unit `120 tests in 28 files`, web E2E `197 tests in 27 files`.

## T8a.0–T8a.4 — M8a App Packaging, Export/Import & Safe Versioned Upgrades — 2026-12-03

**Built:**

- Closed `M7.5l` (`8fa0fa9`) in `docs/reviews/M7.5l.md`, archived `docs/briefs/M8a.md`, extended `scripts/verify-gate.mjs` (`B01`–`B14`, `V01`–`V112`, `M01`–`M82`, `696/696` scenarios), and updated `docs/PROJECT_MEMORY.md` & `docs/PROJECT_STATE.md`.
- Created `packages/shared/src/packages.ts` (`SMAPP_FORMAT_VERSION = 1`, `SmappPackageSchema` with reserved `signature` slot for `M8b`, `canonicalizeSmappJson`, `compareSemver`, Export/Plan/Apply/History DTOs), re-exported via `packages/shared/src/index.ts`, and added `PACKAGE_INVALID`, `PACKAGE_MISSING_DEPENDENCY`, `PACKAGE_DOWNGRADE_BLOCKED`, `PACKAGE_CONFIRMATION_REQUIRED`, `PACKAGE_SCOPE_CONFLICT`, `PACKAGE_NOT_FOUND` to `errors.ts`.
- Created `apps/server/src/db/migrations/022_packages.ts` (`_sys_package_installs`), registered in `migrate.ts` & `client.ts`.
- Exported `applyModelChangeInTrx` from `apps/server/src/metadata/rebuild/executor.ts` and `createIndexInTrx` from `apps/server/src/metadata/indexes.ts`; created `apps/server/src/packages/{errors,exporter,planner,applier,history}.ts` and `apps/server/src/routes/packages.ts` wired into `app.ts` (`/meta/apps/:appId/export`, `/meta/packages/plan`, `/meta/packages/apply`, `/meta/packages/history`).
- Created `apps/web/src/lib/api/packages.ts`, `apps/web/src/features/builder/packages/{PackageExportCard,PackageImportCard,PackageHistoryTable}.tsx`, and `apps/web/src/routes/builder-packages.tsx`; wired `/builder/packages` in `BuilderShell.tsx`, `router.tsx`, `query-keys.ts`, and `en.json` / `ar.json` (100% key/placeholder parity).
- Added server gate tests `apps/server/test/m8a.packages.gate.test.ts` (`B05`–`B14`), web unit tests `apps/web/src/test/m8a.gate.test.tsx` (`V109`–`V112`), E2E gate suite `apps/web/e2e/m8a.packages.spec.ts` (`M79`–`M82`), and `docs/reviews/M8a.md` (`accepted pending CI`).

**Tested (Full M8a Gate against fresh Postgres):**

- `pnpm format && pnpm format:check && pnpm typecheck && pnpm lint && pnpm verify:gate && pnpm build` — **PASSED** (`696/696` scenarios, `0` violations, `0` lint errors).
- `pnpm --filter @erp/shared test && pnpm --filter @erp/server exec vitest run --maxWorkers=2 && TZ=Pacific/Auckland pnpm --filter web test` — **PASSED** (`1` shared in `1` file, `562` server in `74` files, `124` web unit in `29` files).
- `NODE_ENV=test SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test e2e/m8a.packages.spec.ts --repeat-each=2 --workers=1 --fail-on-flaky-tests` — **PASSED** (`8 passed (29.8s)`, `0` flaky).
- `docker compose down -v && docker compose up -d --wait && set -a && source .env && set +a && NODE_ENV=test SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test --workers=2 --fail-on-flaky-tests` — **PASSED** (`201 passed (7.7m)`, `0` flaky).

**Decisions made:** (also added to decisions.md? yes — zero-dependency `.smapp` packaging, `022_packages.ts`, pure logical `.smapp` format v1 with reserved `signature` slot for `M8b`, and additive-only M2 upgrades with TOCTOU re-plan, `_sys_script_versions` snapshots, and non-destructive permissions.)

**Open questions for Owner:** Approve commit & push of `M8a`, confirm GitHub Actions CI green.

**Test totals:** server `562 tests in 74 files`, shared `1 test in 1 file`, web unit `124 tests in 29 files`, web E2E `201 tests in 28 files`.

## M8b — Ed25519 Signed & Locked Paid Apps, Safe Additive Extensions & Offline License Keys — 2026-12-03

**Built:**

- **Governance & Registry (`T8b.0`):** Closed `M8a` (`4ab1934`) in `docs/reviews/M8a.md`, archived `docs/briefs/M8b.md`, updated `docs/PROJECT_MEMORY.md` & `docs/PROJECT_STATE.md`, and registered `B15`–`B24`, `V113`–`V116`, and `M83`–`M86` in `scripts/verify-gate.mjs` (`714` scenarios).
- **Shared Contracts (`T8b.1`):** Extended `packages/shared/src/packages.ts`, `metadata.ts`, `scripting.ts`, `sequences.ts`, `rules.ts`, `actions.ts`, `wizards.ts`, `workflows.ts`, `print-templates.ts`, `analytics.ts`, `jobs.ts`, and `errors.ts` with `SmappSignatureSchema`, `getSmappSigningPayload`, sealed `SmappScriptSchema`, `SmappLicensePayloadSchema`, `SmappLicenseTokenSchema`, `AppLicenseDtoSchema`, `UpsertAppLicenseInputSchema`, optional lock/managed DTO flags, and 7 M8b error codes.
- **Server Engine & CLIs (`T8b.2`):** Added migration `023_signed_locked_packages.ts` (`_sys_app_licenses`, `is_locked`, `publisher_key_id`, `publisher_name`, `requires_license`, `package_managed`, `sealed`), `PACKAGE_TRUSTED_PUBLIC_KEYS` config parsing, `apps/server/src/packages/{crypto,licenses,locks}.ts`, lock enforcement across M2 rebuilds and all metadata services (allowing `package_managed = false` additive customer extensions), `exporter.ts`/`planner.ts`/`applier.ts` signature & license verification, license CRUD routes, publisher CLIs (`package:keygen`, `package:sign`, `package:license`), and `apps/server/test/m8b.signed-locked.gate.test.ts` (`B15`–`B24`).
- **Web Builder UI & E2E (`T8b.3`–`T8b.4`):** Updated `lib/api/packages.ts`, `query-keys.ts`, `PackageImportCard.tsx` (signature & locked badges + license token input), added `PackageLicensesCard.tsx` on `/builder/packages`, added locked/vendor-managed/sealed badges and read-only guards across Builder (`builder-apps.tsx`, `builder-models.tsx`, `builder-model-detail.tsx`, `builder-script-editor.tsx`, `ModelRulesCard.tsx`, `ModelActionsCard.tsx`) with EN/AR translations, and added `apps/web/src/test/m8b.gate.test.tsx` (`V113`–`V116`) & `apps/web/e2e/m8b.signed-locked.spec.ts` (`M83`–`M86`).

**Tested:**

- `pnpm format && pnpm format:check && pnpm typecheck && pnpm lint && pnpm verify:gate && pnpm build` — passed (`714/714` scenarios, `0` violations).
- `pnpm --filter @erp/shared test && pnpm --filter @erp/server exec vitest run --maxWorkers=2 && TZ=Pacific/Auckland pnpm --filter web test` — passed (`1` shared in `1` file, `572` server in `75` files, `128` web unit in `30` files).
- Fresh-Postgres Playwright E2E: `205 passed (7.2m)`, `0` flaky; `e2e/m8b.signed-locked.spec.ts --repeat-each=2 --workers=1 --fail-on-flaky-tests` — `8 passed`.

**Decisions made:** (also added to `docs/decisions.md`? yes)

- Zero new npm dependencies (`node:crypto` Ed25519), `PACKAGE_TRUSTED_PUBLIC_KEYS`, `getSmappSigningPayload`, `package_managed` lock enforcement with additive customer extensions, and offline license verification.

## M9a — Official Dogfood Apps (`Contacts` + `Sales`) & 1-Click Starter Gallery (2026-12-03)

- **Built (`T9a.0`–`T9a.4`):**
  - Closed `M8b` (`b57f879` CI green) in `docs/reviews/M8b.md`, archived `docs/briefs/M9a.md`, and registered `B25`–`B32`, `V117`–`V120`, `M87`–`M90` in `scripts/verify-gate.mjs` (`730/730` scenarios).
  - Authored canonical `.smapp` dogfood packages `starter-apps/contacts-1.0.0.smapp` (`company_account`, `contact`, `quick_create_order` + `quick_order_wizard`, `user`/`viewer` permissions) and `starter-apps/sales-1.0.0.smapp` (depends on `contacts`, `sales_order_seq`, `product`, `sales_order`, workflow with `lockedStates`, 3 declarative rules, `before_create`/`before_update`/`field_change` exact `Decimal` 14% VAT scripts, `apply_discount` wizard + `duplicate_order`, bilingual EN/AR A4 `sales_order_invoice` print template, `sales_overview` dashboard, `user`/`viewer` permissions), and updated `Dockerfile` to bundle `starter-apps/`.
  - Added `StarterAppSummarySchema` / `StarterAppListResponseSchema` in `packages/shared/src/packages.ts`, `apps/server/src/packages/starter-apps.ts`, admin-only `GET /meta/packages/starter-apps` & `GET /meta/packages/starter-apps/:apiName` in `apps/server/src/routes/packages.ts`, and `apps/server/test/m9a.dogfood.gate.test.ts` (`B25`–`B32`).
  - Added `listStarterApps`/`getStarterAppPackage` in `apps/web/src/lib/api/packages.ts` & `query-keys.ts`, `StarterAppsCard.tsx`, `PackageImportCard.tsx` starter integration, `builder-packages.tsx` wiring, 100% EN/AR i18n parity, and `apps/web/src/test/m9a.gate.test.tsx` (`V117`–`V120`).
  - Added `apps/web/e2e/m9a.dogfood.spec.ts` (`M87`–`M90` + `@axe-core/playwright` WCAG AA in EN LTR & AR RTL).
- **Verified:**
  - `pnpm format && pnpm format:check && pnpm typecheck && pnpm lint && pnpm verify:gate && pnpm build` (`730/730` scenarios, `0` violations).
  - `pnpm --filter @erp/shared test` (1 test in 1 file), `pnpm --filter @erp/server exec vitest run --maxWorkers=2` (580 tests in 76 files), `TZ=Pacific/Auckland pnpm --filter web test` (132 tests in 31 files).
  - Fresh-Postgres Playwright E2E (`209 passed (7.4m)`, `0` flaky).
- **Deferred:** Additional official starter apps (`Inventory`, `Purchasing`, `Accounting` / ETA e-invoicing) to `M9b`+.

## M9b — Official Dogfood Apps Part 2 (`Inventory` + Lightweight Double-Entry `Accounting`) (2026-12-03)

- **Built (`T9b.0`–`T9b.4`):**
  - Closed `M9a` (`e633c31` CI green) in `docs/reviews/M9a.md`, archived `docs/briefs/M9b.md`, and registered `B33`–`B40`, `V121`–`V124`, `M91`–`M94` in `scripts/verify-gate.mjs` (`746/746` scenarios).
  - Authored canonical `.smapp` dogfood packages `starter-apps/inventory-1.0.0.smapp` (depends on `sales` `["product"]`; `stock_move_seq`; `warehouse`, `stock_level`, `stock_move`; `quantity > 0` rule; `post_stock_move` strict delivery enforcement + `admin` Low Stock Alert; `adjust_stock` wizard; `inventory_overview` dashboard; `user`/`viewer` permissions) and `starter-apps/accounting-1.0.0.smapp` (depends on `contacts` + `sales`; `journal_entry_seq`, `invoice_seq`, `payment_seq`; `gl_account`, `journal_entry`, `journal_line`, `invoice`, `payment`; `post_journal_entry` balanced `Decimal` posting; `invoice` 14% VAT + `sales_order_id` `field_change`; `record_payment` wizard + `guardExpr` `mark_paid`; bilingual EN/AR A4 `tax_invoice` print template; `accounting_overview` dashboard; `user`/`viewer` permissions).
  - Updated `apps/server/src/packages/starter-apps.ts` with Kahn's topological dependency sorting (`contacts -> sales -> accounting -> inventory`) and added `apps/server/test/m9b.dogfood.gate.test.ts` (`B33`–`B40`).
  - Added `apps/web/src/test/m9b.gate.test.tsx` (`V121`–`V124`) and `apps/web/e2e/m9b.dogfood.spec.ts` (`M91`–`M94` + `@axe-core/playwright` WCAG AA in EN LTR & AR RTL), plus `exact: true` on `Wizards` link in `apps/web/e2e/m7b.automation-builder.spec.ts` to eliminate parallel worker selector collision.
- **Verified:**
  - `pnpm format && pnpm format:check && pnpm typecheck && pnpm lint && pnpm verify:gate && pnpm build` (`746/746` scenarios, `0` violations).
  - `pnpm --filter @erp/shared test` (`1` test in `1` file), `pnpm --filter @erp/server exec vitest run --maxWorkers=2` (`588` tests in `77` files), `TZ=Pacific/Auckland pnpm --filter web test` (`136` tests in `32` files).
  - Fresh-Postgres Playwright E2E (`213 passed (7.8m)`, `0` flaky) and `e2e/m9b.dogfood.spec.ts --repeat-each=2 --workers=1 --fail-on-flaky-tests` (`8 passed (1.0m)`, `0` flaky).
- **Deferred:** `Purchasing` and Egyptian Tax Authority e-invoicing integration to `M10`+.

## M10 — v1.0.0 Launch Readiness, Security Hardening, Dark Mode & Self-Service Account Security (2026-12-03)

- **Built (`T10.0`–`T10.4`):**
  - Closed `M9b` (`89c767d` CI green) in `docs/reviews/M9b.md`, archived `docs/briefs/M10.md`, and registered `O07`–`O12`, `V125`–`V128`, `M95`–`M98` in `scripts/verify-gate.mjs` (`760/760` scenarios).
  - Added `onSend` HTTP security headers hook in `apps/server/src/app.ts` (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, and default `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'` only when not already set so `PRINT_DOCUMENT_CSP` is preserved) and `Permissions-Policy` in `deploy/Caddyfile`.
  - Extended `packages/shared/src/admin.ts` (`sessions_revoked` in `AUTH_EVENT_TYPES`, `UserSessionDtoSchema`, `UserSessionListResponseSchema`, `ChangeOwnPasswordInputSchema`) & `packages/shared/src/errors.ts` (`SESSION_NOT_FOUND`), added zero-migration `deriveSessionId`, `listActiveUserSessions`, `revokeUserSessionById`, and counted `revokeOtherUserSessions` in `apps/server/src/auth/sessions.ts`, and implemented `GET /me/sessions`, `DELETE /me/sessions/others`, `DELETE /me/sessions/:sessionId`, and `POST /me/password` (cookie rotation + revoking other sessions + `password_changed` / `sessions_revoked` audit events) in `apps/server/src/routes/me.ts`.
  - Bumped `PLATFORM_VERSION` and workspace `package.json` versions (`package.json`, `packages/shared`, `apps/server`, `apps/web`) from `0.0.1` to `1.0.0`.
  - Added WCAG AA Dark Mode (`.dark` CSS custom properties and `@custom-variant dark` in `apps/web/src/index.css`, `apps/web/src/lib/theme.ts` `erp:theme`, pre-paint FOUC script in `apps/web/index.html`, `ThemeSwitcher.tsx` in all shell headers and login), `/account` self-service security UI (`apps/web/src/routes/account-security.tsx`, `apps/web/src/lib/api/me.ts`, `queryKeys.me.sessions`, `BROWSER_ROUTE_PREFIXES`), and 100% EN/AR i18n parity.
  - Added `SUPPORT.md` (explicitly documenting zero phone-home telemetry), `CHANGELOG.md` (`v1.0.0`), and updated `README.md`, `docs/DEPLOY.md`, and `docs/decisions.md`.
  - Added `apps/server/test/m10.launch-hardening.gate.test.ts` (`O07`–`O12`), `apps/web/src/test/m10.gate.test.tsx` (`V125`–`V128`), and `apps/web/e2e/m10.launch-hardening.spec.ts` (`M95`–`M98`).
- **Verified:**
  - `pnpm format && pnpm format:check && pnpm typecheck && pnpm lint && pnpm verify:gate && pnpm build` (`760/760` scenarios, `0` violations).
  - `pnpm --filter @erp/shared test` (`1` test in `1` file), `pnpm --filter @erp/server exec vitest run --maxWorkers=2` (`594` tests in `78` files), `TZ=Pacific/Auckland pnpm --filter web test` (`140` tests in `33` files).
  - Fresh-Postgres Playwright E2E (`217 passed (8.0m)`, `0` flaky) and `e2e/m10.launch-hardening.spec.ts --repeat-each=2 --workers=1 --fail-on-flaky-tests` (`8 passed (35.4s)`, `0` flaky).
  - Live Docker production build & smoke check (`docker build --target server -t silver-moon-server:1.0.0 .`): `GET /health` returned `{"status":"ok","db":"up","version":"1.0.0"}` with all security headers and `/app/starter-apps` containing all 4 `.smapp` files; temporary container and image cleaned up.
- **Deferred:** `Purchasing` and Egyptian Tax Authority e-invoicing integration (`M10+` / post-`v1.0.0`).

## Post-M10 — Silver & Moon Developer Course, SDK Reference & `service_desk` Capstone (2026-12-03)

- **Built:**
  - Closed `M10` (`475e2a4`, CI green) in `docs/reviews/M10.md`, `docs/PROJECT_STATE.md`, and `docs/PROJECT_MEMORY.md`.
  - Created `docs/course/README.md` (course hub, Mermaid architecture diagram, local quickstart, 12-lesson syllabus), `docs/course/REFERENCE.md` (codebase-verified `v1.0.0` SDK & AST cheat sheet), and 12 progressive hands-on lessons (`docs/course/01-*.md` through `12-*.md`).
  - Authored canonical capstone package `docs/course/solutions/service_desk-1.0.0.smapp` (`customer_asset`, `technician`, `service_ticket`, `TKT-{YYYY}-0001` sequence, all 5 declarative rule kinds, QuickJS `Decimal` 14% VAT hooks & live `field_change`, 5-state workflow + `lockedStates`, `dispatch_wizard` & `discount_wizard`, `duplicate_ticket`, `sla_overdue_check` scheduled notification, bilingual EN/AR A4 `job_sheet_invoice` print template, composite index, `service_desk_overview` dashboard, and role permissions).
  - Added automated regression test `apps/server/test/course.service-desk.test.ts` (7 tests covering install, `TKT-{YYYY}-0001` + 14% VAT, `field_change`, validation rules, wizards, workflows, `duplicate_ticket`, scheduled notifications, print HTML, aggregate, Ed25519 signing/locking/licensing, `403 APP_LOCKED`, `/* Protected by publisher */` redaction, and additive customer field extension).
  - Added "Developer Course & SDK Reference" section to `README.md`.
- **Verified:**
  - `pnpm format && pnpm format:check && pnpm typecheck && pnpm lint && pnpm verify:gate`
  - `pnpm --filter @erp/server exec vitest run test/course.service-desk.test.ts` (`7` tests in `1` file).

## M11 — Defense-in-Depth Multi-Company Security (5-Layer Vault)

- **T11.0 (Scenario Registration & Config):** Registered `C41`–`C48`, `S35`–`S36`, `O13`–`O14` in `scripts/verify-gate.mjs` and `docs/PROJECT_MEMORY.md` (`760` → `772` scenarios). Added optional `DATABASE_APP_URL` to `apps/server/src/config.ts`, `scripts/init-prod-env.mjs`, `docker-compose.prod.yml`, and `docs/DEPLOY.md`.
- **T11.1 (Migration 024, Dual Pool & `withCompanyDbContext`):** Added idempotent `apps/server/src/db/migrations/024_rls_and_composite_fks.ts` (creating `sm_app_user`, least-privilege `_sys_*` grants, `a_*`/`m_*` grants, `uq_cid_*`, `FORCE ROW LEVEL SECURITY` + `sm_company_isolation`, and composite FK backfill), registered in `apps/server/src/db/migrate.ts`, added `apps/server/src/db/rls.ts` (`withCompanyDbContext` using parameterized `set_config` + `SET LOCAL ROLE "sm_app_user"`), and added `createDataDb` in `apps/server/src/db/client.ts` wired through `index.ts` and `app.ts`.
- **T11.2 (DDL, Rebuild & Drift Verifier):** Updated `packages/shared/src/metadata.ts` (`missing_rls`, `missing_force_rls`, `fk_company_scope_mismatch`), `apps/server/src/metadata/ids.ts`, `ddl.ts`, `service.ts`, `rebuild/planner.ts`, and `verify.ts` to emit `sm_app_user` grants, `uq_cid_*`, `FORCE ROW LEVEL SECURITY`, composite FKs with `ON DELETE SET NULL ("f_<hex>")`, and drift checks.
- **T11.3 (Data Engine & Scripting Context):** Wired `withCompanyDbContext` into `RecordService` (`data/service.ts`), `QueryService` (`data/query.ts`), `AggregateService` (`data/aggregate.ts`), `CsvService` (`data/csv.ts`), `ScriptDispatcher` (`scripting/dispatcher.ts`), and `routes/data.ts` while keeping `shared`-scoped models working cleanly under `sm_app_user`.
- **T11.4 (Red-Team Suite, Docs & Full Verification):** Added `apps/server/test/m11.rls-security.test.ts` (`C41`–`C48`, `S35`–`S36`, `O13`–`O14` — 12/12 passing), documented the `sm_app_user` grant matrix in `docs/decisions.md`, and updated `docs/PROJECT_STATE.md`, `docs/PROJECT_MEMORY.md`, `docs/deferred.md`, and `docs/progress.md`.
- **CI Flake Fixes (post-`33e9f0a`):**
  - `M98` (`account-security.tsx` + `e2e/m10.launch-hardening.spec.ts`): Added `text-card-foreground` to `<header>` and asserted theme dropdown dismissal + computed CSS repaint on `span[dir="ltr"]` before running `AxeBuilder`.
  - `M91` (`builder-packages.tsx` + `PackageImportCard.tsx` + `e2e/m9b.dogfood.spec.ts`): Replaced `Date.now()` with monotonic `useRef(0)` `requestId`, cleared `selectedStarter` in `handleApplied()`, stabilized `t` via `useRef(t)` so `[selectedStarter]` `useEffect` never cancels in-flight `planAppPackage` on re-render, and asserted `applyBtn` hidden before advancing in `installStarterFromGallery`.

## M12 — `one_to_many` & `many_to_many` Relations (2026-12-07)

- **T12.0 (Scenario Registration & M11 Closure):** Registered `S37`–`S40`, `D107`–`D114`, `V129`–`V132`, `M99`–`M102` in `scripts/verify-gate.mjs` and `docs/PROJECT_MEMORY.md` (`772` → `792` scenarios); marked `M11` closed (`accepted` at `414b224`) in `docs/PROJECT_MEMORY.md` and `docs/PROJECT_STATE.md`.
- **T12.1 (Migration 025, Contracts, DDL, M2 Rebuild, Verify & `.smapp`):** Added `025_o2m_and_m2m_relations.ts` (registered in `migrate.ts`) + `j_*` grants in `ensureAppUserGrants`; extended `packages/shared` (`FIELD_TYPES`, `ON_DELETE_ACTIONS`, `DriftDiscrepancy`, `FILTER_OPERATORS_BY_FIELD_TYPE`, `CatalogRelationSchema`, `packages.ts`); updated `apps/server/src/metadata/` (`ids.ts`, `field-types.ts`, `ddl.ts`, `repository.ts`, `service.ts`, `rebuild/*`, `verify.ts`) and `apps/server/src/packages/` (`exporter.ts`, `planner.ts`, `applier.ts` Pass 2a/2b).
- **T12.2 (Atomic Data Engine & Catalog):** Added `apps/server/src/data/relations.ts` and wired `field-runtime.ts`, `runtime.ts`, `validate.ts`, `filter.ts`, `service.ts`, `query.ts`, `catalog.ts`, `scripting/dispatcher.ts`, and `routes/data.ts` for atomic parent+child+junction transactions, child hooks/permissions, detail `_labels` hydration, batch list counts/chips, and `GET /catalog`.
- **T12.3 (Builder UI, Inline Table, Tag Picker & List Cells):** Updated `FieldEditorDialog.tsx`, `field-config-editors.tsx`, `draft.ts`, `edit-operations.ts`; added `relations-helpers.ts`, `OneToManyTableWidget.tsx`, `ManyToManyTagsWidget.tsx`; updated `field-widgets.tsx`, `form-schema.ts`, `filter-editors.tsx`, `cell-renderers.tsx`, `record-form.tsx`, `en.json`/`ar.json`, and `apps/web/src/test/m12.gate.test.tsx` (`V129`–`V132`).
- **T12.4 (Tests, E2E & Docs):** Added `apps/server/test/m12.relations.gate.test.ts` (`S37`–`S40`, `D107`–`D114`) and `apps/web/e2e/m12.relations.spec.ts` (`M99`–`M102` incl. EN LTR & AR RTL `@axe-core/playwright` WCAG AA).

## M13 — Form Layout Engine, Richer Field Widgets & Field Styling (2026-12-07)

- **T13.0 (Scenario Registration & M12 Closure):** Registered `B41`–`B44`, `V133`–`V138`, `F20`–`F25` in `scripts/verify-gate.mjs` and `docs/PROJECT_MEMORY.md` (`792` → `808` scenarios); marked `M12` closed (`accepted` at `0718b88`) in `docs/PROJECT_MEMORY.md` and `docs/PROJECT_STATE.md`.
- **T13.1 (Shared Contracts, Sanitizer & Server Persistence):** Created `packages/shared/src/richtext.ts` (`sanitizeRichTextHtml`), extended `packages/shared/src/{metadata,catalog,packages}.ts` (`WIDGETS_BY_FIELD_TYPE`, `FieldDisplayStyleSchema`, `FormLayoutSchema`, `ModelSettingsSchema`, `CatalogModelSchema`, `SmappModelSettingsSchema`), updated `apps/server/src/metadata/{field-types,settings}.ts` (strict `widget`/`displayStyle` validation, `formLayout` validation + `archive_field` pruning), `apps/server/src/data/{validate,catalog}.ts` (server-side `richtext` sanitization + `formLayout` catalog exposure), and `apps/server/src/packages/{exporter,applier}.ts` (`.smapp` round-trip).
- **T13.2 (Widgets, Layout Renderer, "Save & New" & Quick-Create):** Created `apps/web/src/features/records/{form-layout-helpers.ts,RichTextEditorWidget.tsx,RelationQuickCreateModal.tsx}`, updated `field-widgets.tsx` with all widget variants (`textarea`, `richtext`, `email`, `url`, `phone`, `color`, `badge`, `currency`, `progress`, `switch`, `radio`, `pills`, `cards`, `checkboxes`) and inline quick-create, and updated `record-form.tsx` with `resolveFormLayout` rendering + `"Save & New"`.
- **T13.3 (Builder UI, i18n & Web Gate):** Updated `draft.ts`, `edit-operations.ts`, `field-config-editors.tsx`, and `FieldEditorDialog.tsx` with Widget + Display Style controls; created `FormLayoutBuilderCard.tsx` on `builder-model-detail.tsx`; updated `en.json`/`ar.json` with 100% parity; added `apps/web/src/test/m13.gate.test.tsx` (`V133`–`V138`).
- **T13.4 (Server & E2E Gate, Docs & Verification):** Added `apps/server/test/m13.form-layouts.gate.test.ts` (`B41`–`B44`) and `apps/web/e2e/m13.form-layouts.spec.ts` (`F20`–`F25` incl. EN LTR & AR RTL `@axe-core/playwright`); updated `docs/decisions.md`, `docs/deferred.md`, `docs/progress.md`, `docs/PROJECT_STATE.md`, and `docs/PROJECT_MEMORY.md`.

## M14 — Circular App Launcher, App Icon Studio & Top Sub-Menu Navigation (2026-12-07)

- **Built:**
  - **T14.0:** Registered `B45`–`B48`, `V139`–`V142`, `M103`–`M108` in `scripts/verify-gate.mjs` and `docs/PROJECT_MEMORY.md` (`808` → `822` scenarios) and closed `M13` (`accepted` at `dcbd27a`).
  - **T14.1 (`026_app_icons.ts`, Shared & Server API):** Added nullable `icon_config jsonb` to `_sys_apps`, `SysAppsTable.icon_config` in `apps/server/src/db/client.ts`, `PRESET_APP_ICONS` (53 Lucide icons), `HEX_COLOR_PATTERN`, `MAX_APP_ICON_BYTES` (256 KB), `AppIconConfigSchema`, `UpdateAppInputSchema`, and `iconConfig` on `CreateAppInputSchema`, `AppDto`, `OverviewAppDto`, `CatalogAppSchema`, and `SmappManifestSchema`. Added `validateAppIconConfig` & `parseStoredIconConfig` in `apps/server/src/metadata/app-icon.ts` (strict PNG/WebP/JPEG magic-byte validation, `<= 256 KB` decoded, SVG rejected with `400 INVALID_INPUT`), wired `iconConfig` into `POST /meta/apps`, new `PATCH /meta/apps/:appId`, `GET /meta/overview`, `GET /catalog`, and `.smapp` `exporter.ts`/`applier.ts`.
  - **T14.2 (Circular App Launcher & Top Sub-Menu Navigation):** Added `apps/web/src/features/shell/circular-launcher-helpers.ts`, `AppIconBadge.tsx`, and `CircularAppLauncher.tsx` on `CompanyHomePage` (`/c/:companyCode`) using RTL-safe `inset-0 m-auto` + `transform: translate(x, y) scale(s)` concentric rings, pointer proximity scaling (`1.0` under `prefers-reduced-motion: reduce`), and hover/focus label reveal. Updated `AppShell.tsx` to remove the desktop left app sidebar inside `/c/:companyCode/*`, add Header quick-access links (`app-launcher-btn`, `header-dashboards-link`, `header-builder-link`, `header-settings-link`), and add horizontal `app-submenu-bar` inside `/c/:companyCode/apps/:app/*` (zero `transition-colors` on instant active tabs).
  - **T14.3 (App Icon Studio UI):** Added `apps/web/src/features/builder/AppIconStudio.tsx` wired into Create App (`builder-apps.tsx`) and Edit App (`builder-models.tsx`), `AppIconBadge` on Builder app cards, 100% `en.json`/`ar.json` parity, and `apps/web/src/test/m14.gate.test.tsx` (`V139`–`V142`).
  - **T14.4 (Tests & E2E Migration):** Added `apps/server/test/m14.app-icons.gate.test.ts` (`B45`–`B48`), `apps/web/e2e/m14.navigation-launcher.spec.ts` (`M103`–`M108` incl. EN LTR, AR RTL & Dark Mode `@axe-core/playwright`), and updated `m4-2.gate.spec.ts`, `m4-4a.gate.spec.ts`, and `m4-5a.gate.spec.ts` for the new navigation.
- **Verified:**
  - `pnpm format && pnpm format:check && pnpm typecheck && pnpm lint && pnpm verify:gate && pnpm build` (`822/822` scenarios, `0` violations).
  - `pnpm --filter @erp/shared test` (`1` test in `1` file), `pnpm --filter @erp/server exec vitest run --maxWorkers=2` (`633` tests in `83` files), `TZ=Pacific/Auckland pnpm --filter web test` (`154` tests in `36` files).
  - Fresh-Postgres `e2e/m14.navigation-launcher.spec.ts --repeat-each=2 --workers=1 --fail-on-flaky-tests` (`12 passed (49.5s)`, `0` flaky).
  - Fresh-Postgres full Playwright E2E suite `--workers=2 --fail-on-flaky-tests` (`233 passed (12.6m)`, `0` flaky).
- **Deferred:** Manual app pinning/reordering in `CircularAppLauncher` and explicit `manifest.iconConfig` in starter `.smapp` packages (`M15`+).

## M15 — Bulk List Actions & Saved Views (2026-12-07)

- **Built:**
  - **T15.0:** Registered `D115`–`D120`, `V143`–`V146`, `L16`–`L21` in `scripts/verify-gate.mjs` and `docs/PROJECT_MEMORY.md` (`822` → `838` scenarios) and closed `M14` (`accepted` at `bd21165`).
  - **T15.1 (`027_saved_views.ts`, Shared Contracts & Atomic Bulk Engine):** Added `public._sys_saved_views` (`id`, `company_id`, `model_id`, `owner_user_id`, `scope`, `target_role`, `name`, `is_default`, `config` JSONB, `created_at`, `updated_at`) with index `ix_sys_saved_views_company_model_scope`; registered in `migrate.ts` and `SysSavedViewsTable` in `client.ts`. Added `packages/shared/src/views.ts` (`MAX_BULK_IDS = 200`, `BulkOperationSchema`, `SavedViewScopeSchema`, `SavedViewConfigSchema`, `CreateSavedViewInputSchema`, `UpdateSavedViewInputSchema`, `SavedViewDto`) and `"INVALID_BULK_PATCH"` in `errors.ts`. Added `apps/server/src/data/bulk.ts` + `POST /data/:app/:model/bulk` (registered before `:id` in `routes/data.ts`) executing all-or-nothing `update`, `archive`, `restore`, `delete`, and `action` batches in a single `withCompanyDbContext` transaction returning `{ failedRecordId, failedIndex, reason }` on rollback.
  - **T15.2 (Saved Views API):** Added `apps/server/src/data/views.ts` + `GET`/`POST /data/:app/:model/views` and `PATCH`/`DELETE /data/:app/:model/views/:viewId` (registered before `:id` in `routes/data.ts`) with strict company isolation (`404` across companies), role/company admin-only enforcement (`403 PERMISSION_DENIED`), and atomic `isDefault` sibling clearing.
  - **T15.3 (Frontend Bulk UI & Saved Views Bar):** Added `apps/web/src/features/records/bulk-views-helpers.ts`, `apps/web/src/lib/api/views.ts`, `BulkActionBar.tsx`, `BulkEditDialog.tsx`, `SavedViewsBar.tsx`, `SaveViewDialog.tsx`; wired selection checkboxes into `DataTable.tsx` and Bulk Actions + Saved Views (`personal > role > company` default resolution, overridden by explicit URL params) into `record-list.tsx`; added 100% parity `en.json`/`ar.json` keys and `apps/web/src/test/m15.gate.test.tsx` (`V143`–`V146`).
  - **T15.4 (Gate Tests, E2E & Docs):** Added `apps/server/test/m15.bulk-views.gate.test.ts` (`D115`–`D120`) and `apps/web/e2e/m15.bulk-views.spec.ts` (`L16`–`L21` incl. EN LTR & AR RTL `@axe-core/playwright`); updated `m4-2.gate.spec.ts` (`thead th[data-column-id]` and `/views` exclusion in `L06`).
- **Verified:**
  - `pnpm format && pnpm format:check && pnpm typecheck && pnpm lint && pnpm verify:gate && pnpm build` (`838/838` scenarios, `0` violations).
  - `pnpm --filter @erp/shared test` (`1` test in `1` file), `pnpm --filter @erp/server exec vitest run --maxWorkers=2` (`639` tests in `84` files), `TZ=Pacific/Auckland pnpm --filter web test` (`158` tests in `37` files).
  - Fresh-Postgres `e2e/m15.bulk-views.spec.ts --repeat-each=2 --workers=1 --fail-on-flaky-tests` (`12 passed (54.4s)`, `0` flaky).
  - Fresh-Postgres full Playwright E2E suite `--workers=2 --fail-on-flaky-tests` (`239 passed (10.8m)`, `0` flaky).
- **Deferred:** Select-all-across-pages beyond `MAX_BULK_IDS = 200`, per-user ACL sharing on saved views, and `.smapp` packaging of default saved views (`M16`+).

## M16 — Scripting v2 (Enhanced Customization Engine) & `v1.5.0` Release (2026-12-07)

- **Built:**
  - **T16.0:** Registered `T68`–`T79`, `V147`–`V150`, `M109`–`M112` in `scripts/verify-gate.mjs` and `docs/PROJECT_MEMORY.md` (`838` → `858` scenarios); closed `M15` (`accepted` at `1c825e5`).
  - **T16.1 (`028_scripting_v2_and_secrets.ts`, Shared Contracts, App Secrets & HTTP Allowlist):** Added `ck_sys_scripts_trigger` (`'library'`, `'on_load'`), `public._sys_app_secrets` (AES-256-GCM with `REVOKE ALL PRIVILEGES` from `sm_app_user`), and `public._sys_app_http_allowlist`; registered in `migrate.ts` and `client.ts`. Added `packages/shared/src/date-math.ts`, Scripting v2/secrets/allowlist DTOs in `scripting.ts`, `fieldOverrides` in `wizards.ts`, `hasOnLoadScript` in `catalog.ts`, and `SECRET_NOT_FOUND` / `HTTP_ALLOWLIST_ENTRY_NOT_FOUND` in `errors.ts` + `en.json`/`ar.json`. Added `APP_SECRETS_KEY` (`config.ts`, `init-prod-env.mjs`, `docker-compose.prod.yml`, `DEPLOY.md`), `apps/server/src/scripting/secrets.ts`, admin routes `/meta/apps/:appId/secrets` & `/meta/apps/:appId/http-allowlist`, and `.smapp` round-trip for `library`/`on_load`.
  - **T16.2 (QuickJS Sandbox & SDK v2):** Added same-app `lib:<name>` bundling (`compiler.ts`, max depth `5`, cycle detection), `db.count`/`aggregate`/`bulkUpdate`/`getLines`, pure UTC `date.*`, `ui.setOptions`/`setDomain`/`setFieldProps`, restricted `secrets.get` & SSRF-safe allowlisted `http.fetch` (`action`/`scheduled`/`after_*` only, `[REDACTED]` log/error scrubbing across all executors, injectable `httpFetchTransport`), `POST /data/:app/:model/on-load`, `fieldOverrides` in `field-change`, `hasOnLoadScript` in `/catalog`, and `--conditions=production` propagation in `runner.ts`.
  - **T16.3 (Builder UI, Monaco Typegen, Form Dynamic Overrides & `v1.5.0` Release):** Added SDK v2 & `declare module "lib:<name>"` in `typegen.ts`, `"library"`/`"on_load"` templates in `script-editor-helpers.ts`, `AppIntegrationsCard.tsx` on `/builder/apps/:app`, `dynamic-overrides.ts` + `RecordFormPage`/`field-widgets.tsx` wiring, `1.5.0` version bump across `package.json` files + `PLATFORM_VERSION` (`CHANGELOG.md`, `docs/course/REFERENCE.md`, `m10.launch-hardening.gate.test.ts`, `smoke.test.ts`), 100% `en.json`/`ar.json` parity, and `apps/web/src/test/m16.gate.test.tsx` (`V147`–`V150`).
  - **T16.4 (Tests, E2E & Docs):** Added `apps/server/test/m16.scripting-v2.gate.test.ts` (`T68`–`T79`) and `apps/web/e2e/m16.scripting-v2.spec.ts` (`M109`–`M112` incl. EN LTR & AR RTL `@axe-core/playwright`); updated `docs/decisions.md`, `docs/deferred.md`, `docs/PROJECT_STATE.md`, `docs/PROJECT_MEMORY.md`.
- **Verified:**
  - `pnpm build && pnpm format && pnpm format:check && pnpm typecheck && pnpm lint && pnpm verify:gate` (`858/858` scenarios, `0` violations).
  - `pnpm --filter @erp/shared test` (`1` test in `1` file), `pnpm --filter @erp/server exec vitest run --maxWorkers=2` (`651` tests in `85` files), `TZ=Pacific/Auckland pnpm --filter web test` (`162` tests in `38` files).
  - Fresh-Postgres `e2e/m16.scripting-v2.spec.ts --repeat-each=2 --workers=1 --fail-on-flaky-tests` (`8 passed (44.3s)`, `0` flaky).
  - Fresh-Postgres full Playwright E2E suite `--workers=2 --fail-on-flaky-tests` (`243 passed (9.4m)`, `0` flaky).
- **Deferred:** Auto-recompiling dependent scripts on `library` update, cross-app shared library imports, and OAuth2 token-refresh flows in `http.fetch` (`v2.0`).

## M17 — Silver & Moon AI Skill (`skills/silver-and-moon/`) (2026-12-08)

- **Built:**
  - **Skill Package (`skills/silver-and-moon/`):** Created `SKILL.md` (YAML frontmatter `name: silver-and-moon`, platform invariants, reference routing table, mandatory validation workflow), `references/scripting-v2.md` (all 11 triggers, `ctx`, `db.*`, `Decimal`, `date.*`, `ui.*`, `seq`, `jobs`, `notify`, `secrets`, `http`, `lib:<name>`, sandbox limits, recipes), `references/smapp-schema.md` (`formatVersion: 1` `SmappPackageSchema`, `iconConfig`, all 10 field types, 24 widgets, `FieldDisplayStyleSchema`, `formLayout`, rules, workflows, scripts, actions, wizards, print templates, dashboards, schedules, permissions), and `references/cookbook-pos-and-erp.md` (multi-app topology, POS/Order-to-Cash `one_to_many` + `many_to_many`, workflows, RBAC, packaging/signing checklist).
  - **`.smapp` Validator CLI (`skills/silver-and-moon/scripts/validate-smapp.mjs` + `package.json` `smapp:validate`):** Executable Node ESM script exporting `validateSmappFiles(filePaths)` and acting as a CLI; validates `SmappPackageSchema` (`packages/shared/dist/index.js`), duplicate models/fields/scripts, cross-app dependency cycles & topological install order, and compiles every non-sealed script (including `lib:<name>` bundling) via `compileScriptSource` (`apps/server/dist/scripting/compiler.js`).
  - **Local Antigravity Installation:** Symlinked `/home/ahmed/Silver_and_Moon/skills/silver-and-moon` to `/home/ahmed/.gemini/config/skills/silver-and-moon`.
  - **Gate Tests & Registry (`T80`–`T83`):** Updated `scripts/verify-gate.mjs` (`T` range `1..83`, `862` total scenarios) and created `apps/server/test/m17.skill-validator.gate.test.ts` (`T80`–`T83`).
- **Verified:**
  - `pnpm format && pnpm format:check && pnpm build && pnpm typecheck && pnpm lint && pnpm verify:gate` (`862/862` scenarios, `0` violations).
  - `pnpm smapp:validate starter-apps/*.smapp` (`accounting@1.0.0`, `contacts@1.0.0`, `inventory@1.0.0`, `sales@1.0.0` passed; topological order `contacts -> sales -> accounting -> inventory`).
  - `pnpm --filter @erp/server exec vitest run test/m17.skill-validator.gate.test.ts` (`4` passed in `1` file).
  - `pnpm --filter @erp/shared test` (`1` test in `1` file), `pnpm --filter web test` (`162` tests in `38` files), `pnpm --filter @erp/server exec vitest run --maxWorkers=2` (`655` tests in `86` files).
- **Deferred:** None.

## M18 — Electronics Store Full Showcase ERP ("NovaTech Electronics") (2026-12-08)

- **Built:**
  - **4 Connected `.smapp` Packages (`showcase/electronics-store/`):**
    - `electro_catalog-1.0.0.smapp`: `brand` (`shared`), `tag` (`shared`), `product` (`company`) with `SKU-0001` sequence, `many_to_one` (`brand_id`), `many_to_many` (`tag_ids`), computed `margin_pct`, `stock_qty` progress widget, and tabbed M13 `formLayout`.
    - `electro_inventory-1.0.0.smapp`: `warehouse` (`company`), `stock_move` (`company`) with `STK-0001` sequence, `done`-locking workflow, and `confirm_stock_move` transition script atomically updating `electro_catalog.product.stock_qty` via `db.update` + `notify.send`.
    - `electro_sales-1.0.0.smapp`: `customer` (`company`), `sales_order` (`company`), `sales_order_line` (`company`) with `SO-{YYYY}-0001` sequence, Scripting v2 `library` `pricing_lib`, `on_load` & `field_change` (`date.addDays`, `ui.setOptions`, `ui.setFieldProps`), `before_create` & `before_update` (`db.getLines` + post-submission edit lock for `sales_rep`), 5-transition approval workflow, `record_payment_wizard` + `open_payment_wizard`, `novatech_tax_invoice` print template, and `sales_executive_overview` dashboard.
    - `electro_service-1.0.0.smapp`: `repair_ticket` (`company`) with `RMA-0001` sequence, `customer_name`/`customer_phone` + optional `customer_id` (so `service_tech` can read/update tickets cleanly without `electro_sales` in `/catalog`), 4-transition repair workflow, and `service_bench_overview` dashboard.
  - **Idempotent Seeder & Docs:** Created `showcase/electronics-store/seed.ts` (exporting `seedElectronicsShowcase({ db, reset })` + CLI wired to root `package.json` `"demo:electronics"`) and `showcase/electronics-store/README.md` (5 accounts: `ceo@`, `manager@`, `sales@`, `warehouse@`, `tech@novatech.demo`; 2 companies: `RETAIL`, `ONLINE`; M15 Saved Views: `"Pending Approvals"`, `"My Draft Orders"`, `"High Priority Repairs"`).
  - **Gate Tests (`B49`–`B54`):** Expanded `B` range in `scripts/verify-gate.mjs` to `1..54` (`868` scenarios) and added `apps/server/test/m18.electronics-showcase.gate.test.ts` (`B49`–`B54`).
- **Verified:**
  - `pnpm format && pnpm format:check && pnpm build && pnpm typecheck && pnpm lint && pnpm verify:gate` (`868/868` scenarios, `0` violations).
  - `pnpm smapp:validate showcase/electronics-store/*.smapp` (`electro_catalog@1.0.0`, `electro_inventory@1.0.0`, `electro_sales@1.0.0`, `electro_service@1.0.0` passed; topological order `electro_catalog -> electro_inventory -> electro_sales -> electro_service`).
  - `pnpm --filter @erp/server exec vitest run test/m18.electronics-showcase.gate.test.ts` (`6` passed in `1` file).
  - `pnpm --filter @erp/shared test` (`1` test in `1` file), `pnpm --filter web test` (`162` tests in `38` files), `pnpm --filter @erp/server exec vitest run --maxWorkers=2` (`661` tests in `87` files).
- **Deferred:** None.

## M19 — Versioned Documentation Website (`apps/docs/`, Docusaurus 3) (2026-12-08)

- **Built:**
  - **ADR (`docs/decisions.md`):** Recorded Docusaurus 3 adoption strictly inside `apps/docs/package.json` (`@erp/docs`), `1.5.0 (Latest)` + `Next` versioning policy, and CI-enforced broken-link/MDX build checks with offline local search.
  - **Docusaurus 3 Site (`apps/docs/`):** Created `package.json`, `tsconfig.json`, `docusaurus.config.ts`, `sidebars.ts`, `static/img/logo.svg`, `src/css/custom.css` (Silver & Moon midnight-indigo & silver-slate palette), `src/pages/index.tsx` + `index.module.css` (hero + 4 quick-start cards), `@easyops-cn/docusaurus-search-local`, and all 6 documentation sections (`intro.md`, `getting-started/*`, `platform/*`, `scripting/*`, `smapp/*`, `ai-skill.md`, `changelog.md`).
  - **Version `1.5.0` Snapshot:** Executed `pnpm --filter @erp/docs docs:version 1.5.0` (`versions.json`, `versioned_docs/version-1.5.0/`, `versioned_sidebars/version-1.5.0-sidebars.json`) and configured `lastVersion: "1.5.0"` + `Next` (`path: "next"`).
  - **Monorepo & Hygiene:** Added `"docs:dev"` and `"docs:build"` to root `package.json`, updated `.gitignore`, `.prettierignore`, `eslint.config.mjs`, `pnpm-workspace.yaml` (`core-js: false`), and `scripts/verify-gate.mjs` (`IGNORE_DIRS` includes `.docusaurus` & `build`; `O` range `1..17`, `871` scenarios).
  - **Gate Tests (`O15`–`O17`):** Created `apps/server/test/m19.docs-site.gate.test.ts` (`O15`–`O17`).
- **Verified:**
  - `pnpm format && pnpm format:check && pnpm typecheck && pnpm lint && pnpm verify:gate && pnpm build` (`871/871` scenarios, `0` violations).
  - `pnpm --filter @erp/server exec vitest run test/m19.docs-site.gate.test.ts` (`3` passed in `1` file).
  - `pnpm --filter @erp/shared test` (`1` test in `1` file), `pnpm --filter web test` (`162` tests in `38` files), `pnpm --filter @erp/server exec vitest run --maxWorkers=2` (`664` tests in `88` files).
- **Deferred:** None.

## M20 — Developer Mode, Clean `...` Action Menu & Right-Edge Collapsible Chatter + Activities (2026-12-09)

- **Built:**
  - **Shared Contracts (`packages/shared/src/`):** Added `ACTION_FORM_LOCATIONS` (`bar` | `menu` | `both`) & `ActionFormLocationSchema` in `actions.ts`; created `chatter.ts` (exported from `index.ts`) with `DEFAULT_ACTIVITY_TYPES`, chatter timeline/note/`@mention`, activity type, record activity, mentionable user, and role capability schemas/DTOs; updated `catalog.ts`, `packages.ts` (`SmappActivityTypeSchema`, `activityTypes`, `SmappActionSchema.formLocation`), and `errors.ts` (`ACTIVITY_TYPE_NOT_FOUND`, `ACTIVITY_NOT_FOUND`, `ACTIVITY_ALREADY_CLOSED`).
  - **Migration `029_dev_mode_chatter_activities.ts`:** Created `_sys_role_capabilities`, `_sys_chatter_messages`, `_sys_activity_types`, `_sys_record_activities`, and `_sys_actions.form_location` with explicit `REVOKE ALL PRIVILEGES` from `sm_app_user`; registered in `migrate.ts` and `client.ts`.
  - **Server (`apps/server/src/`):** Added `role-capabilities.ts`, `canUseDevMode` on `GET /auth/me`, `GET/PUT /admin/roles/capabilities`, `ChatterService` + `routes/chatter.ts` (`/data/mentionable-users`, `/data/:app/:model/:id/chatter*`, `/data/:app/:model/:id/activities*`, `/meta/models/:modelId/activity-types*`, atomic QuickJS script execution on activity Done, `@mention` in-app notifications), `actions/service.ts`, `data/catalog.ts`, and `.smapp` export/plan/apply round-trip.
  - **Frontend (`apps/web/src/`):** Added `DeveloperModeContext.tsx`, `lib/api/chatter.ts`, user-menu Dev Mode toggle (`AppShell.tsx`), per-role Dev Mode capability toggle (`settings-roles.tsx`), `RecordActionsMenu.tsx`, `RecordChatterDrawer.tsx` + `chatter-mentions.ts`, `ActionEditorDialog.tsx` `formLocation` selector, `ModelActivityTypesCard.tsx` on `builder-model-detail.tsx`, updated `record-form.tsx` (main bar + `...` menu + Dev Mode-gated `SystemInfoPanel`/API badges/`Edit in Builder` + right-edge collapsible Chatter Drawer), and 100% EN/AR i18n parity.
  - **Tests & Registry:** Updated `scripts/verify-gate.mjs` (`D: 1..128`, `V: 1..154`, `M: 1..116` → `887` scenarios); added `apps/server/test/m20.devmode-chatter-actions.gate.test.ts` (`D121`–`D128`), `apps/web/src/test/m20.gate.test.tsx` (`V151`–`V154`), `apps/web/e2e/m20.devmode-chatter-actions.spec.ts` (`M113`–`M116`); updated impacted E2E specs (`m4-3`, `m7.5b`, `m7.5c`, `m7.5f`, `m12`).
- **Verified:**
  - `pnpm format && pnpm format:check && pnpm build && pnpm typecheck && pnpm lint && pnpm verify:gate` (`887/887` scenarios, `0` violations).
  - `pnpm --filter @erp/shared test` (`1` passed in `1` file), `TZ=Pacific/Auckland pnpm --filter web test` (`166` passed in `39` files), `pnpm --filter @erp/server exec vitest run --maxWorkers=2` (`672` passed in `89` files).
  - Fresh-Postgres `e2e/m20.devmode-chatter-actions.spec.ts --repeat-each=2 --workers=1 --fail-on-flaky-tests` (`8 passed (33.5s)`, `0` flaky).
  - Fresh-Postgres full Playwright E2E suite `--workers=2 --fail-on-flaky-tests` (`247 passed (8.6m)`, `0` flaky).
- **Deferred:** None.

## M21 — Nested App Menus (Folders) & Per-Model / App Settings Gear (`⚙`) (2026-12-09)

- **Built:**
  - **Migration `030_app_menus_and_settings.ts`:** Created `_sys_app_menus`, `_sys_setting_definitions`, and `_sys_setting_values` with unique indexes and explicit `REVOKE ALL PRIVILEGES` from `sm_app_user`; registered in `apps/server/src/db/migrate.ts` and `apps/server/src/db/client.ts`.
  - **Shared Contracts (`packages/shared/src/`):** Created `app-menus.ts` (`APP_MENU_KINDS`, `AppMenuNodeDto`, `AppMenuTreeNodeDto`, `ReplaceAppMenusInput`, `validateAppMenuNodes`, `isSafeMenuTargetUrl`) and `app-settings.ts` (`SETTING_FIELD_TYPES`, `SettingDefinitionDto`, `ResolvedSettingDto`, `AppSettingsResponseDto`, `UpdateAppSettingsValuesInput`, `validateSettingValue`); updated `catalog.ts` (`menus`, `hasSettings`), `packages.ts` (`SmappMenuNodeSchema`, `SmappSettingDefinitionSchema`), `errors.ts` (`APP_MENU_DEPTH_EXCEEDED`, `APP_MENU_CYCLE`, `SETTING_DEFINITION_NOT_FOUND`, `SETTING_KEY_DUPLICATE`, `SETTING_VALUE_INVALID`), and `index.ts`.
  - **Server (`apps/server/src/`):** Created `menus/errors.ts`, `menus/service.ts`, `routes/menus.ts` (`GET/PUT /meta/apps/:appId/menus`), `settings/errors.ts`, `settings/service.ts`, `routes/app-settings.ts` (`/meta/apps/:appId/settings/definitions`, `/meta/settings/definitions/:id`, `GET/PUT /data/:appSlug/_settings`), registered in `app.ts` before `registerDataRoutes`; updated `data/catalog.ts` (permission-filtered menus with empty folder pruning + `hasSettings`), QuickJS scripting (`compiler.ts`, `worker.ts`, `sdk-handlers.ts`, `typegen.ts` for read-only `settings.get(key, modelSlug?)`), and `.smapp` export/apply (`packages/exporter.ts`, `packages/applier.ts`).
  - **Frontend (`apps/web/src/`):** Added `lib/api/app-menus.ts`, `lib/api/app-settings.ts`, `DropdownMenuSub*` in `components/ui/dropdown-menu.tsx`, `features/shell/AppTopBarMenus.tsx`, updated `AppShell.tsx` (nested folder dropdowns with flat-link fallback + far-end `⚙` Settings Gear shown only when `hasSettings === true`), `routes/app-settings.tsx` (registered in `app/router.tsx`), `features/builder/AppMenuTreeEditor.tsx` (`builder-models.tsx`), `features/builder/SettingsSchemaCard.tsx` (`builder-models.tsx` & `builder-model-detail.tsx`), and 100% EN/AR i18n parity in `en.json` / `ar.json`.
  - **Gate Tests & Registry:** Updated `scripts/verify-gate.mjs` (`D: 1..136`, `V: 1..158`, `M: 1..120` → `903` scenarios); added `apps/server/test/m21.menus-settings.gate.test.ts` (`D129`–`D136`), `apps/web/src/test/m21.gate.test.tsx` (`V155`–`V158`), and `apps/web/e2e/m21.menus-settings.spec.ts` (`M117`–`M120`).
- **Verified:**
  - `pnpm format && pnpm format:check && pnpm build && pnpm typecheck && pnpm lint && pnpm verify:gate` (`903/903` scenarios, `0` violations).
  - `pnpm --filter @erp/shared test` (`1` passed in `1` file).
  - `TZ=Pacific/Auckland pnpm --filter web test` (`170` passed in `40` files).
  - `pnpm --filter @erp/server exec vitest run --maxWorkers=1` (`680` passed in `90` files).
  - `pnpm --filter web exec playwright test e2e/m21.menus-settings.spec.ts --repeat-each=2 --workers=1` (`8 passed (33.0s)`).
- **Deferred:** None.

## M22 — Dynamic Relations (O2M Record Picker & Domain Filters) (2026-12-10)

- **Built:**
  - **Shared Contracts (`packages/shared/src/`):** Added `RELATION_DOMAIN_VIOLATION` & `RELATION_UNLINK_NOT_NULLABLE` to `errors.ts`; added `OneToManyMutationSchema` (`link`, `unlink`), `RelationOptionsRequestSchema`, `RelationOptionsResponseSchema`, `ManyToOneFieldConfigSchema`, `OneToManyFieldConfigSchema` (`domain`, `allowLinkExisting`, `allowCreateNew`, `allowReassign`), and `ManyToManyFieldConfigSchema` to `data.ts`; updated `DynamicFieldOverrideSchema.domain` to `FilterNodeSchema.nullable().optional()` in `scripting.ts`; updated `SmappFieldRelationSchema` in `packages.ts`.
  - **Server Engine (`apps/server/src/`):** Added `422` `RELATION_DOMAIN_VIOLATION` & `RELATION_UNLINK_NOT_NULLABLE` to `data/errors.ts`; updated `metadata/field-types.ts`, `metadata/rebuild/differ.ts`, and `packages/{planner,applier}.ts`; extended `data/validate.ts`, `data/relations.ts` (`resolveEffectiveRelationDomain`, `parseStaticDomain`, `assertIdsSatisfyDomain`, `queryRelationOptions`, `link`/`unlink` in `applyOneToManyMutation`, static domain check in `applyManyToManyMutation`), `data/service.ts` (static domain check on M2O `POST`/`PATCH`), and `routes/data.ts` (`POST /data/:app/:model/relation-options/:fieldApiName`); added `ui.setFieldOverride` in `scripting/worker.ts` & `scripting/typegen.ts`.
  - **Frontend UX (`apps/web/src/`):** Added `fetchRelationOptions` in `lib/api/data.ts`; created `features/records/RelationPickerModal.tsx`; updated `features/records/OneToManyTableWidget.tsx` (`Select Existing` modal, `allowLinkExisting`/`allowCreateNew`, `Unlink` vs `Delete` based on inverse FK nullability), `relations-helpers.ts` (`link`/`unlink` diff), `dynamic-overrides.ts` (`getDynamicDomainFromField`/`getStaticDomainFromField`), `field-widgets.tsx`, `ManyToManyTagsWidget.tsx`, `routes/record-form.tsx`, and `features/builder/{draft,edit-operations,field-config-editors}.tsx` (`RelationDomainEditor` + O2M checkboxes); updated `en.json` & `ar.json` with 100% key parity.
  - **Gate Tests & Registry:** Updated `scripts/verify-gate.mjs` (`D: 1..144`, `V: 1..162`, `M: 1..124` → `919` scenarios); added `apps/server/test/m22.dynamic-relations.gate.test.ts` (`D137`–`D144`), `apps/web/src/test/m22.gate.test.tsx` (`V159`–`V162`), and `apps/web/e2e/m22.dynamic-relations.spec.ts` (`M121`–`M124` + EN LTR / AR RTL `@axe-core/playwright` WCAG AA).
- **Verified:**
  - `pnpm format && pnpm format:check` (passed).
  - `pnpm build && pnpm typecheck && pnpm lint && pnpm verify:gate` (`919/919` scenarios, `0` violations).
  - `pnpm --filter @erp/shared test` (`1` passed in `1` file).
  - `TZ=Pacific/Auckland pnpm --filter web test` (`174` passed in `41` files).
  - `pnpm --filter @erp/server exec vitest run --maxWorkers=1` (`688` passed in `91` files).
  - `pnpm --filter web exec playwright test e2e/m22.dynamic-relations.spec.ts --repeat-each=2 --workers=1` (`8 passed (34.9s)`).
- **Deferred:** None.

## M23 — Fluent ORM SDK v3 (`env.<app>.<model>`) (2026-12-13)

- **Built:**
  - **Shared Contracts (`packages/shared/src/scripting.ts`):** Exported `ORM_MAX_INCLUDE_FIELDS = 5`, `ORM_OPERATORS`, `OrmOperator`, `OrmOperatorMap`, `OrmWhereFilter`, and `OrmScheduleActivityInput`.
  - **QuickJS Sandbox & Compiler (`apps/server/src/scripting/{compiler,worker}.ts`):** Added `env` argument to `__sm_script_entry` and injected frozen `env` Proxy + immutable `OrmQueryBuilder` + `OrmModelHandle` (`env.<app>.<model>`, `env.current.<model>`, `env.model(name)`) with shorthand filter compiler (`eq`, `neq`, `gt`, `gte`, `lt`, `lte`, `in`, `notIn`, `contains`, `startsWith`, `isNull`, `Decimal`-safe), `.where()`, `.orWhere()`, `.include()`, `.orderBy()`, `.limit()`, `.offset()`, `.select()`, `.all()`, `.first()`, `.find()`, `.findMany()`, `.count()`, `.exists()`, `.sum()`, `.avg()`, `.min()`, `.max()`, `.updateWhere()`, `.create()`, `.update()`, `.delete()`, `.upsert()`, `.logNote()`, `.scheduleActivity()`, `.transition()`, while keeping `db.*` 100% backward compatible.
  - **Server Host Bridge, Relations & Typegen (`apps/server/src/`):** Added `hydrateOrmIncludes` in `data/relations.ts` (zero N+1 batched M2O/O2M/M2M hydration capped at `ORM_MAX_INCLUDE_FIELDS = 5` and `MAX_HYDRATED_CHILDREN = 200` with target `read` permission, company scope, and RLS), `WorkflowExecutor.executeTransitionInTrx` in `workflows/executor.ts`, `RESET ROLE` restoration for nested `withCompanyDbContext` inside outer owner transactions in `db/rls.ts`, `orm.{upsert,logNote,scheduleActivity,transition}` handlers in `scripting/sdk-handlers.ts`, and `declare const env: EnvApi;` with per-app/per-model `OrmModelHandle<Model_*>` and `EnvCurrentApi` in `scripting/typegen.ts`.
  - **Frontend Script Editor (`apps/web/src/`):** Added `ORM_SNIPPET_KINDS`, `buildOrmSnippet`, and `appendSnippetToSource` in `features/builder/scripts/script-editor-helpers.ts`, quick-insert `env` snippet selector & Insert button in `routes/builder-script-editor.tsx`, and 100% EN/AR i18n parity (`builder.scripts.editor.snippets.*` in `en.json` and `ar.json`).
  - **Gate Tests & Registry:** Updated `scripts/verify-gate.mjs` (`D: 1..152`, `V: 1..166`, `M: 1..128` → `935` scenarios); added `apps/server/test/m23.fluent-orm.gate.test.ts` (`D145`–`D152`), `apps/web/src/test/m23.gate.test.tsx` (`V163`–`V166`), and `apps/web/e2e/m23.fluent-orm.spec.ts` (`M125`–`M128` + EN LTR / AR RTL `@axe-core/playwright` WCAG AA).
- **Verified:**
  - `pnpm format && pnpm format:check`
  - `pnpm build && pnpm typecheck && pnpm lint && pnpm verify:gate` (`935/935` scenarios, `0` violations)
  - `pnpm --filter @erp/shared test` (`1` passed in `1` file)
  - `TZ=Pacific/Auckland pnpm --filter web test` (`178` passed in `42` files)
  - `pnpm --filter @erp/server exec vitest run --maxWorkers=1` (`696` passed in `92` files)
  - `pnpm --filter web exec playwright test e2e/m23.fluent-orm.spec.ts --repeat-each=2 --workers=1` (`8` passed)
- **Deferred:** None.

## M24 — Zero-Rewrite Version Compatibility Engine — 2026-12-13

**Built:**

- **Migration `031_version_compatibility.ts`:** Added `sdk_version`, `source_format_version`, and `compat_migrations_json` to `_sys_apps`, `sdk_version` to `_sys_scripts`, and `_sys_compat_notices` with unique index `(app_id, COALESCE(script_id, ''), code)` and `REVOKE ALL PRIVILEGES` from `sm_app_user`.
- **Shared Contracts (`packages/shared/src/compat.ts`, `packages.ts`, `errors.ts`):** Bumped `PLATFORM_VERSION` to `"2.0.0"`, added `SUPPORTED_SDK_VERSIONS` (`["1.0", "1.5", "2.0"]`), `SMAPP_SUPPORTED_FORMAT_VERSIONS` (`[1, 2]`), `ManifestMigrationStepSchema`, `PackageCompatibilitySummarySchema`, `CompatNoticeDtoSchema`, `AppCompatibilityReportSchema`, `UpdateAppCompatibilityInputSchema`, `PLATFORM_VERSION_TOO_OLD`, `UNSUPPORTED_FORMAT_VERSION`, and `UNSUPPORTED_SDK_VERSION`.
- **Server Package & Runtime Compatibility (`apps/server/src/packages/migrator.ts`, `planner.ts`, `applier.ts`, `exporter.ts`, `scripting/*`, `compat/service.ts`, `routes/compat.ts`):**
  - Verifies `minPlatformVersion` (`422 PLATFORM_VERSION_TOO_OLD`) and `formatVersion > 2` (`422 UNSUPPORTED_FORMAT_VERSION`) while preserving `400 PACKAGE_INVALID` for malformed manifests.
  - Runs `verifySmappPackageSignature` on the raw incoming package **before** deterministic `v1 -> v2` manifest migration.
  - Exports `formatVersion: 2` with `manifest.sdkVersion`, `manifest.minPlatformVersion`, and per-script `sdkVersion`.
  - Exposes frozen `ctx.runtime = { sdkVersion, platformVersion }` in QuickJS (`worker.ts` & `typegen.ts`), loads `"1.0"`/`"1.5"` shims (`db.find` alias and plain-object hook return auto-wrapping with non-blocking `_sys_compat_notices` telemetry), and exposes `GET/PATCH /meta/apps/:appId/compatibility`.
- **Frontend UI (`apps/web/src/lib/api/compat.ts`, `PackageImportCard.tsx`, `AppCompatibilityCard.tsx`, `builder-models.tsx`, `en.json`, `ar.json`):** Added **Compatibility & Auto-Migration** banner in Package Plan preview, `AppCompatibilityCard` in Builder with status badge, applied migrations, runtime notices, Clear Notices, and Upgrade SDK to `2.0` actions, with 100% EN/AR i18n parity and logical Tailwind utilities.
- **Gate Tests & Registry:** Registered `D153`–`D160`, `V167`–`V170`, `M129`–`M132` (`951/951` scenarios) in `scripts/verify-gate.mjs`, `apps/server/test/m24.version-compat.gate.test.ts`, `apps/web/src/test/m24.gate.test.tsx`, and `apps/web/e2e/m24.version-compat.spec.ts`.

## M25 — `APPS_PATHS` Discovery & Odoo-Style App Gallery — 2026-12-13

- **Built:**
  - **Migration `032_app_gallery_lifecycle.ts`:** Added `installed_state`, `source_kind`, `source_hash`, `depends_json`, and `uninstalled_at` to `_sys_apps`; registered in `apps/server/src/db/migrate.ts` and `apps/server/src/db/client.ts`.
  - **Configuration & Shared Contracts (`apps/server/src/config.ts`, `packages/shared/src/gallery.ts`, `packages.ts`, `errors.ts`, `index.ts`):** Added `APPS_PATHS` + `SILVERMOON_CONFIG_FILE`, `GalleryAppStatus`, `GalleryAppCardDto`, `GalleryScanResponseDto`, `GalleryPlanRequestDto`, `GalleryPlanResponseDto`, `GalleryInstallRequestDto`, `GalleryInstallResponseDto`, `GalleryUninstallInputDto`, `GalleryUninstallResponseDto`, optional `depends` & `category` on `SmappManifestSchema`, and `GALLERY_*` error codes.
  - **Server Discovery & Lifecycle (`apps/server/src/gallery/{errors,scanner,service}.ts`, `routes/gallery.ts`, `auth/stub.ts`, `metadata/repository.ts`, `data/{catalog,runtime,search,errors}.ts`, `routes/data.ts`, `jobs/{service,worker}.ts`, `app.ts`, `index.ts`):**
    - Symlink-safe discovery of `*.smapp` files and exploded app folders (`manifest.json` + `scripts/*.ts`) with SHA-256 `sourceHash` and M24 compatibility checks.
    - Admin/builder-only `/meta/gallery*` endpoints (`GET /meta/gallery`, `POST /meta/gallery/scan`, `POST /meta/gallery/:appApiName/plan`, `POST /meta/gallery/:appApiName/install`, `POST /meta/gallery/:appApiName/uninstall`).
    - Topological dependency resolution with cycle/missing detection, safe upgrade preserving records, safe uninstall preserving schema/data while hiding from `/catalog`, `/data/:appSlug/*`, and `jobs/`, and purge uninstall (`DROP SCHEMA CASCADE` + `purgeAppAndSchema`) requiring exact `confirmAppName`.
  - **Frontend UI (`apps/web/src/lib/api/gallery.ts`, `features/builder/gallery/gallery-helpers.ts`, `routes/builder-gallery.tsx`, `app/router.tsx`, `features/builder/BuilderShell.tsx`, `en.json`, `ar.json`):** Added `/builder/gallery` with search, status filters, Refresh/Scan, card grid, Install/Upgrade Plan modal, and Safe vs Purge Uninstall dialog with 100% EN/AR i18n parity and logical Tailwind utilities.
  - **Gate Tests & Registry:** Registered `D161`–`D168`, `V171`–`V174`, `M133`–`M136` (`967/967` scenarios) in `scripts/verify-gate.mjs`, `apps/server/test/m25.app-gallery.gate.test.ts`, `apps/web/src/test/m25.gate.test.tsx`, and `apps/web/e2e/m25.app-gallery.spec.ts`.
- **Verified:**
  - `pnpm format && pnpm format:check && pnpm build && pnpm typecheck && pnpm lint && pnpm verify:gate` (`967/967` scenarios, `0` violations).
  - `pnpm --filter @erp/shared test` (`1` passed in `1` file).
  - `TZ=Pacific/Auckland pnpm --filter web exec vitest run --maxWorkers=2` (`186` passed in `44` files).
  - `pnpm --filter @erp/server exec vitest run --maxWorkers=1` (`712` passed in `94` files).
  - `pnpm --filter web exec playwright test e2e/m25.app-gallery.spec.ts --repeat-each=2 --workers=1` (`8` passed).
- **Deferred:** None.

## M26 — Odoo-Style Database Manager (`/db/manager`) & `/login` DB Selector — 2026-12-14

- **Built:**
  - **Config & Shared Contracts (`apps/server/src/config.ts`, `.env.example`, `packages/shared/src/db-manager.ts`, `auth.ts`, `errors.ts`, `routes.ts`, `index.ts`):** Added `DB_MANAGER_ENABLED` (default `false`), `DB_MASTER_PASSWORD` (min 12 chars when enabled), `DB_ADMIN_URL`, `DB_FILTER`, `DB_SUBDOMAIN_ROUTING`, `DB_POOL_MAX_TENANTS` (default `16`); shared schemas (`DB_NAME_PATTERN`, `RESERVED_DB_NAMES`, `DatabaseSummaryDto`, `DatabasePublicListResponseDto`, `DbManagerListInputSchema`, `CreateDatabaseInputSchema`, `DeleteDatabaseInputSchema`, `LoginInputSchema.database`), `EXACT_API_ROUTES`, and `DB_*` error codes.
  - **Multi-DB Pool Registry, Manager & Auth (`apps/server/src/db/{errors,pool-registry,manager}.ts`, `routes/{db-manager,auth}.ts`, `data/runtime.ts`, `app.ts`, `index.ts`):** Added bounded LRU `DbPoolRegistry`, `AsyncLocalStorage` + `createRoutableDbClient` Proxy, `ModelRuntimeCache` DB namespace isolation, `onRequest` routing (subdomain -> `sm_db` `HttpOnly` cookie -> default DB), `GET /db/list`, Master-Password + per-IP rate-limited `POST /db/manager/{list,create,delete}`, and `POST /auth/login` `database` + `sm_db` cookie support.
  - **Frontend UI (`apps/web/src/lib/api/db-manager.ts`, `auth.ts`, `features/auth/AuthContext.tsx`, `routes/login.tsx`, `routes/db-manager.tsx`, `app/router.tsx`, `vite.config.ts`, `deploy/Caddyfile`, `en.json`, `ar.json`):** Added `/login` DB dropdown (shown when `> 1` DB) + subtle Manage Databases link (when `enabled`), `/db/manager` with in-memory-only Master Password unlock, DB cards, Create/Delete dialogs, 100% EN/AR i18n parity, and logical Tailwind utilities.
  - **Gate Tests & Registry (`scripts/verify-gate.mjs`, `apps/server/test/m26.db-manager.gate.test.ts`, `apps/web/src/test/m26.gate.test.tsx`, `apps/web/e2e/m26.db-manager.spec.ts`):** Registered `D169`–`D176`, `V175`–`V178`, `M137`–`M140` (`983/983` scenarios).
- **Verified:**
  - `pnpm format && pnpm format:check && pnpm build && pnpm typecheck && pnpm lint && pnpm verify:gate` (`983/983` scenarios, `0` violations).
  - `pnpm --filter @erp/shared test` (`1` passed in `1` file).
  - `TZ=Pacific/Auckland pnpm --filter web exec vitest run --maxWorkers=2` (`190` passed in `45` files).
  - `pnpm --filter @erp/server exec vitest run --maxWorkers=1` (`720` passed in `95` files).
  - `pnpm --filter web exec playwright test e2e/m26.db-manager.spec.ts --repeat-each=2 --workers=1` (`8` passed).
- **Deferred:** None.

## M27 — `v2.0.0` Release, Versioned Docs (`2.0.0`) & AI Skill Sync — 2026-12-14

- **Built:**
  - **Versioned Documentation (`apps/docs/`):** Added 5 new docs (`platform/developer-mode-chatter-actions.md`, `platform/menus-and-app-settings.md`, `platform/app-gallery-and-db-manager.md`, `scripting/fluent-orm-v3.md`, `scripting/version-compatibility.md`), updated `intro.md`, `ai-skill.md`, `changelog.md`, `platform/models-and-relations.md`, `scripting/{overview,dynamic-ui-and-libraries,recipes}.md`, `smapp/{anatomy,coding-and-validating}.md`, `sidebars.ts`, and `docusaurus.config.ts`; cut immutable `2.0.0` snapshot (`versioned_docs/version-2.0.0/`, `versioned_sidebars/version-2.0.0-sidebars.json`, `versions.json = ["2.0.0", "1.5.0"]`, `lastVersion: "2.0.0"`).
  - **AI Skill v2.0.0 & Validator (`skills/silver-and-moon/` + `~/.gemini/config/skills/silver-and-moon/`):** Updated `SKILL.md`, `references/{scripting-v2,smapp-schema,cookbook-pos-and-erp}.md`, added `references/scripting-v3-orm.md`, upgraded `scripts/validate-smapp.mjs` for `formatVersion: 1 | 2`, `manifest.depends`, and exploded app folders (`manifest.json` + `scripts/*.ts`), and synced identically to `/home/ahmed/.gemini/config/skills/silver-and-moon/`.
  - **Release Alignment & Gate (`D177`–`D180`):** Aligned root & workspace `package.json` versions (`package.json`, `packages/shared/package.json`, `apps/server/package.json`, `apps/web/package.json`, `apps/docs/package.json`) to `"2.0.0"`, updated `scripts/verify-gate.mjs` (`D: 1..180` -> `987/987` scenarios), and added `apps/server/test/m27.v2-release.gate.test.ts`.
- **Verified:**
  - `pnpm format && pnpm format:check`
  - `pnpm build && pnpm typecheck && pnpm lint && pnpm verify:gate` (`987/987` scenarios, `0` violations)
  - `pnpm --filter @erp/docs build`
  - `pnpm --filter @erp/shared test` (`1` passed in `1` file)
  - `TZ=Pacific/Auckland pnpm --filter web exec vitest run --maxWorkers=2` (`190` passed in `45` files)
  - `pnpm --filter @erp/server exec vitest run --maxWorkers=1` (`724` passed in `96` files)
- **Deferred:** None.

## M28 — Critical Security, Multi-DB Isolation, RLS & Production Boot Fixes — 2026-12-14

- **Built:**
  - **Production Boot Fix (`packages/shared/package.json`, `apps/server/package.json`):** Updated `packages/shared/package.json` `main`, `types`, and `exports["."]`/`exports["./routes"]` `default` & `types` to `./dist/*.js` and `./dist/*.d.ts` so `node apps/server/dist/index.js` boots without `--conditions=production`; added `"start": "node dist/index.js"` to `apps/server/package.json`.
  - **Multi-DB Isolation & `/db/manager` (`apps/server/src/db/{pool-registry,manager}.ts`, `auth/csrf.ts`, `routes/auth.ts`, `app.ts`, `index.ts`):** Updated `createDatabase()` to update migration `006`'s seeded `MAIN` company in-place (`companyCount === 1`); added per-tenant `dataDb` (`DATABASE_APP_URL`) routing via `DbPoolRegistry` (`createRoutableDataDbClient`); added 5s short-TTL caching on `GET /db/list` (invalidated on create/delete) and validated `sm_db` cookie/subdomain against visible DBs before allocating a pool; cleared `sm_db` on `/auth/logout` and `/auth/logout-all`; allowed valid tenant subdomain origins in CSRF when `DB_SUBDOMAIN_ROUTING=true`.
  - **Systemic RLS & `sm_app_user` Script Fixes (`apps/server/src/db/migrations/033_rls_hook_helpers.ts`, `024_rls_and_composite_fks.ts`, `migrate.ts`, `rls.ts`, `settings/service.ts`, `scripting/dispatcher.ts`, `workflows/executor.ts`, `actions/executor.ts`, `wizards/executor.ts`, `chatter/service.ts`, `routes/data.ts`):** Added migration `033_rls_hook_helpers.ts` with narrow `SECURITY DEFINER` SQL helpers (`sm_hook_*`) so `settings.get`, `orm.logNote`, and `orm.scheduleActivity` work under `sm_app_user` and roll back atomically on `abort()` while keeping zero direct `_sys_*` table privileges; guarded `RESET ROLE` in `withCompanyDbContext` against `25P02`; routed `WorkflowExecutor`, `ActionExecutor`, `WizardExecutor`, `ChatterService.completeRecordActivity`, and `ScriptDispatcher.deleteRecordWithHooks` fast-path through `withCompanyDbContext({ db, dataDb, companyId })`; preserved active `companyId` for `shared` model hooks.
  - **Security & Permission Hardening (`workflows/executor.ts`, `jobs/{errors,worker}.ts`, `actions/executor.ts`, `chatter/service.ts`):** Scrubbed secrets in `WorkflowExecutor` thrown `ScriptError`; denied deactivated or role-less actors in `JobWorker.resolveActor` with `FORBIDDEN`; enforced `action.visibility_expr` server-side in `ActionExecutor`; required model `"update"` permission on Chatter mutations, restricted `deleteRecordActivity` to creator/assignee/`admin`, and flushed `budget.logs` to `_sys_script_logs` in `completeRecordActivity`.
  - **Gate Tests & Registry (`scripts/verify-gate.mjs`, `apps/server/test/m28.security-multidb-hardening.gate.test.ts`):** Registered `D181`–`D188` (`995/995` scenarios).
- **Verified:**
  - `pnpm format && pnpm format:check`
  - `pnpm build && pnpm typecheck && pnpm lint && pnpm verify:gate` (`995/995` scenarios, `0` violations)
  - `pnpm --filter @erp/shared test` (`1` passed in `1` file)
  - `TZ=Pacific/Auckland pnpm --filter web exec vitest run --maxWorkers=2` (`190` passed in `45` files)
  - `pnpm --filter @erp/server exec vitest run --maxWorkers=1` (`732` passed in `97` files)
- **Deferred:** None.

## M29 — Frontend ERP Stability, Forms, Relations & Builder Fixes — 2026-12-19

- **Built:**
  - **Builder Relation Config Persistence (`apps/web/src/routes/builder-model-detail.tsx`):** Added diff checks for all 7 relation config properties (`inverseFieldId`, `columns`, `sumColumns`, `domain`, `allowLinkExisting`, `allowCreateNew`, `allowReassign`) in `handleSaveFieldDialog`.
  - **Dynamic Overrides & UI Rules Validation (`apps/web/src/features/records/form-schema.ts`, `apps/web/src/routes/record-form.tsx`):** Updated `buildFormSchema` to accept `dynamicOverrides` and `uiRuleState` (`hiddenFields`, optional `requiredFields`), skipping validation for hidden fields, enforcing dynamic `required: true`, and accepting dynamic `options`. Wired `formResolver` in `record-form.tsx` to evaluate `uiRuleState` against the validated values and read `dynamicOverridesRef.current`.
  - **Database Switching & Cache Isolation (`apps/web/src/routes/login.tsx`, `apps/web/src/features/auth/AuthContext.tsx`):** Kept `/login?db=<name>` on the login form when already authenticated; cleared `queryClient` and `catalogEtagCache` on `login()` before setting `user`.
  - **M2O Relation Picker Label Retention & States (`apps/web/src/features/records/field-widgets.tsx`):** Renamed/expanded label override to `selectedLabelOverride` on selection from search results and added loading and error states in the dropdown.
  - **Company Switch Isolation (`apps/web/src/routes/record-list.tsx`):** Keyed `<RecordListView>` by `${user?.id ?? "anon"}:${company.code}:${appApiName}.${modelApiName}`.
  - **Preserve Business `SCRIPT_ABORTED` Messages (`apps/web/src/lib/errors/index.ts`, `apps/web/src/features/actions/ActionBar.tsx`, `apps/web/src/routes/record-form.tsx`):** Returned non-empty `error.message` when `error.code === "SCRIPT_ABORTED"`, falling back to `t("errors.SCRIPT_ABORTED")` when empty; switched `ActionBar`, `onLoad`, and `fieldChange` error handlers to `getErrorMessage(t, err)`.
  - **App Settings Dirty-Only Save & Accurate Reset Scope (`apps/web/src/routes/app-settings.tsx`):** Filtered `handleSaveAll` to submit only modified settings; passed `scope: s.resolvedScope` for per-row Reset.
  - **O2M Inline Table Picker & `datetime` Cell (`apps/web/src/features/records/OneToManyTableWidget.tsx`):** Upgraded `InlineManyToOneSelect` to searchable combobox using `fetchRelationOptions` with domain and loading/error states; added `datetime-local` cell input with `utcIsoToLocalInput`/`localInputToUtcIso` conversion.
  - **Unsaved Edits Guard (`apps/web/src/routes/record-form.tsx`, `apps/web/src/features/records/WorkflowStatusBar.tsx`, `apps/web/src/features/records/RecordChatterDrawer.tsx`):** Added `onBeforeTransition` and `onBeforeCompleteActivity` hooks + confirmation dialog (**"Save changes first"** / **"Discard & Continue"**) when `isDirty === true`.
  - **Chatter Drawer Guards & States (`apps/web/src/features/records/RecordChatterDrawer.tsx`):** Disabled Schedule Activity Save when `!selectedTypeId`, added hint when no activity types exist, and rendered loading/error states for `timelineQuery` and `activitiesQuery`.
  - **Builder Gallery Uninstall Error & Destructive Upgrade Confirm (`apps/web/src/routes/builder-gallery.tsx`):** Rendered uninstall errors inside the open Uninstall dialog and added a destructive-upgrade confirmation checkbox gating `confirmDestructive` when a plan has destructive model steps.
  - **M2M Tags Widget UUID Array Support (`apps/web/src/features/records/ManyToManyTagsWidget.tsx`):** Accepted both `{ id, label }` objects and plain UUID strings, resolving labels via `fetchRelationOptions`/`fetchRecordList`.
  - **i18n (`apps/web/src/lib/i18n/en.json`, `ar.json`):** Added matching EN/AR keys for unsaved action dialog, chatter hints/errors, and gallery destructive-upgrade confirmation (100% parity).
  - **Gate Tests & Registry (`scripts/verify-gate.mjs`, `apps/web/src/test/m29.frontend-stability.gate.test.tsx`, `apps/web/e2e/m29.frontend-stability.spec.ts`):** Registered `V179`–`V184` and `M141`–`M142` (`1003/1003` scenarios).
- **Verified:**
  - `pnpm format && pnpm format:check` (passed)
  - `pnpm build && pnpm typecheck && pnpm lint && pnpm verify:gate` (`1003/1003` scenarios, `0` violations; `server=732, shared=1, web-unit=196, web-e2e=273`)
  - `pnpm --filter @erp/shared test` (`1` passed in `1` file)
  - `TZ=Pacific/Auckland pnpm --filter web exec vitest run --maxWorkers=2` (`196` passed in `46` files)
  - `pnpm --filter web exec playwright test e2e/m29.frontend-stability.spec.ts --repeat-each=2 --workers=1` (`4` passed, 2x2 repeats)
- **Deferred:** None.

## M30 — Scripting Engine, Packages, App Gallery & Metadata Rebuild Integrity — 2026-12-19

- **Built:**
  - **`.smapp` Menus & Cycle Detection (`apps/server/src/packages/applier.ts`):** Moved `_sys_app_menus` insertion after `_sys_dashboards` so dashboard menu items resolve real `dashboard_id`; replaced only `package_managed = true` menus on upgrade (preserving customer-added menus); added DFS `inStack` cycle detection throwing `APP_MENU_CYCLE`.
  - **Library Topological Sort & Dependent Recompilation (`apps/server/src/packages/applier.ts`, `apps/server/src/scripting/service.ts`):** Topologically sorted `library` scripts by `lib:<name>` import edges in `applier.ts`; added transitive reverse-dependency recompilation in `ScriptService.updateScript` inside the same transaction.
  - **Gallery Purge FK Protection, Model Deps, Exporter & Scanner (`apps/server/src/gallery/service.ts`, `apps/server/src/gallery/scanner.ts`, `apps/server/src/packages/exporter.ts`):** Blocked `uninstallGalleryApp` purge on active cross-app `_sys_relations` FKs (`409 GALLERY_HAS_DEPENDENTS`); matched `issue.target.split(".")[0]` against `scheduledApps` in `planGalleryInstall`; resolved cross-app `one_to_many` `inverseFieldApiName` in `exporter.ts`; preserved `schedules`, `permissions`, merged inline + folder `scripts`, and `@watchFields` header metadata in `scanner.ts`.
  - **Package-Lock Enforcement (`apps/server/src/menus/service.ts`, `apps/server/src/settings/service.ts`):** Enforced `assertPackageItemUnlocked` on locked/package-managed menus and setting definitions.
  - **Metadata Rebuild `change_type` Index Preservation & Preflight (`apps/server/src/metadata/rebuild/{differ,preflight,planner}.ts`, `apps/server/src/metadata/verify.ts`):** Dropped and recreated user-defined `_sys_indexes` referencing `change_type` fields onto the new live `f_<id>` columns (deduplicated via `rebuiltIndexIds`); upgraded `verifyModel` to inspect `pg_index`/`pg_attribute` column bindings and uniqueness; added `checkDuplicateCastValues` preflight on cast expressions whenever `desired.input.unique` is true; blocked archiving active workflow `select` fields and `one_to_many` inverse `many_to_one` fields; validated `change_required` `backfillValue` against desired field config.
  - **`OrmQueryBuilder.updateWhere()` Batch Safety (`apps/server/src/scripting/worker.ts`):** Fixed `limitVal` check and enforced 100-row batch cap (`BULK_LIMIT_EXCEEDED`) when probing `effectiveLimit + 1` rows.
  - **`WizardExecutor` Secrets/HTTP, `ctx.changedField`, Uniform Shims & Child Hook Logs (`apps/server/src/routes/data.ts`, `wizards/executor.ts`, `actions/executor.ts`, `workflows/executor.ts`, `chatter/service.ts`, `scripting/dispatcher.ts`):** Wired `secretsService`/`httpFetchTransport`/`trigger: "action"` and secret scrubbing in `WizardExecutor.submitWizard`; exposed `changedField: input.field` in `runFieldChange`; passed effective `sdkVersion` and `platformVersion` and recorded `compatNotices` across `ActionExecutor`, `WorkflowExecutor`, `WizardExecutor`, and `ChatterService`; flushed child hook `budget.logs` on hookless parent fast-paths in `ScriptDispatcher`.
  - **`typegen.ts` Signatures & Sandbox Hardening (`apps/server/src/scripting/typegen.ts`, `worker.ts`, `runner.ts`):** Fixed `db.*(app, model, ...)` signatures, `sort?: string`, and `abort(code, message, fieldErrors?)`; removed `__hostCall` from the script wrapper parameters so it remains private inside the SDK bootstrap closures; guarded `runner.ts` `writeResponse()` against calling `armHardTimer()` after `settled === true`.
  - **Gate Tests & Registry (`scripts/verify-gate.mjs`, `apps/server/test/m30.scripting-packages-rebuild.gate.test.ts`, `m5a.scripting.gate.test.ts`):** Registered `D189`–`D196` (`1011/1011` scenarios); updated `T10` in `m5a.scripting.gate.test.ts` to exercise the SAB bridge via `db.get` now that `__hostCall` is private.
- **Verified:**
  - `pnpm format && pnpm format:check` (passed)
  - `pnpm build && pnpm typecheck && pnpm lint && pnpm verify:gate` (`1011/1011` scenarios, `0` violations)
  - `pnpm --filter @erp/shared test` (`1` passed in `1` file)
  - `TZ=Pacific/Auckland pnpm --filter web exec vitest run --maxWorkers=2` (`196` passed in `46` files)
  - `pnpm --filter @erp/server exec vitest run --maxWorkers=1` (`740` passed in `98` files)
- **Deferred:** None.

## M31 — QuickJS Worker Pool, Multi-DB Background Jobs, Tenant Auto-Migrations & Ops Hardening — 2026-12-19

- **Built:**
  - **Warm QuickJS Worker Pool (`apps/server/src/scripting/worker-pool.ts`, `worker.ts`, `runner.ts`, `config.ts`, `.env.example`, `app.ts`, `index.ts`):** Added `SCRIPT_WORKER_POOL_SIZE` (integer, default `4`, min `1`, max `32`). Kept warm `worker_threads` alive with `quickjs-emscripten` WASM initialized once per thread, allocating a fresh QuickJS `Runtime` + `Context` per invocation (disposed in `finally`) for zero cross-script/cross-tenant leakage. Added bounded ephemeral re-entrant overflow slots via `AsyncLocalStorage` so nested hook invocations blocked in `Atomics.wait` never deadlock the pool (fixed `M5b T26`). Terminated and replaced workers on timeout, OOM, or crash; called `.unref()` on idle workers and shut down cleanly in `app.close()`.
  - **Lazy Tenant DB Auto-Migration (`apps/server/src/db/pool-registry.ts`, `app.ts`):** Added `ensureMigrated(dbName, db)` running `runMigrations(db)` lazily on first tenant pool access with deduplication via an in-flight `Map<string, Promise<void>>` lock; cleared migrated markers on LRU eviction, `evict()`, and `closeAll()`. Wired into `app.ts` `onRequest` hook for visible tenant DBs.
  - **Multi-DB `JobWorker` (`apps/server/src/jobs/worker.ts`, `app.ts`):** Polled both default DB and all visible tenant DBs via `DbPoolRegistry` + `DbManagerService.listPublicDatabases()`, running each tenant's pending jobs, schedules, emails, and webhooks inside that tenant's DB & `dataDb` RLS context (`withCompanyDbContext`). Wired `routableDb`, `routableDataDb`, `poolRegistry`, and `dbManager` in `app.ts`.
  - **Wire Ignored `.env` Session & Login-Throttle Settings (`apps/server/src/index.ts`, `app.ts`):** Wired `SESSION_IDLE_HOURS`, `SESSION_ABSOLUTE_DAYS`, `LOGIN_MAX_FAILURES`, `LOGIN_WINDOW_MINUTES`, and `LOGIN_LOCK_MINUTES` from `loadConfig()` through `buildApp()` into `SessionService` and `LoginThrottleService`.
  - **Tenant-Namespaced Attachment Storage & Docker Volume (`apps/server/src/attachments/storage.ts`, `attachments/service.ts`, `db/manager.ts`, `docker-compose.prod.yml`):** Namespaced attachment keys by active DB name (`${dbName}/${appId}/${modelId}/${attachmentId}`) with backward-compatible read fallback for legacy 3-segment keys; added `deletePrefix()` on `LocalDiskStorage` and `S3Storage` and invoked it from `DbManagerService.deleteDatabase()`; mounted `attachments_data:/app/data/attachments` on `server` in `docker-compose.prod.yml`.
  - **UUID Validation in `UserService` (`apps/server/src/auth/users.ts`):** Added `isValidUuid(userId)` guards in `updateUser()` and `resetPassword()` returning `404 USER_NOT_FOUND` instead of Postgres `22P02` (`500`).
  - **Gate Tests & Registry (`scripts/verify-gate.mjs`, `apps/server/test/m31.pool-multidb-ops.gate.test.ts`, `apps/server/test/config.test.ts`):** Registered `D197`–`D202` (`1017/1017` scenarios) and updated `config.test.ts` default expectation with `SCRIPT_WORKER_POOL_SIZE: 4`.
- **Verified:**
  - `pnpm format && pnpm format:check` (passed)
  - `pnpm build && pnpm typecheck && pnpm lint && pnpm verify:gate` (`1017/1017` scenarios, `0` violations; `server=746, shared=1, web-unit=196, web-e2e=273`)
  - `pnpm --filter @erp/shared test` (`1` passed in `1` file)
  - `TZ=Pacific/Auckland pnpm --filter web exec vitest run --maxWorkers=2` (`196` passed in `46` files)
  - `pnpm --filter @erp/server exec vitest run --maxWorkers=1` (`746` passed in `99` files, 0 hanging handles)
- **Deferred:** None.

## M32 — Row-Level Record Rules (`ir.rule`) & Field-Level Permissions — 2026-12-19

- **Built:**
  - **Migration `034_record_rules_and_field_acl.ts` (`apps/server/src/db/migrations/034_record_rules_and_field_acl.ts`, `migrate.ts`, `client.ts`):** Created `_sys_record_rules` with `(model_id, active)` index, revoked direct privileges from `PUBLIC` and `sm_app_user`, added narrow `SECURITY DEFINER` `sm_hook_list_record_rules(p_model_id text)` helper, and added `readable_roles jsonb` / `writable_roles jsonb` columns on `_sys_fields`.
  - **Shared Contracts (`packages/shared/src/record-rules.ts`, `index.ts`, `errors.ts`, `metadata.ts`, `rebuild.ts`, `catalog.ts`, `packages.ts`):** Added `RECORD_RULE_PLACEHOLDERS` (`["$user.id", "$user.email", "$company.id"]`), `RecordRuleDto`/create/update/list schemas, `FIELD_ACCESS_DENIED` (`403`), `RECORD_RULE_NOT_FOUND` (`404`), `readableRoles`/`writableRoles` on field/rebuild/catalog/package DTOs (plus `readonly?: boolean` on `CatalogFieldSchema`), and `SmappRecordRuleSchema` / `recordRules` on `SmappPackageSchema`.
  - **Server Enforcement & APIs (`apps/server/src/data/record-rules.ts`, `field-acl.ts`, `routes/record-rules.ts`, `app.ts`, `filter.ts`, `runtime.ts`, `query.ts`, `service.ts`, `history.ts`, `csv.ts`, `catalog.ts`, `routes/data.ts`, `scripting/dispatcher.ts`, `scripting/sdk-handlers.ts`, `metadata/*`, `packages/*`):** Added CRUD endpoints with `assertAppUnlocked` + `assertPackageItemUnlocked`; added `created_by`/`updated_by`/`created_at`/`updated_at` aliases in `filter.ts`; composed `AND(global) AND OR(role)` bound-parameter SQL conditions across reads, updates, deletes, soft-delete archives, expand, CSV export, history, and QuickJS SDK (`db.*`/`orm.*`); enforced field read stripping and `403 FIELD_ACCESS_DENIED` on filter/sort/writes; updated `/catalog` to omit unreadable fields and mark read-only fields; persisted `readable_roles`/`writable_roles` as metadata-only rebuild edits; round-tripped `recordRules`, `readableRoles`, and `writableRoles` in `.smapp` export/import.
  - **Frontend UX (`apps/web/src/lib/api/record-rules.ts`, `features/builder/ModelRecordRulesCard.tsx`, `routes/builder-model-detail.tsx`, `features/builder/FieldEditorDialog.tsx`, `draft.ts`, `edit-operations.ts`, `routes/record-form.tsx`, `lib/i18n/en.json`, `ar.json`):** Added Builder Record Rules card, Readable/Writable Roles controls in Field Editor Dialog, runtime `readonly: true` rendering and payload stripping on `RecordFormPage`, and full EN/AR i18n parity with logical Tailwind CSS utilities.
  - **Gate Tests & Registry (`scripts/verify-gate.mjs`, `apps/server/test/m32.record-rules-field-acl.gate.test.ts`, `apps/web/src/test/m32.gate.test.tsx`, `apps/web/e2e/m32.record-rules-field-acl.spec.ts`):** Registered `D203`–`D210`, `V185`–`V188`, `M143`–`M146` (`1033/1033` scenarios).
- **Verified:**
  - `pnpm format && pnpm format:check` (passed)
  - `pnpm build && pnpm typecheck && pnpm lint && pnpm verify:gate` (`1033/1033` scenarios, `0` violations)
  - `pnpm --filter @erp/shared test` (`1/1` passed)
  - `TZ=Pacific/Auckland pnpm --filter web exec vitest run --maxWorkers=2` (`47` files, `200/200` tests passed)
  - `pnpm --filter @erp/server exec vitest run test/m32.record-rules-field-acl.gate.test.ts --maxWorkers=1` (`8/8` passed); full server run (`98/100` files, `740` passed; pre-existing `m18.electronics-showcase.gate.test.ts` collection error importing `@erp/shared` from `showcase/electronics-store/seed.ts`)
  - `pnpm --filter web exec playwright test e2e/m32.record-rules-field-acl.spec.ts --repeat-each=2 --workers=1` (`8/8` passed, EN LTR + AR RTL `@axe-core/playwright` clean)
- **Deferred:** None.

## M33 — "Lunar Workbench" Design System, Home Workspace, Unified Search Omnibar, Direct-Edit Form Sheet & Command Palette — 2026-12-20

- **Built:**
  - **Design System Tokens, Typography & RTL/Dark Fixes (`apps/web/index.html`, `index.css`, `components/ui/badge.tsx`, `components/state/EmptyState.tsx`, `components/table/DataTable.tsx`, `features/records/field-widgets.tsx`, `features/records/OneToManyTableWidget.tsx`, `features/records/FilterBar.tsx`):** Loaded `IBM Plex Sans`, `IBM Plex Sans Arabic`, and `IBM Plex Mono` (`tabular-nums`); applied Lunar Workbench cool lunar-mist canvas (`214 24% 96.5%` / `215 28% 7%`), elevated card/popover sheets, Lunar Indigo primary (`228 69% 55%` / `226 100% 72%`), semantic tokens (`--success`, `--warning`, `--info`, high-contrast dark `--destructive`), and soft-tinted `Badge` variants; added illustrated `EmptyState`; added `rtl:rotate-180` on directional icons (`DataTable`, `record-form`, `RelationFormPicker`) and `rtl:-translate-x-5` on boolean switch thumb; replaced hardcoded `"2026-03-15"` default filter date with dynamic UTC date; right-aligned `font-mono tabular-nums` on O2M numeric & `sumColumns` footer cells; added quick "Open linked record" arrow on `RelationFormPicker`.
  - **Backend `GET /me/activities` (`packages/shared/src/chatter.ts`, `apps/server/src/routes/me.ts`, `apps/server/src/app.ts`, `apps/web/src/lib/api/me.ts`):** Added `MyOpenActivityDtoSchema` / `MyOpenActivityListResponseSchema` and lightweight `GET /me/activities` strictly scoped to `(company_id, assigned_to = user.id, status = 'open')` using `ix_sys_record_activities_company_assigned_status`.
  - **Workbench Preferences & Elevated Home Workspace (`apps/web/src/lib/workbench-prefs.ts`, `features/shell/CircularAppLauncher.tsx`, `routes/company-home.tsx`):** Added per-company `localStorage` helpers (`erp:recentRecords:<companyCode>` max 8, `erp:pinnedViews:<companyCode>`, `erp:listDensity`, `erp:chatterOpen`); added always-visible app tile labels + type-to-filter search input on `CircularAppLauncher`; added **My Workspace** strip (My Open Activities, Recently Viewed, Pinned Views) on `company-home.tsx`.
  - **Unified Search Omnibar, Calm Table & Shortcuts (`features/records/ListOmnibar.tsx`, `features/records/KeyboardShortcutsDialog.tsx`, `routes/record-list.tsx`):** Consolidated search, removable filter/view chips, filter builder trigger, saved views, pin/unpin, row density (_Comfortable_ / _Compact_), and column chooser into `ListOmnibar` while preserving existing `data-testid` hooks; added `App / Model` breadcrumbs, sticky `thead`, density & focused-row highlight on `DataTable`, keyboard shortcuts (`n`, `/`, `j`/`k`, `x`, `Enter`, `?`), router `location.state` pager handoff, and primary **"Create first record"** CTA in `EmptyState`.
  - **Direct-Edit Form Sheet, Docked Chatter & Command Palette (`routes/record-form.tsx`, `features/records/RecordChatterDrawer.tsx`, `features/search/GlobalSearchDialog.tsx`, `features/auth/AuthContext.tsx`):** Elevated `max-w-5xl` document sheet with `App / Model / {Display Name}` breadcrumbs, real record display name as Form `<h1>`, `< 1 / N >` Record Pager, sticky Save/Discard pill bar (`isDirty`), `Cmd/Ctrl+S`, `Cmd/Ctrl+Shift+S` (Save & New in both Create & Edit modes), `Esc`, recently viewed tracking; persisted `RecordChatterDrawer` open state (`erp:chatterOpen`) and docked side-by-side on `xl:` screens; upgraded `GlobalSearchDialog` into full grouped Command Palette (Quick Actions, Apps & Models, Recent Records, Global Record Search); added `useOptionalAuth()` in `AuthContext.tsx` for standalone widget test compatibility.
  - **i18n, Gate Tests & Registry (`en.json`, `ar.json`, `scripts/verify-gate.mjs`, `apps/web/src/test/m33.lunar-workbench.gate.test.tsx`, `apps/web/e2e/m33.lunar-workbench.spec.ts`):** Added EN/AR keys with 100% parity; registered `V189`–`V194` and `M147`–`M150` (`1043/1043` scenarios).
- **Verified:**
  - `pnpm format && pnpm format:check` (passed)
  - `pnpm build && pnpm typecheck && pnpm lint && pnpm verify:gate` (`1043/1043` scenarios, `0` violations)
  - `pnpm --filter @erp/shared test` (`1/1` passed)
  - `TZ=Pacific/Auckland pnpm --filter web exec vitest run --maxWorkers=2` (`48/48` files, `206/206` passed after `useOptionalAuth` fix)
  - `pnpm --filter web exec playwright test e2e/m33.lunar-workbench.spec.ts --repeat-each=2 --workers=1` (`8/8` passed, EN LTR + AR RTL `@axe-core/playwright` WCAG AA clean in light & dark themes)
  - Spot-check existing E2E specs: `m4-2.gate.spec.ts` (`15/15` passed after keeping `toggle-filter-builder` visible in omnibar), `m4-3.gate.spec.ts` (`19/19` passed), `m20.devmode-chatter-actions.spec.ts` (`4/4` passed); `m14.navigation-launcher.spec.ts` (`M103` passed; `M104` hit 30s actionability timeout due to ~100 accumulated test apps in the shared dev DB).
- **Deferred:** None.

## M34 — Smart Stat Buttons, First-Class `image` & `file` Fields & Modern Widgets — 2026-12-22

- **Built:**
  - **Shared Contracts (`packages/shared/src/metadata.ts`, `catalog.ts`, `data.ts`, `rebuild.ts`, `packages.ts`, `validators.ts`, `attachments.ts`):** Added `"image"` and `"file"` to `FIELD_TYPES` (with `shape`, `maxSizeBytes`, `allowedMimeTypes`), `"percentage"` & `"rating"` widgets on `number`/`decimal`, optional `currencyCode` on `"currency"`, optional semantic `color` on `select` options (`extractSelectOptions` preserves `color`), `StatButtonOverrideSchema` on `ModelSettingsSchema`, `StatButtonSchema` / `RecordStatsResponseSchema` on `catalog.ts`, nullable `recordId` + `fieldApiName` on `AttachmentDto`, `DEFAULT_ALLOWED_IMAGE_MIMES`, and `.smapp` round-trip support.
  - **Migration & Server Engine (`035_field_attachments.ts`, `migrate.ts`, `client.ts`, `metadata/field-types.ts`, `metadata/verify.ts`, `metadata/settings.ts`, `metadata/rebuild/conversions.ts`, `data/field-runtime.ts`, `data/runtime.ts`, `data/stat-buttons.ts`, `data/catalog.ts`, `attachments/service.ts`, `routes/attachments.ts`, `routes/data.ts`, `packages/exporter.ts`, `packages/applier.ts`, `wizards/executor.ts`):** Made `_sys_attachments.record_id` nullable with `field_api_name`; registered `image` & `file` (`sqlType: "uuid"`) across metadata/runtime/verify/wizard/packages; added `POST /data/:app/:model/field-upload/:fieldApiName` (MIME/magic-byte check, size cap, malware scan, tenant-namespaced storage, field-level ACL) and `GET /data/:app/:model/field-file/:attachmentId` (`?inline=1`, `nosniff`, SVG/HTML/XML/JS/files forced to `attachment`, company + model + field-level ACL); added `resolveStatButtonsBatch` / `resolveStatButtonsForModel` for auto-discovered `many_to_one` inverse relations with Builder overrides on `CatalogModel.statButtons` and `GET /data/:app/:model/:id/stats`.
  - **Frontend Widgets, Stat Buttons & Builder (`lib/api/attachments.ts`, `lib/api/data.ts`, `features/records/SmartStatButtonsBar.tsx`, `date-picker-popover.tsx`, `media-field-widgets.tsx`, `select-colors.ts`, `field-widgets.tsx`, `cell-renderers.tsx`, `filter-editors.tsx`, `list-state.ts`, `components/table/DataTable.tsx`, `routes/record-list.tsx`, `routes/record-form.tsx`, `features/builder/draft.ts`, `field-config-editors.tsx`, `edit-operations.ts`, `en.json`, `ar.json`):** Implemented `ImageFieldWidget`, `FileFieldWidget`, `percentage` (`%` + progress bar), interactive 1–5 star `rating`, per-field `currencyCode` symbol, RTL-safe `DatePickerPopoverField` (Today / Clear while preserving `#field-<apiName>` `.fill("YYYY-MM-DD")`), semantic `select` colors on pills/badge/cells, widget-aware `CELL_RENDERERS`, `SmartStatButtonsBar` with live counts & 1-click drill-down, Builder controls, and 100% EN/AR i18n parity.
  - **Gate Tests & Registry (`scripts/verify-gate.mjs`, `apps/server/test/m34.widgets-stat-buttons.gate.test.ts`, `apps/web/src/test/m34.widgets-stat-buttons.gate.test.tsx`, `apps/web/e2e/m34.widgets-stat-buttons.spec.ts`):** Registered `D211`–`D216`, `V195`–`V200`, `M151`–`M154` (`1059/1059` scenarios).
- **Deferred:** None.

## M35 — Relational Intelligence, Group-By Subtotals, 2D Pivot & Split Preview — 2026-12-22

- **Built:**
  - **Shared Contracts (`packages/shared/src/metadata.ts`, `catalog.ts`, `data.ts`, `packages.ts`):** Added optional `displayTemplate` (max 200 chars) on `ModelSettingsSchema`, `UpdateModelSettingsInputSchema`, `CatalogModelSchema`, and `SmappModelSettingsSchema`; exported `extractDisplayTemplatePlaceholders` and `formatDisplayTemplate`; exported `PivotDimensionSchema`, `PivotMeasureSchema`, `PivotQueryInputSchema`, `PivotCellSchema`, `PivotAxisItemSchema`, and `PivotResultSchema`.
  - **Server — 1-Hop M2O Dot-Path Filtering, `?q=` Search & Print Expansion (`apps/server/src/data/scope.ts`, `filter.ts`, `relation-joins.ts`, `record-rules.ts`, `search.ts`, `service.ts`, `query.ts`, `permissions.ts`, `print/service.ts`):** Added `RelationJoinBuilder` generating deterministic bound-parameter `LEFT JOIN` clauses (`_rel_0`, `_rel_1`, ...) with target model `read` ACL, target field M32 `readableRoles`, target company scope, and target M32 row-level record rules; rejected `>1` hop and non-M2O dot-paths with `DataError("INVALID_QUERY")`; extended `?q=` quick search to match readable 1-hop M2O display fields; added automatic 1-hop M2O expansion in `PrintTemplateService.renderRecord()` via `QueryService.getRecord` with M32 `stripUnreadableRecord`.
  - **Server — Composite Display Templates & 2D Pivot Engine (`apps/server/src/metadata/settings.ts`, `data/runtime.ts`, `data/catalog.ts`, `packages/exporter.ts`, `packages/applier.ts`, `data/aggregate.ts`, `routes/data.ts`):** Validated `{placeholder}` tokens (`SETTINGS_INVALID` on unknown field names), persisted/exposed `displayTemplate` in `ModelRuntime`, `/catalog`, and `.smapp` packages; enforced M32 field-level `readableRoles` and row-level record rules on `AggregateService.aggregate` (and passed `authUser` from route); added `AggregateService.pivot(...)` and `POST /data/:app/:model/pivot` supporting 1D/2D grouping, date buckets, M2O label resolution, measures (`count` | `sum` | `avg` | `min` | `max`), `rowTotals`, `colTotals`, `grandTotal`, and full M32 enforcement.
  - **Web (`apps/web/src/lib/api/data.ts`, `features/records/display-field.ts`, `views-helpers.ts`, `list-state.ts`, `bulk-views-helpers.ts`, `ListOmnibar.tsx`, `GroupedListView.tsx`, `PivotMatrixView.tsx`, `RecordPreviewDrawer.tsx`, `components/table/DataTable.tsx`, `features/builder/model-settings.ts`, `ModelSettingsPanel.tsx`, `FormLayoutBuilderCard.tsx`, `routes/record-list.tsx`, `lib/i18n/en.json`, `ar.json`):** Added `queryModelPivot`; updated `getRecordDisplayLabel` to evaluate `model.displayTemplate` first; added `displayTemplate` editor + live preview in Builder Model Settings; added 0/1/2-level Group-By selector in `ListOmnibar` + collapsible `GroupedListView` with counts, `tabular-nums` subtotals, and lazy row loading; extended `RecordViewMode` to `"table" | "kanban" | "calendar" | "pivot"` with `PivotMatrixView` (sticky headers, totals, UTF-8 BOM CSV export, 1-click drill-down); added row eye icon + Split Preview toggle + `RecordPreviewDrawer` (normal row click unchanged); added 100% EN/AR i18n parity using logical Tailwind CSS only.
  - **Gate Tests & Registry (`scripts/verify-gate.mjs`, `apps/server/test/m35.relational-pivot.gate.test.ts`, `apps/web/src/test/m35.relational-pivot.gate.test.tsx`, `apps/web/e2e/m35.relational-pivot.spec.ts`):** Registered `D217`–`D222`, `V201`–`V204`, `M155`–`M158` (`1073/1073` scenarios).
- **Verified:**
  - `node scripts/verify-gate.mjs` (`1073/1073`, `0` violations)
  - `tsc` build/typecheck on `packages/shared`, `apps/server`, `apps/web` (`0` errors)
  - Prettier `--check` on all touched files (`All matched files use Prettier code style!`)
  - ESLint across all touched files (`0` errors, `0` warnings)
  - Vitest: `packages/shared` (`1/1` passed), `apps/web` (`m35`, `m34`, `m4-4c`: `15/15` passed)
  - Docker/Testcontainers: `/run/docker.sock` is `root:docker` (permission denied for current user), so `apps/server` Testcontainers suite and Playwright E2E suite must be run in CI / Docker-enabled environment.
- **Deferred:** None.

## M36 — Modern Kanban & Calendar Overhaul + Spreadsheet Edit Grid — 2026-12-22

- **Built:**
  - **Helpers & Colors (`apps/web/src/features/records/views-helpers.ts`, `select-colors.ts`):** Added `computeKanbanColumnSubtotal`, `getEligibleKanbanSubtotalFields`, `CALENDAR_GRANULARITIES` / `CalendarGranularity`, `formatCalendarDayIso`, `shiftCalendarDate`, `buildCalendarWeekGrid`, `SELECT_COLOR_DOT_CLASSES`, and `getSelectOptionDotClass`.
  - **Spreadsheet Edit Grid (`apps/web/src/features/records/InlineEditableTable.tsx`, `apps/web/src/routes/record-list.tsx`):** Added opt-in **Edit grid** toggle in the Table toolbar (shown when `model.permissions.update` is true and not grouped; default Table mode unchanged), single-click inline editing for scalar types (`text`, `number`, `decimal`, `boolean`, `date`, `select`) with `Tab`/`Shift+Tab`/`Enter`/`Escape` navigation, read-only enforcement via `isInlineCellEditable` (non-scalar fields, workflow state field, M32 `writableRoles`/`readonly`, archived records, workflow-locked records), Lunar Indigo dirty-cell highlighting, and sticky batch bar with **Save all** (`updateRecord` + `If-Match`) and **Discard**.
  - **Modern Kanban (`apps/web/src/features/records/KanbanBoardView.tsx`):** Added numeric subtotal field switcher (`number`/`decimal` or count-only) with right-aligned `tabular-nums` column totals, rich Lunar cards (optional `image` attachment thumbnail, `getRecordDisplayLabel`, color-coded select badges, summary fields), quick **+ Add** at column bottom when `canCreate` (respecting workflow `initialState`), and pointer/touch DnD (`onPointerDown`/`Move`/`Up`/`Cancel`, 6px threshold, `data-kanban-col` hit-testing) alongside HTML5 DnD and accessible **Move to…** menu.
  - **Modern Calendar (`apps/web/src/features/records/CalendarMonthView.tsx`, `apps/web/src/routes/record-list.tsx`):** Added segmented `Month | Week | Day` switcher preserving existing test IDs (`calendar-view`, `calendar-prev-month`, `calendar-today`, `calendar-next-month`), clickable `+N more` day-agenda dialog with status badges/links/quick-create, color-coded status pills via `select-colors.ts`, and day `+` quick-create pre-filling `activeDateField` (`YYYY-MM-DD` or `YYYY-MM-DDT09:00:00.000Z` for `datetime`).
  - **i18n, Gate Tests & Registry (`en.json`, `ar.json`, `apps/web/src/test/m36.kanban-calendar-grid.gate.test.tsx`, `apps/web/e2e/m36.kanban-calendar-grid.spec.ts`, `scripts/verify-gate.mjs`):** Added 100% EN/AR parity under `views.*` and `grid.*`; registered `V205`–`V210` and `M159`–`M164` (`1085/1085` scenarios).
- **Verified:**
  - `./node_modules/.bin/prettier --check .` (`All matched files use Prettier code style!`)
  - `node scripts/verify-gate.mjs` (`1085/1085`, `0` violations)
  - `./node_modules/.bin/tsc -p apps/web/tsconfig.json --noEmit` (`0` errors)
  - `./node_modules/.bin/eslint` on all touched/new web files (`0` errors, `0` warnings)
  - `(cd apps/web && ./node_modules/.bin/vitest run)` (`51/51` files, `222/222` tests passed)
- **Deferred:** None.

## M37 — Visual Form Studio & Visual Workflow Pipeline Editor — 2026-12-22

- **Built:**
  - **Visual Form Studio (`apps/web/src/features/builder/VisualFormStudio.tsx`, `FormLayoutBuilderCard.tsx`):** Replaced the flat list form layout editor with a live 2-column Lunar Form Sheet canvas while preserving all existing test IDs and save semantics (`updateModelSettings` + query invalidation). Added searchable left unplaced-field palette (drag handle, `apiName`, widget badge, quick `+` add), Header drop zone with chips/Move Up/Down/Remove, Sections zone with 2-column grid, realistic widget previews, drag-and-drop across zones, keyboard reorder, **1-col / 2-col** width toggle, Tabs zone with interactive tab switcher and per-tab drop target, plus dirty badge and **Discard** button.
  - **Visual Workflow Pipeline Editor (`apps/web/src/features/builder/automation/WorkflowPipelineEditor.tsx`, `ModelWorkflowCard.tsx`):** Integrated horizontal state-pipeline designer into the model's Workflow Builder section (preserving all existing CRUD and test IDs). Added live runtime status-stepper preview above the diagram, RTL-aware state chips with **Initial** and **Locked** badges, crisp SVG transition arrows (`from → to`), clickable transition chips, side inspector panel for editing state (`Initial` / `Locked`, connected transitions) or transitions (`name`, `label`, `fromStates`, `toState`, `allowedRoles`, `guardExpr`, `confirmMessage`, `scriptId`, delete), and inline validation (initial state, unique/valid names, valid endpoints).
  - **i18n, Gate Tests & Registry (`en.json`, `ar.json`, `apps/web/src/test/m37.visual-studio.gate.test.tsx`, `apps/web/e2e/m37.visual-studio.spec.ts`, `scripts/verify-gate.mjs`):** Added 100% EN/AR parity under `builder.formStudio.*` and `builder.workflowPipeline.*` using logical Tailwind utilities only; registered `V211`–`V215` and `M165`–`M169` (`1095/1095` scenarios).
- **Verified:**
  - `./node_modules/.bin/prettier --check .` (`All matched files use Prettier code style!`)
  - `node scripts/verify-gate.mjs` (`1095/1095`, `0` violations)
  - `./node_modules/.bin/tsc -p apps/web/tsconfig.json --noEmit` (`0` errors)
  - `./node_modules/.bin/eslint` on all touched/new web files (`0` errors, `0` warnings)
  - `(cd apps/web && ./node_modules/.bin/vitest run)` (`52/52` files, `227/227` tests passed)
- **Deferred:** None.

## M38 — Native Excel (`.xlsx`) Import/Export, Interactive Column Mapping Wizard & Upsert-by-Key — 2026-12-22

- **Built:**
  - **Dependency & Decision Log (`apps/server/package.json`, `docs/decisions.md`):** Installed `exceljs` in `@erp/server` (MIT license) and logged the decision in `docs/decisions.md`. Zero DB migrations.
  - **Shared Contracts (`packages/shared/src/csv.ts`):** Exported `IMPORT_FORMATS`, `ImportFormat`, `ImportColumnMappingSchema`, `ImportColumnMapping`, `ImportPreviewResultSchema`, and `ImportPreviewResult`, and extended `CsvImportResultSchema` backwards-compatibly with optional `updatedRows?: number`.
  - **Server (`apps/server/src/data/xlsx.ts`, `apps/server/src/data/csv.ts`, `apps/server/src/routes/data.ts`):** Added `parseXlsxBuffer` / `buildXlsxBuffer` (bold styled headers, frozen header pane, auto-sized column widths, native number/boolean/date values, formula-injection guard, RTL sheet view when `lang=ar`), `CsvService.exportXlsxBuffer`, `CsvService.previewImport` (with M32 `canWriteField`-filtered auto-suggested mapping), and `CsvService.importTabular` with optional `mapping` and atomic `upsertKey` (`"id"` or active `unique: true` field) inside one transaction with per-row savepoints enforcing `create`/`update` permissions, company scope, and M32 rules. Added `GET /data/:app/:model/export.xlsx`, `POST /data/:app/:model/import/preview`, and extended `POST /data/:app/:model/import`.
  - **Web (`apps/web/src/lib/api/csv.ts`, `apps/web/src/features/records/csv-helpers.ts`, `apps/web/src/features/records/CsvImportDialog.tsx`, `apps/web/src/routes/record-list.tsx`, `en.json`, `ar.json`):** Added `exportRecordsXlsx`, `previewImportFile`, and mapped/upsert `importRecordsCsv` helpers; added **Export Excel (.xlsx)** button (`export-xlsx-btn`) alongside `export-csv-btn`; upgraded `CsvImportDialog` into a 3-step wizard (**Upload → Map Columns & Upsert Key → Review & Commit**) while preserving full `V91` backwards-compatibility; 100% EN/AR i18n parity and logical Tailwind utilities only.
  - **Gate Tests & Registry (`1105` Total):** Added `apps/server/test/m38.xlsx-import.gate.test.ts` (`D223`–`D226`), `apps/web/src/test/m38.xlsx-import.gate.test.tsx` (`V216`–`V218`), `apps/web/e2e/m38.xlsx-import.spec.ts` (`M170`–`M172`), and updated `scripts/verify-gate.mjs` (`D` end `226`, `V` end `218`, `M` end `172`).
- **Verified:**
  - `./node_modules/.bin/prettier --check .` (`All matched files use Prettier code style!`)
  - `node scripts/verify-gate.mjs` (`1105/1105`, `0` violations)
  - `./node_modules/.bin/tsc -p packages/shared/tsconfig.json --noEmit && ./node_modules/.bin/tsc -p apps/server/tsconfig.json --noEmit && ./node_modules/.bin/tsc -p apps/web/tsconfig.json --noEmit` (`0` errors)
  - `./node_modules/.bin/eslint` on all M38 files (`0` errors, `0` warnings)
  - `(cd packages/shared && ./node_modules/.bin/vitest run)` (`1/1` passed)
  - `(cd apps/web && ./node_modules/.bin/vitest run)` (`53/53` files, `230/230` tests passed, incl. `m7.5h.gate.test.tsx` and `m38.xlsx-import.gate.test.tsx`)
  - Server Testcontainers suite (`m38.xlsx-import.gate.test.ts`) could not execute locally because no container runtime is available in this environment.
- **Deferred:** None.

## M39 — Official `starter-apps/` v2.2 Upgrade, Packaged Saved Views, Docs (`2.2.0`) & AI Skill Sync (`2026-12-22`)

### Built

- **Packaged Shared Saved Views (`formatVersion: 2`):**
  - Added `SmappSavedViewSchema` (`{ modelApiName, name, label?, isDefault?, config }`) and optional `savedViews?: SmappSavedView[]` to `SmappPackageSchema` in `packages/shared/src/packages.ts`.
  - Updated `apps/server/src/packages/exporter.ts` to export shared (`scope === "company"`) saved views (deduplicated per `(modelApiName, name)`, excluding personal and role views).
  - Updated `apps/server/src/packages/applier.ts` to idempotently upsert packaged shared saved views into `_sys_saved_views` (`scope: "company"`, per company for company-scoped models, `company_id: null` for shared models) without touching personal or role views.
  - Bumped `PLATFORM_VERSION` to `"2.2.0"` in `packages/shared/src/compat.ts` and updated `packages/shared/test/smoke.test.ts`, `apps/server/test/smoke.test.ts`, and `apps/server/test/m10.launch-hardening.gate.test.ts`.
- **Upgraded Official `starter-apps/` to `v2.2.0`:**
  - Upgraded `contacts-2.2.0.smapp`, `sales-2.2.0.smapp`, `inventory-2.2.0.smapp`, and `accounting-2.2.0.smapp` (`formatVersion: 2`, `sdkVersion: "2.0"`, `minPlatformVersion: "2.2.0"`), showcasing `statButtons`, `image`/`file` fields, modern widgets (`currency`, `percentage`, `rating`, `switch`, colored `pills`/`badge`), composite `displayTemplate`, 1-hop M2O print template expressions, and packaged shared `savedViews`.
  - Removed old `*-1.0.0.smapp` starter files.
  - Extended `skills/silver-and-moon/scripts/validate-smapp.mjs` to validate `savedViews`, `displayTemplate` placeholders, `image`/`file` field config, `statButtons`, and widget compatibility.
- **Docusaurus `2.2.0` Docs & AI Skill Sync:**
  - Added `apps/docs/docs/platform/lunar-workbench-v22.md`, updated `intro.md`, `changelog.md`, `sidebars.ts`, and `docusaurus.config.ts`.
  - Created snapshot `apps/docs/versioned_docs/version-2.2.0/` and `apps/docs/versioned_sidebars/version-2.2.0-sidebars.json`, and updated `apps/docs/versions.json` to `["2.2.0", "2.0.0", "1.5.0"]`.
  - Synced `skills/silver-and-moon/SKILL.md` and `skills/silver-and-moon/references/smapp-schema.md` with all `v2.2.0` features.
- **Gate Tests & Registry (`1113` total):**
  - Added `apps/server/test/m39.v22-release.gate.test.ts` (`D227`–`D230`), `apps/web/src/test/m39.v22-release.gate.test.tsx` (`V219`–`V220`), `apps/web/e2e/m39.v22-release.spec.ts` (`M173`–`M174`).
  - Updated `scripts/verify-gate.mjs` (`D230`, `V220`, `M174` → `1113` scenarios).

### Notes

- `apps/server/test/m27.v2-release.gate.test.ts` retains historic `v2.0.0` release assertions (intentionally left untouched for CTO review).
- Workspace `package.json` version strings were not bumped (only `PLATFORM_VERSION` per brief).

## M40 — Brushed-Silver Brand Logo + Lunar OS Desktop, Bottom Dock & Launchpad App Drawer (`2026-12-22`)

### Built

- **Transparent Brushed-Silver Brand Logo Assets:**
  - Extracted transparent-background RGBA PNGs from `/home/ahmed/Downloads/Generated Image December 22, 2026 - 4_04PM.png` with noise alpha cleanup (corner alpha `0`, `0–255` alpha range):
    - `apps/web/public/brand/silver-moon-logo.png` (`1024x613` full S&M + SILVER & MOON lockup) wired into `apps/web/src/routes/login.tsx`.
    - `apps/web/public/brand/silver-moon-mark.png` (`512x512` centered S&M monogram mark) wired into `apps/web/index.html` favicon and `apps/web/src/features/shell/AppShell.tsx` Topbar.
    - `apps/docs/static/img/logo.png` copy of `silver-moon-mark.png`, wired into `apps/docs/docusaurus.config.ts` (`favicon` and `navbar.logo.src`).
- **Hybrid Per-App Pinned Setting (Zero DB Migration):**
  - Added optional `pinned?: boolean` to `PresetAppIconConfigSchema` and `UploadAppIconConfigSchema` in `packages/shared/src/metadata.ts` and rebuilt `packages/shared/dist`.
  - Added **"Pinned to Desktop by default"** toggle (`icon-studio-pinned-toggle`) to `apps/web/src/features/builder/AppIconStudio.tsx` while preserving `pinned` across preset/upload/tab edits.
  - Added `loadPinnedAppOverrides`, `togglePinnedApp`, `resolvePinnedApps`, `loadRecentApps`, `pushRecentApp`, and `getRecentUnpinnedApps` to `apps/web/src/lib/workbench-prefs.ts`.
  - Hooked `pushRecentApp(company.code, activeAppApiName)` inside `apps/web/src/features/shell/AppShell.tsx`.
- **Lunar OS Desktop Home, Floating Bottom Dock & Launchpad App Drawer:**
  - Added `apps/web/src/features/shell/LunarDesktopLauncher.tsx` (Pinned Apps elevated Lunar tiles + up to 4 Recently Used unpinned apps, preserving `launcher-app-*` test IDs).
  - Added `apps/web/src/features/shell/LunarBottomDock.tsx` (frosted-glass pill dock with App Drawer, up to 4 pinned app shortcuts, Dashboards, and admin-only Builder/Settings).
  - Added `apps/web/src/features/shell/AppLaunchpadOverlay.tsx` (full-screen frosted-glass Launchpad modal with live search, model count badge, and 1-click Pin/Unpin).
  - Updated `apps/web/src/routes/company-home.tsx` with `pb-24` clearance for the floating dock while preserving the My Workspace strip and keeping `CircularAppLauncher.tsx` exported cleanly.
- **i18n & Gate Tests (`1121` total):**
  - Added EN/AR keys with 100% parity (`builder.iconStudio.pinned*`, `desktop.*`, `dock.*`, `launchpad.*`).
  - Added `apps/web/src/test/m40.lunar-os-dock.gate.test.tsx` (`V221`–`V224`) and `apps/web/e2e/m40.lunar-os-dock.spec.ts` (`M175`–`M178`).
  - Updated `scripts/verify-gate.mjs` (`V` end `224`, `M` end `178` → `1121` scenarios).

## M41 — Backend, Security, Scripting, Packages & Starter-Apps Stabilization (`2026-12-24`)

### Built

- Fixed all **26 verified defects** from Tracks 1 & 3 of `docs/reviews/AUDIT-V2.2.md` with zero new DB migrations:
  - **P0 Critical (5):** Ed25519 signature now covers `signature` metadata (strips only `signatureBase64`); Global Search threads `user` and filters searchable/display fields via `canReadField`; `POST /relation-options` enforces `canReadField`, `assertFilterFieldsReadable`, record rules, search ACL, and `stripUnreadableRecord`; O2M/M2M hydration threads `user`, skips unreadable virtual fields, enforces child/target record rules, and strips unreadable fields; Attachments enforce record rules, link staged `image`/`file` `record_id` on save, require `field_api_name IS NOT NULL` on `/field-file/:id`, and support authenticated `?companyId=`.
  - **P1 High (10):** Base `?q=` text search filters `text` fields via `canReadField`; Archive, Restore, and Bulk Archive/Restore/Soft-Delete enforce record rules and strip unreadable fields; CSV/XLSX export supports 1-hop dot-path filters and forwards `?q=`; Aggregate/Pivot reject virtual O2M/M2M fields with `INVALID_QUERY`; `GET /stats` checks parent record rules and omits individual buttons blocked by `FIELD_ACCESS_DENIED`/`NO_COMPANY_ACCESS`; Scripting `db.aggregate` passes `actor`; `before_update`/`before_delete` load `previous` with `actor`; Unlocked `.smapp` upgrades upsert/deduplicate menus instead of duplicating; Starter-app print templates prefix M2O placeholders with `record.`; Starter-app wizard scripts pass `(code, message)` to `abort()` and `worker.ts` tolerates 1-arg `abort(msg)`.
  - **P2 Medium (11):** `deleteRecord` applies `delete` record rules to lock-state and `ifMatch` checks; Field attachment MIME allowlist intersects `this.allowedMimes` (and `DEFAULT_ALLOWED_IMAGE_MIMES` for `image`); `ensureAppUserGrants` re-grants `EXECUTE` on `public.sm_hook_list_record_rules(text)`; Upsert-by-key lookup checks `canReadField` (non-`id`) and applies `update` record rules; Scripting `settings.get`/`secrets.get` call `recordDbCall()`; Gallery safe-uninstall filters `fkRefRows` by `sa.installed_state = "installed"`; Gallery flat `manifest.json` normalizer forwards `recordRules` and `savedViews`; Package exporter moves `domain`, `allowLinkExisting`, `allowCreateNew`, `allowReassign` from `field.config` onto `field.relation`; QuickJS `worker.ts` disposes `vm.newString(triggerName)`; Package applier scopes dashboard lookup by `app_id`; `contacts-2.2.0.smapp` `submit_quick_order_wizard` catches `MODEL_NOT_FOUND` cleanly.
- Added `apps/server/test/m41.audit-stabilization.gate.test.ts` (`D231`–`D238`) and updated `scripts/verify-gate.mjs` (`D` end `238` → `1129` total scenarios).

## M42 — Frontend, Builder, Views, Widgets & Lunar OS Stabilization (`2026-12-24`)

### Built

- Fixed all **15 verified Track 2 defects** from `docs/reviews/AUDIT-V2.2.md` with zero new DB migrations:
  1. `SmartStatButtonsBar.tsx`: Emit `?f=` (`UiFilterState` JSON) instead of `?filter=` AST; updated `V200` assertion in `m34.widgets-stat-buttons.gate.test.tsx`.
  2. `lib/api/attachments.ts`: Append `?companyId=` in `getFieldFileUrl` whenever `companyId` is provided so secondary-company `<img>`/`<a>` previews resolve properly; updated `V199` assertion in `m34.widgets-stat-buttons.gate.test.tsx`.
  3. `lib/workbench-prefs.ts`: Compute baseline pinned apps (`adminPinnedSet` or first 4) independently of `overrides`, then apply user overrides per app.
  4. `PivotMatrixView.tsx`: Coerce `rowKey`/`colKey` to `boolean` (`key === "true"`) for boolean dimension drill-downs.
  5. `routes/record-list.tsx`: Pass `buildCombinedFilterAst(decoded.filter, decoded.q, model)` to both `<PivotMatrixView>` and `<GroupedListView>`.
  6. `routes/record-form.tsx`: Extracted `buildCreateInitialValues(model)` applying `workflow.initialState` for create resets and honored `saveAndNewRef.current` in `updateMutation.onSuccess`.
  7. `RecordPreviewDrawer.tsx`: Rendered `<select>` with `extractSelectOptions` for `select` fields, normalized `""` → `null` for `date`/`decimal`/`select`/`number`, and applied `isInlineCellEditable` with `userRoles` across both drawer mount sites in `record-list.tsx`.
  8. `GroupedListView.tsx` & `record-list.tsx`: Added `catch` error handling, generation ref guard in `loadRows` & `toggleL1`, and `refreshKey` incremented on `RecordPreviewDrawer.onSaved`.
  9. `InlineEditableTable.tsx`: Stored `updatedAt` snapshots per edited `recordId` in a `Map` ref so cross-page edits save cleanly on "Save all".
  10. `packages/shared/src/metadata.ts`, `packages/shared/src/catalog.ts`, `apps/server/src/data/catalog.ts`, `VisualFormStudio.tsx`, `FormLayoutBuilderCard.tsx`, `record-form.tsx`: Added optional `fieldSpans?: Record<string, 1 | 2>` to `FormLayoutSchema`/`CatalogFormLayoutSchema`, lifted into `FormLayoutBuilderCard` dirty/save flow, mapped field IDs to API names in catalog response, and applied `md:col-span-2`/`md:col-span-1` on the Record Form Sheet; updated `V212` in `m37.visual-studio.gate.test.tsx`.
  11. `GlobalSearchDialog.tsx`: Built `flatNavItems` hit entries by iterating `groups` so `Enter` matches the highlighted row.
  12. `KanbanBoardView.tsx`: Passed `companyId`, `appApiName`, and `modelApiName` to `CELL_RENDERERS`.
  13. `routes/record-list.tsx`: Used `handleRowActivateRef.current` inside keyboard `Enter` handler to prevent stale closures.
  14. `routes/company-home.tsx`: Added inline error + retry button for `activitiesQuery.isError` with `workspace.activitiesError` in both `en.json` and `ar.json`.
  15. RTL/i18n/a11y/stale-state sweep: `rtl:rotate-180` on collapsed `<ChevronRight>` in `GroupedListView.tsx` and `record-form.tsx`; `i18n.language` month formatting + `Escape` in `date-picker-popover.tsx`; click-outside + `Escape` in `ListOmnibar.tsx`; filename reset on external `value` change in `media-field-widgets.tsx`; `selection`/`draft` reset & `draft.toState` validation on `options` change in `WorkflowPipelineEditor.tsx`; `dynamicOverrides[f.apiName]?.hidden` check when hiding empty sections in `record-form.tsx`.
- Added `apps/web/src/test/m42.frontend-stabilization.gate.test.tsx` (`V225`–`V228`) and updated `scripts/verify-gate.mjs` (`V` end `228`, `1133` total).

## M43 — Zero-Friction `one_to_many` Wizard, Visual Domain Builder & Inline Readonly Sequences (`2026-12-24`)

### Built

- **Shared (`packages/shared/src/`):**
  - Added `TextFieldConfigSchema` (with optional `sequenceReadonly?: boolean`) and `isSequenceFieldReadonly(field)` helper in `sequences.ts`.
  - Added `OneToManyWizardFieldSchema`, `OneToManyWizardAutoInverseSchema`, `OneToManyWizardExistingModelInputSchema`, `OneToManyWizardNewChildModelInputSchema`, `OneToManyWizardInputSchema`, and `OneToManyWizardResultSchema` in `data.ts`.
- **Server (`apps/server/src/`):**
  - Updated `textConfigSchema` in `metadata/field-types.ts` to use `TextFieldConfigSchema.default({})` so `sequenceReadonly` is accepted and preserved.
  - Added `metadata/o2m-wizard.ts` (`executeOneToManyWizard`) implementing atomic Mode A (`existing_model` with reuse or auto-created inverse `many_to_one`) and Mode B (`new_child_model` inline creation with initial fields + inverse FK + parent `one_to_many`), enforcing advisory locking, package locks, company-scope compatibility, and duplicate checks.
  - Exposed `POST /meta/models/:modelId/one-to-many-wizard` in `routes/meta.ts`.
- **Web (`apps/web/src/`):**
  - Added `runOneToManyWizard(modelId, input)` in `lib/api/meta.ts`.
  - Added `VisualDomainBuilder.tsx` with AND/OR match toggle, target-model field dropdown, type-aware operators/inputs, add/remove rows, and JSON view round-trip; wired into `field-config-editors.tsx` for `many_to_one`, `one_to_many`, and `many_to_many`.
  - Added `QuickSequenceDialog.tsx` with live formatted preview (`SO-YYYY-0001`), wired into `FieldDefaultsEditor` / `FieldEditorDialog` (auto-selects new sequence and defaults `sequenceReadonly: true` with explicit "Allow manual override" checkbox).
  - Added `OneToManyWizardDialog.tsx` (2-tab dialog: **Use existing model** | **Create new child model** with live preview, columns, sum columns, and `VisualDomainBuilder`), wired into `builder-model-detail.tsx` (`+ Add One-to-Many` button) and helper CTA inside `FieldEditorDialog`.
  - Enforced `isSequenceFieldReadonly(field)` in `routes/record-form.tsx`, `InlineEditableTable.tsx`, and (by reuse of `isInlineCellEditable`) `RecordPreviewDrawer.tsx`.
  - Added 100% EN/AR i18n keys for `builder.scope`, `builder.domainBuilder`, `builder.quickSequence`, and `builder.o2mWizard`.
- **Gate Tests & Registry (`1143` Total):**
  - Added `apps/server/test/m43.builder-relations-seq.gate.test.ts` (`D239`–`D241`).
  - Added `apps/web/src/test/m43.builder-relations-seq.gate.test.tsx` (`V229`–`V232`).
  - Added `apps/web/e2e/m43.builder-relations-seq.spec.ts` (`M179`–`M181`).
  - Updated `scripts/verify-gate.mjs` (`D` end `241`, `V` end `232`, `M` end `181` → `1143` total scenarios).

## M44 — Split-Screen Builder Studio UI/UX + Field Presets & Quick-Duplicate (`2026-12-24`)

### Built

- **Field Presets & Quick-Duplicate (zero DB migrations, zero server changes):**
  - Added `apps/web/src/features/builder/field-presets.ts` with 4 built-in preset blocks (`address_block`, `money_tax_total`, `status_owner_due`, `notes_attachment`), conflict-safe `resolveUniqueApiName` / `instantiateFieldPreset` (`_2`, `_3`, ...), and `duplicateDraftField` (`<apiName>_copy`, `<Label> (Copy)`, deep cloning options/styles, resetting `unique: false`).
  - Added `apps/web/src/features/builder/FieldPresetsDialog.tsx` displaying all 4 preset cards with resolved field badges, preview-before-insert panel with `renamed` badges on deduped names, and one-click Insert buttons.
  - Wired **"+ Insert preset"** and per-row **Duplicate** buttons into both `apps/web/src/routes/builder-new-model.tsx` and `apps/web/src/routes/builder-model-detail.tsx`.
- **Resizable 2-Pane Split-Screen Builder Studio:**
  - Added `apps/web/src/features/builder/BuilderSplitStudio.tsx` with draggable vertical divider (clamped `40%`–`75%`, persisted in `localStorage` under `erp:builderSplitRatio`), keyboard resize support (`ArrowLeft`/`ArrowRight`/`Home`/`End`), RTL-aware pointer deltas, and **Show Preview / Hide Preview** toggle button.
  - Added `apps/web/src/features/builder/ModelLivePreviewPane.tsx` with segmented **Form Sheet | List Table | Sandbox** switcher: live Lunar Form Sheet with `formLayout` (header, sections, tabs, `fieldSpans`), widgets, `displayTemplate`, and readonly sequence badges (`isSequenceFieldReadonly`); List Table preview with 3 sample rows and numeric/status cell renderers; local-only interactive Sandbox updating `displayTemplate` with zero server writes.
  - Wired into `apps/web/src/routes/builder-model-detail.tsx` preserving all existing test IDs, editors, and modals.
- **i18n & Gate Tests (`1151` Total):**
  - Added 100% EN/AR parity keys under `builder.presets` and `builder.splitStudio` in `apps/web/src/lib/i18n/en.json` and `ar.json`.
  - Added `apps/web/src/test/m44.builder-studio.gate.test.tsx` (`V233`–`V236`).
  - Added `apps/web/e2e/m44.builder-studio.spec.ts` (`M182`–`M185`).
  - Updated `scripts/verify-gate.mjs` (`V` end `236`, `M` end `185` → `1151` total scenarios).

## M45 — No-Code Formula / Computed Fields & Conditional UI Rules (`2026-12-24`)

### Built

- **Shared Engine (`packages/shared/src/field-logic.ts`, `index.ts`):**
  - Added `FieldFormulaSchema` (max `2000` chars), `FieldUiConditionsSchema` (`visibleWhen`, `readonlyWhen`, `requiredWhen` reusing canonical `FilterNodeSchema`), `FORMULA_FIELD_TYPES`, `supportsFormulaFieldType`, `getFieldFormula`, `isFormulaField`, and `getFieldUiConditions`.
  - Added `validateModelFormulas(fields)` (reusing `parseExpression` & `extractExpressionFieldRefs` for syntax, unknown field reference, unsupported type, and topological cycle detection).
  - Added `evaluateModelFormulas(fields, record)` (topological order, exact `Decimal` precision via `evaluateExpression`, coercion/rounding for `number`, `decimal` with `scale`, `text`, `boolean`, graceful `null` handling on partial drafts).
  - Added `evaluateFilterNodeOnRecord(node, record)` and `evaluateFieldUiConditions(field, record)` (formula fields default to readonly).
- **Server Validation & Authoritative Enforcement (`apps/server/src/`):**
  - Extended `metadata/errors.ts` with `VALIDATION_FAILED: 400`.
  - Extended `metadata/field-types.ts` to allow optional `formula` (on `text`, `number`, `decimal`, `boolean`) and `uiConditions` (on all field types), and exported `assertValidModelFormulas`.
  - Wired `assertValidModelFormulas` into `metadata/service.ts` (`createModel`) and `metadata/rebuild/spec.ts` (`validateDesiredModelSpec` — covers both plan and apply).
  - Wired server-authoritative formula recomputation and `uiConditions.requiredWhen` enforcement (`400 VALIDATION_FAILED` with `{ field, code: "REQUIRED" }`) into `data/service.ts` (`createRecord` and `updateRecord` with locked row merge).
- **Builder & Runtime Web UI (`apps/web/src/`):**
  - Added `apps/web/src/features/builder/FieldLogicEditor.tsx` with formula textarea, clickable sibling-field pills, quick example chips, live syntax/unknown-ref/cycle feedback, and `Visible when` / `Read-only when` / `Required when` tabs reusing `VisualDomainBuilder`.
  - Wired `FieldLogicEditor` into `FieldEditorDialog.tsx`, `draft.ts`, `edit-operations.ts`, `builder-model-detail.tsx`, and `builder-new-model.tsx`.
  - Wired live formula evaluation, readonly `fx` badge, and conditional `visibleWhen`/`readonlyWhen`/`requiredWhen` into `ModelLivePreviewPane.tsx` (Sandbox & Form modes), `routes/record-form.tsx` (including hiding sections whose visible fields are all hidden), and `InlineEditableTable.tsx` (readonly guard for formula fields).
  - Added 100% EN/AR i18n parity keys under `builder.fieldLogic` in `en.json` and `ar.json`.
- **Gate Tests & Registry (`1159` Total):**
  - Added `apps/server/test/m45.formulas-ui-conditions.gate.test.ts` (`D242`–`D245`).
  - Added `apps/web/src/test/m45.formulas-ui-conditions.gate.test.tsx` (`V237`–`V240`).
  - Updated `scripts/verify-gate.mjs` (`D` end `245`, `V` end `240` → `1159` total scenarios).

## M46 — Live Interactive App ER Relationship Diagram & Builder Studio Polish (`2026-12-24`)

### Built

- **Pure Graph & Layout Engine (`apps/web/src/features/builder/er-diagram.ts`):**
  - Zero React dependencies. Types: `ErNode`, `ErEdge`, `ErCardinality` (`"N:1" | "1:N" | "N:M"`), `ErPosition`, `ErLayoutMap`, `ErGraph`.
  - `buildErGraph(appModels, overviewApps)`: builds primary model nodes (reusing `isFormulaField` and `isSequenceFieldReadonly` from `@erp/shared`), resolves cross-app targets into dashed ghost nodes, deduplicates paired `one_to_many` + inverse `many_to_one` fields into a single `1:N` edge, flags self-relations, and captures `onDelete` / `hasDomainFilter` metadata.
  - `computeAutoLayout(graph)`: deterministic connectivity-ordered grid for primary nodes with cross-app ghost nodes aligned in an outer column.
  - `loadErLayout`, `saveErLayout`, `clearErLayout`: resilient `localStorage` helpers under `erp:erLayout:${appId}` with corrupt JSON recovery.
  - `computeEdgePath`: smooth cubic Bézier SVG path + midpoint pill coordinates (including self-loop arcs).
- **Interactive ER Diagram Component (`apps/web/src/features/builder/AppErDiagram.tsx`):**
  - Uses TanStack Query `useQueries` calling existing `fetchModelDetail(m.id)` (zero new server endpoints, zero DB migrations, zero new dependencies).
  - Toolbar with search/highlight filter, zoom (`50%`–`175%`), **Fit to View**, **Auto-arrange** (resets `localStorage` layout), optional parent-model selector, and **"+ Add Relation"** launching `OneToManyWizardDialog` with live refresh on completion.
  - Interactive `dir="ltr"` pan/zoom SVG + HTML card canvas with pointer-draggable model card headers (persisted to `erp:erLayout:${app.id}`), compact `fx` / `SEQ` / relation badges, `+N more` overflow indicator, **"Open Studio"** links, clickable cross-app ghost nodes, and clickable edges revealing an accessible **Edge Details bar**.
- **App Detail Page & i18n (`apps/web/src/routes/builder-models.tsx`, `en.json`, `ar.json`):**
  - Added segmented **"Models | ER Diagram"** toggle (`data-testid="app-view-grid-btn"` / `data-testid="app-view-diagram-btn"`, default `"grid"`) when `currentApp.models.length > 0`.
  - Added 100% EN/AR i18n parity keys under `builder.erDiagram`.
- **Gate Tests & Registry (`1167` Total):**
  - Added `apps/web/src/test/m46.er-diagram.gate.test.tsx` (`V241`–`V244`).
  - Added `apps/web/e2e/m46.er-diagram.spec.ts` (`M186`–`M189`).
  - Updated `scripts/verify-gate.mjs` (`V` end `244`, `M` end `189` → `1167` total scenarios).

## M47 — Scripting v4 ("LunarScript") Runtime & Deep Platform Integration (`2026-12-24`)

### Built

- **Host Bridge Handlers (`apps/server/src/scripting/sdk-handlers.ts`, `dispatcher.ts`, `actions/executor.ts`):**
  - Added `"rel.resolve"` (1-hop `many_to_one` lookup with field validation, target read ACL even when FK is null, and company isolation).
  - Added `"rel.lines"` (1-hop `one_to_many` child lookup via `QueryService` + inverse field filter, target read ACL, company isolation, and limit cap `200`).
  - Added `"pdf.render"` (blocks `readOnly`/`dryRun`/`before_*`/`field_change`/`on_load` with `403 SCRIPT_READ_ONLY`, max `1` call per run, renders via `PrintTemplateService`, stores attachment via `AttachmentService`).
  - Added `"excel.export"` (blocks `readOnly`/`dryRun`/`before_*`/`field_change`/`on_load` with `403 SCRIPT_READ_ONLY`, max `1` call per run, `limit <= 2000`, generates `.xlsx` via `buildXlsxBuffer`, stores attachment via `AttachmentService`).
  - Strengthened `orm.logNote`, `orm.scheduleActivity`, `orm.transition`, `notify.send`, and `notify.email` with `assertWriteSideEffectAllowed` (`403 SCRIPT_READ_ONLY` in `dryRun`/`readOnly`/`on_load`/`field_change`/`before_*`).
  - Added optional `printService`, `attachmentService`, `pdfRenderer`, `defaultAppApiName`, `defaultModelApiName`, and `defaultRecordId` context options with lazy fallback instantiation.
- **QuickJS Sandbox Runtime (`apps/server/src/scripting/worker.ts`):**
  - Wrapped `ui` into a frozen chainable `UiApi` adding `hide`, `show`, `readonly`, `editable`, `require`, `optional`, `label`, `value`, `notify`, `redirect`, and `setField` (all returning `ui` while preserving v2/v3 compatibility).
  - Added `notify.user(userId, title, body, linkPath?)` alias over `notify.send`.
  - Added `rel(field)`, `lines(field, opts?)`, `relOf(modelRef, record, field)`, `chatter.{note,log,activity,schedule}`, `workflow.{go,transition}`, `pdf.render`, `excel.export`, and pure-`Decimal` `calc.{sum,avg,min,max,pct,round,money}`.
  - Attached `_app`/`_model` handles on `OrmQueryBuilder` so `env.<app>.<model>` works directly as `modelRef`.
- **Ambient Typegen v4 & Shared Dry-Run Contract (`apps/server/src/scripting/typegen.ts`, `packages/shared/src/scripting.ts`, `apps/server/src/scripting/service.ts`):**
  - Added optional `value` on `DynamicFieldOverrideSchema` and optional `uiEffects` / `fieldOverrides` on `DryRunScriptResultSchema` (forwarded by `dryRunScript`).
  - Emitted full LunarScript v4 `.d.ts` declarations (`UiApi`, `rel`, `lines`, `relOf`, `chatter`, `workflow`, `notify.user`, `pdf`, `excel`, `calc`) including model-aware `rel(...)` / `lines(...)` overloads for `targetContext.modelId`.
- **Web Test Panel & i18n (`apps/web/src/features/builder/scripts/ScriptTestPanel.tsx`, `en.json`, `ar.json`):**
  - Displayed `fieldOverrides` and `uiEffects` returned from a dry-run with EN/AR i18n parity (`uiEffectsHeading`, `fieldOverridesHeading`).
- **Gate Tests & Registry (`1175` Total):**
  - Added `apps/server/test/m47.lunarscript-v4.gate.test.ts` (`T84`–`T89`).
  - Added `apps/web/src/test/m47.lunarscript-v4.gate.test.tsx` (`V245`–`V246`).
  - Updated `scripts/verify-gate.mjs` (`T` end `89`, `V` end `246` → `1175` total scenarios).

## M48 — Live Schema-Aware Monaco IntelliSense, Recipe Snippet Palette & Interactive Dry-Run Debugger (`2026-12-24`)

### Built

- **Pure Recipes, Schema Sample Generator & Diff Helpers (`apps/web/src/features/builder/scripts/lunarscript-recipes.ts`):**
  - Zero React dependencies.
  - Added `LUNARSCRIPT_RECIPES` (10 curated LunarScript v4 recipes across `relations`, `ui`, `math`, `workflow`, `documents`).
  - Added `renderRecipeSource(recipe, modelDetailOrContext?)` substituting live `many_to_one`, `one_to_many`, `decimal`/`number`, `text`, and `select` field names with clean fallbacks.
  - Added `buildSampleRecordFromModel(modelDetail)` skipping formula fields (reusing `isFormulaField` from `@erp/shared`) and `one_to_many`/`many_to_many`/`image`/`file`.
  - Added `computeRecordDiff(inputRecord, outputResult)` returning `{ field, kind: "added" | "changed" | "removed", before, after }[]`.
- **Schema-Aware Monaco IntelliSense & Cursor Insertion (`monaco-setup.ts`, `MonacoCodeEditor.tsx`):**
  - Added `registerLunarScriptCompletions(modelDetail?)` registering snippet completions for `rel(...)`, `lines(...)`, `ui.*`, `calc.*`, `chatter.*`, `workflow.*`, `pdf.render(...)`, and `excel.export(...)` enriched with live model field names.
  - Added `onEditorReady` handle with `insertTextAtCursor(text)` on `MonacoCodeEditor.tsx` (with fallback append in `builder-script-editor.tsx`).
- **Collapsible Recipe Snippet Palette (`ScriptRecipePalette.tsx`):**
  - Search input, category filter chips (`All`, `Relations`, `UI`, `Math`, `Workflow`, `Documents`), trigger badges, rendered code preview, **Insert at Cursor**, and **Copy** buttons.
- **Upgraded Interactive Dry-Run Debugger (`ScriptTestPanel.tsx`):**
  - Added **Auto-fill from Schema** (`script-test-autofill-btn`), optional read-only **Load Real Record** picker (`script-test-load-record-select` via `fetchRecordList`), **Before → After Field Diff Table** (`script-test-diff-table`), **Log Level Filter** (`all`/`info`/`warn`/`error`), and **Session Run History** (last 10 runs with 1-click restore), while preserving M47 `fieldOverrides` and `uiEffects`.
- **Script Editor Integration & i18n (`builder-script-editor.tsx`, `en.json`, `ar.json`):**
  - Wired `fetchModelDetail(savedScript.modelId)`, active company ID from `useAuth()`, collapsible **Recipes** toggle, cursor insertion, and 100% EN/AR parity for `builder.scripts.recipes.*` and `builder.scripts.debugger.*`.
- **Gate Tests & Registry (`1183` Total):**
  - Added `apps/web/src/test/m48.script-studio.gate.test.tsx` (`V247`–`V250`).
  - Added `apps/web/e2e/m48.script-studio.spec.ts` (`M190`–`M193`).
  - Updated `scripts/verify-gate.mjs` (`V` end `250`, `M` end `193` → `1183` total scenarios).

## M49 — Silver & Moon `v2.3.0` Release (Starter Apps `2.3.0`, Docs `2.3.0` Snapshot & AI Skill Sync) (`2026-12-24`)

### Built

- **Version Bump & Historical Gate Alignment:**
  - Bumped `PLATFORM_VERSION` from `"2.2.0"` to `"2.3.0"` in `packages/shared/src/compat.ts` and rebuilt `packages/shared`.
  - Bumped `"version": "2.3.0"` in all 5 `package.json` files (`package.json`, `packages/shared/package.json`, `apps/server/package.json`, `apps/web/package.json`, `apps/docs/package.json`).
  - Updated pinned `2.2.0` assertions cleanly across `packages/shared/test/smoke.test.ts`, `apps/server/test/smoke.test.ts`, `apps/server/test/m10.launch-hardening.gate.test.ts` (`O08`), `apps/server/test/m27.v2-release.gate.test.ts` (`D177`–`D179`), `apps/server/test/m39.v22-release.gate.test.ts` (`D227`–`D230`), `apps/server/test/m41.audit-stabilization.gate.test.ts`, `apps/web/src/test/m39.v22-release.gate.test.tsx` (`V219`–`V220`), and `apps/web/e2e/m39.v22-release.spec.ts` (`M173`–`M174`).
- **Official `starter-apps/*-2.3.0.smapp` & Validator (`validate-smapp.mjs`):**
  - Replaced `starter-apps/*-2.2.0.smapp` with `contacts-2.3.0.smapp`, `sales-2.3.0.smapp`, `inventory-2.3.0.smapp`, and `accounting-2.3.0.smapp` (`version`/`minPlatformVersion`: `"2.3.0"`, `iconConfig.pinned`, `sequenceReadonly`, `config.formula`, `config.uiConditions`, LunarScript v4 scripts).
  - Extended `skills/silver-and-moon/scripts/validate-smapp.mjs` to validate `manifest.iconConfig.pinned`, `config.uiConditions`, and `config.formula` (using `validateModelFormulas` & `FieldUiConditionsSchema`).
- **Docusaurus `2.3.0` Docs & Snapshot (`apps/docs/`):**
  - Added `platform/builder-studio-v23.md`, `platform/formulas-and-ui-conditions.md`, and `scripting/lunarscript-v4.md` and registered them in `apps/docs/sidebars.ts`.
  - Updated `apps/docs/docs/changelog.md` with `v2.3.0` release notes (`M40`–`M49`).
  - Snapshotted `apps/docs/versioned_docs/version-2.3.0/` and `apps/docs/versioned_sidebars/version-2.3.0-sidebars.json`.
  - Updated `apps/docs/versions.json` to `["2.3.0", "2.2.0", "2.0.0", "1.5.0"]` and `apps/docs/docusaurus.config.ts` (`lastVersion: "2.3.0"`).
- **AI Skill Sync:**
  - Updated `skills/silver-and-moon/SKILL.md` for `v2.3.0` (keeping `v2.2.0` features documented) and synced byte-for-byte to `~/.gemini/config/skills/silver-and-moon/`.
- **Gate Tests & Registry (`1189` Total):**
  - Added `apps/server/test/m49.v23-release.gate.test.ts` (`D246`–`D248`).
  - Added `apps/web/src/test/m49.v23-release.gate.test.tsx` (`V251`–`V252`).
  - Added `apps/web/e2e/m49.v23-release.spec.ts` (`M194`).
  - Updated `scripts/verify-gate.mjs` (`D` end `248`, `V` end `252`, `M` end `194` → `1189` total scenarios).

## M50 — Odoo-Grade Smart Stat Buttons (Fix, Rich Metrics, Visual Builder, Custom Domains & Drill-Down Context)

- **Shared Contract (`packages/shared/src/filter-ast.ts`, `metadata.ts`, `data.ts`, `catalog.ts`):**
  - Extracted canonical `FilterOperator` / `FilterLeaf` / `FilterNode` schemas to `filter-ast.ts` (re-exported by `data.ts`) to avoid circular imports.
  - Extended `StatButtonOverrideSchema`, `StatButtonSchema`, and `RecordStatItemSchema` with optional backward-compatible fields: `domain`, `visibleWhen`, `hideWhenZero`, `isCustom`, `metric` (`count`/`sum`/`avg`), `metricField`, `metricFormat` (`number`/`currency`/`percent`), `accent`, `openSingleDirectly`, `metricValue`, and `singleRecordId`.
- **Server Resolution & `/stats` Engine (`apps/server/src/data/stat-buttons.ts`, `apps/server/src/routes/data.ts`):**
  - `resolveStatButtonsBatch` and `resolveStatButtonsForModel` merge rich override fields onto auto-discovered incoming `many_to_one` buttons and append validated `isCustom: true` buttons (enforcing active/installed target models and read ACLs).
  - `GET /data/:app/:model/:id/stats` evaluates `visibleWhen` against the loaded parent record via `evaluateFilterNodeOnRecord`, AND-combines `btn.domain` with `{ field: btn.filterField, op: "eq", value: id }`, captures `singleRecordId` when `count === 1`, skips buttons when `hideWhenZero && count === 0`, and computes `sum`/`avg` `metricValue` via `AggregateService`.
- **Web Runtime (`SmartStatButtonsBar.tsx`, `record-form.tsx`, `record-list.tsx`, `list-state.ts`, `bulk-views-helpers.ts`):**
  - Upgraded `SmartStatButtonsBar` to an Odoo-style top button box aligned to the end of the Form Sheet header (`variant="header"`), formatting `currency`/`percent`/`number` metrics with accent tints, jumping straight to `/:singleRecordId` when `openSingleDirectly && count === 1 && singleRecordId`, and emitting strict `?f=`, optional `?domain=`, and `&prefill=<filterField>:<recordId>`.
  - Parsed `?domain=` and `?prefill=` in `list-state.ts`, merged `domain` into `buildCombinedFilterAst` and `extraFilterAst`, treated `domain`/`prefill` as explicit URL params in `hasExplicitListUrlParams`, rendered a dismissible `drilldown-filter-banner`, forwarded `?prefill=` onto `+ New` links, and pre-filled `many_to_one` fields in `record-form.tsx` create mode.
- **Visual Builder (`apps/web/src/features/builder/ModelStatButtonsCard.tsx` + `builder-model-detail.tsx`):**
  - Added full Smart Button manager card with Up/Down reorder, Hide/Show toggle, Delete, Edit, and **"+ Add Smart Button"** dialog featuring `VisualDomainBuilder` for both Custom Domain (child fields) and Visible When (parent fields), icon/accent pickers, metrics, `openSingleDirectly`, and `hideWhenZero`.
  - Added full EN/AR i18n keys (`builder.statButtons.*`, `records.drillDown.*`) with 100% parity and logical Tailwind utilities only.
- **Deferred Log, Gate Tests & Registry (`1199` total):**
  - Appended `v2.5` deferred items to `docs/deferred.md`.
  - Added `apps/server/test/m50.smart-buttons.gate.test.ts` (`D249`–`D252`), `apps/web/src/test/m50.smart-buttons.gate.test.tsx` (`V253`–`V256`), and `apps/web/e2e/m50.smart-buttons.spec.ts` (`M195`–`M196`).
  - Updated `scripts/verify-gate.mjs` (`D` `252`, `V` `256`, `M` `196` → `1199` total).

## M51 — Statusbar-Only Workflow State Fields & Multi-State / Multi-Track Workflows

- **Migration `036_multi_workflows.ts` & DB Schema (`apps/server/src/db/`):**
  - Dropped `_sys_workflows_model_id_key` (`UNIQUE(model_id)`), added `uq_sys_workflows_model_field` (`UNIQUE(model_id, field_id)`).
  - Added `label` (`text`), `is_primary` (`boolean`, not null, default `false`, backfilling existing rows to `true`), `show_in_form` (`boolean`, not null, default `false`), and `position` (`integer`, not null, default `0`) with clean `down()` rollback.
  - Registered in `migrate.ts` and updated `SysWorkflowsTable` in `client.ts`.
- **Shared Contract (`packages/shared/src/workflows.ts`, `catalog.ts`, `packages.ts`):**
  - Extended `WorkflowDtoSchema`, `UpsertWorkflowInputSchema`, `CatalogWorkflowSchema`, and `SmappWorkflowSchema` with optional `label`, `isPrimary`, `showInForm` (default `false`), and `position` (default `0`).
  - Added optional `id` on `CatalogWorkflowSchema`, optional `workflows?: CatalogWorkflow[]` on `CatalogModelSchema` (keeping `workflow` as the primary track), and optional `workflowId`/`fieldApiName` on `WorkflowTransitionExecuteInputSchema`.
- **Server Multi-Workflow Service, Runtime, Executor, Routes & Packages:**
  - `WorkflowService`: added `listWorkflowsByModelId`, `createWorkflow` (demoting prior primary in same transaction when `isPrimary: true`), `updateWorkflowById`, `deleteWorkflowById`, keeping `getWorkflowByModelId`/`upsertWorkflow`/`deleteWorkflow` backward compatible on the primary track.
  - `ModelRuntime` & `catalog.ts`: loaded all active workflow tracks into `runtime.workflows` / `model.workflows` with `workflow` pointing to the primary (or first) track.
  - `RecordService`: initialized `initialState` for every active track on `createRecord`; enforced `WORKFLOW_STATE_PROTECTED` for every active track's state field and `RECORD_STATE_LOCKED` if any active track is in a locked state across `updateRecord`, `archiveRecord`, and `deleteRecord`.
  - `WorkflowExecutor`: resolved target track by `workflowId`, `fieldApiName`, or matching transition name across active tracks.
  - `routes/workflows.ts`: added `GET /meta/models/:modelId/workflows`, `POST /meta/models/:modelId/workflows`, `PUT /meta/workflows/:workflowId`, and `DELETE /meta/workflows/:workflowId`.
  - `packages/exporter.ts` & `applier.ts`: round-tripped multi-track workflows keyed by `(model_id, field_id)` while preserving legacy single-workflow `.smapp` compatibility.
- **Web Runtime & Multi-Track Builder UI (`apps/web/src/`):**
  - Added `getModelWorkflows`, `getPrimaryWorkflow`, `getSecondaryWorkflows`, `isHiddenWorkflowField`, `isRecordLockedByAnyWorkflow`, and `isFieldControlledByAnyWorkflow` in `workflow-helpers.ts`.
  - Updated `record-form.tsx` to hide workflow state fields with `showInForm !== true` (auto-hiding empty sections), initialize all tracks' `initialState` in create/duplicate mode, lock the form if any track is locked, and render `SecondaryWorkflowTracksBar` right below `WorkflowStatusBar`.
  - Added `SecondaryWorkflowTracksBar.tsx` and updated `WorkflowStatusBar.tsx` + `lib/api/workflows.ts` to pass `workflowId` and `fieldApiName` on transition execution.
  - Enhanced `ModelWorkflowCard.tsx` with track switcher bar (`Primary` badge + tab per track + **"+ Add State Track"**), **Track Label** input, **Primary Track** toggle, and **"Show state field in form body"** toggle (default OFF), with zero `eslint-disable`.
  - Added 100% EN/AR i18n parity keys under `builder.workflows.*`.
- **Gate Tests & Registry (`1209` Total):**
  - Added `apps/server/test/m51.multi-workflows.gate.test.ts` (`D253`–`D256`), `apps/web/src/test/m51.multi-workflows.gate.test.tsx` (`V257`–`V260`), and `apps/web/e2e/m51.multi-workflows.spec.ts` (`M197`–`M198`).
  - Updated `scripts/verify-gate.mjs` (`D` end `256`, `V` end `260`, `M` end `198` → `1209` total).

## M52 — O2M Full Line Field Builder, Cross-Line Rollup Formulas, `@depends` Reactive Computes & Draft O2M Lines

- **Built:**
  - **Shared (`packages/shared/src/`):**
    - `expression.ts`: Added `EvaluateOptions.linesByField`, `ROLLUP_FUNCTIONS`, `isRollupFunction`, and Decimal-safe `sumLines`, `countLines`, `avgLines`, `minLines`, `maxLines` built-ins; updated `extractExpressionFieldRefs` to track `o2mField` without flagging `childField` as an unknown parent field.
    - `field-logic.ts`: Exported `extractFormulaLineRefs`, updated `validateModelFormulas` to enforce `one_to_many` target type for rollup functions, and extended `evaluateModelFormulas(fields, record, options?)` to forward `linesByField`.
    - `scripting.ts`: Added `WATCH_FIELD_PATH_REGEX` & `WatchFieldPathSchema` allowing 1-hop child dot-paths (`<o2mField>.<childField>` / `<o2mField>.*`) in `watchFields`.
  - **Server (`apps/server/src/`):**
    - `data/rollups.ts`: Added `extractDraftLinesFromBody`, `getReferencedRollupO2mFields`, `loadLinesByO2mField`, `recomputeParentRollupsInTrx`, `findAffectedParents`, `watchFieldsMatchChildChange`, and `MAX_DEPENDS_CASCADE_DEPTH = 2`.
    - `scripting/dispatcher.ts`: Wired atomic `_draftLines` insertion on `createRecordWithHooks` (with parent rollup recomputation and `@depends` dispatch inside the same transaction), plus automatic parent rollup recalculation & `@depends` cascade on child create/update/reassign/delete (guarded by cascade depth `2`).
    - `metadata/o2m-wizard.ts`: Added `assertValidModelFormulas` inside `createChildModelInTrx` to validate inline child formula fields atomically.
  - **Web (`apps/web/src/`):**
    - `OneToManyWizardDialog.tsx`: Upgraded inline child fields to support `select` (comma-separated options), `many_to_one` (target model picker), and inline `formula`, plus 1-click **"Insert Order Line Preset"**.
    - `FieldLogicEditor.tsx`: Added clickable Rollup Chips (`sumLines`, `countLines`, `avgLines`) for every `one_to_many` field on the model.
    - `OneToManyTableWidget.tsx`: Added live child formula evaluation on row add/cell edit and rendered formula columns read-only.
    - `record-form.tsx`: Extracted active draft O2M rows into `linesByField` for live parent `evaluateModelFormulas` rollups before Save, and attached `_draftLines` atomically on create submit.
    - `builder-script-editor.tsx` & `script-editor-helpers.ts`: Updated `watchFields` validation to `WatchFieldPathSchema`, labeled UI as **`@depends` Watch Fields** with helper hint and clickable scalar / `<o2mField>.*` chips (enabled for `field_change` and `after_update`).
    - `en.json` & `ar.json`: Added 8 new i18n keys with 100% EN/AR parity.
  - **Gate Tests & Registry:** Added `apps/server/test/m52.o2m-rollups-depends.gate.test.ts` (`D257`–`D260`), `apps/web/src/test/m52.o2m-rollups-depends.gate.test.tsx` (`V261`–`V264`), `apps/web/e2e/m52.o2m-rollups-depends.spec.ts` (`M199`–`M200`), and updated `scripts/verify-gate.mjs` (`1219/1219`).
- **Migrations:** Zero DB migrations.
- **New Dependencies:** Zero new npm dependencies.
- **Deferred:** None. Server Testcontainers live DB execution deferred to GitHub Actions CI (Docker socket unavailable locally).

## M53 — App-Scoped Dashboard Builder & "Set Dashboard as App Main Screen" Toggle

- **Built:**
  - **Migration & DB Schema (`apps/server/src/db/`):**
    - Added `037_app_home_dashboard.ts` adding nullable `default_dashboard_id` (`text`, FK → `_sys_dashboards(id) ON DELETE SET NULL`) + partial index on `_sys_apps`, with clean `down()` rollback.
    - Registered in `migrate.ts` and typed on `SysAppsTable` in `client.ts`.
  - **Shared Contract (`packages/shared/src/`):**
    - Added optional `defaultDashboardId?: string | null` on `UpdateAppInputSchema`, `AppDto`, `OverviewAppDto`, `AppDtoSchema`, `OverviewAppDtoSchema`, and `CatalogAppSchema`.
    - Added optional `defaultDashboardName?: string | null` on `SmappManifestSchema`.
    - Added optional `query: { filter?: FilterNode }` on `DashboardWidgetSchema` for typed KPI drill-down filters.
  - **Server API, Catalog & `.smapp` Round-Trip (`apps/server/src/`):**
    - Updated `metadata/repository.ts` & `metadata/service.ts` so `PATCH /meta/apps/:appId` validates and sets/clears `defaultDashboardId` (verifying existence, `app_id = appId`, and `enabled = true`), throwing `MetadataError("INVALID_INPUT", ...)` (`400`) otherwise.
    - Updated `dashboards/service.ts` & `routes/dashboards.ts` to support optional `?appId=` filtering on `GET /meta/dashboards` and `GET /data/dashboards`.
    - Updated `data/catalog.ts` to expose `defaultDashboardId` on `CatalogApp` only when the referenced dashboard is enabled and allowed for the caller's roles (or admin); otherwise `null`.
    - Updated `packages/exporter.ts` & `packages/applier.ts` to round-trip `defaultDashboardName` ↔ `default_dashboard_id`.
  - **Web App Dashboard Route, Dock Routing, KPI Drill-Down & Builder Card (`apps/web/src/`):**
    - Added `getAppLandingPath(companyCode, app)` in `features/shell/circular-launcher-helpers.ts` and wired it into `LunarDesktopLauncher`, `LunarBottomDock`, `AppLaunchpadOverlay`, and `CircularAppLauncher`.
    - Created `routes/app-dashboard.tsx` (`AppDashboardPage`) and wired `/c/:companyCode/apps/:app/dashboard` in `app/router.tsx` (with switcher when multiple enabled app dashboards exist).
    - Pinned a **"Dashboard"** tab first in `AppTopBarMenus.tsx` when `app.defaultDashboardId` is set.
    - Upgraded `DashboardWidgetCard.tsx` with `buildKpiDrillDownUrl` and clickable KPI drill-down `<Link>` to `/c/:company/apps/:app/:model` (appending `?domain=...` when `widget.query.filter` is set).
    - Created `features/builder/AppDashboardsCard.tsx` and mounted it inside `routes/builder-models.tsx` (`/builder/apps/:app`) with **"+ New Dashboard"**, **"Edit"**, and a 1-click **"Main Screen" toggle**.
    - Updated `lib/api/analytics.ts` and `lib/query-keys.ts` to accept optional `appId`.
    - Added 100% EN/AR i18n parity keys under `dashboards.appCard.*` and `dashboards.appDashboard.*`.
  - **Gate Tests & Registry (`1229` Total):**
    - Added `apps/server/test/m53.app-dashboards.gate.test.ts` (`D261`–`D264`), `apps/web/src/test/m53.app-dashboards.gate.test.tsx` (`V265`–`V268`), and `apps/web/e2e/m53.app-dashboards.spec.ts` (`M201`–`M202`).
    - Updated `scripts/verify-gate.mjs` (`D` end `264`, `V` end `268`, `M` end `202` → `1229` total).
- **Migrations:** 1 additive migration (`037_app_home_dashboard.ts`).
- **New Dependencies:** Zero new npm dependencies.
- **Deferred:** Server Testcontainers live DB execution deferred to GitHub Actions CI (Docker socket unavailable locally).

## M54 — Sandboxed Custom Views Engine & Secure `sm.*` RPC Bridge (Odoo OWL-style)

- **Built:**
  - **Migration & DB Schema (`apps/server/src/db/`):**
    - Added `038_custom_views.ts` creating `_sys_custom_views` (`id`, `app_id` FK → `_sys_apps(id) ON DELETE CASCADE`, `api_name`, `label`, `description`, `icon`, `source_html`, `source_css`, `source_ts`, `compiled_js`, `allowed_roles`, `full_screen`, `package_managed`, `enabled`, `revision`, `created_by`, `updated_by`, `created_at`, `updated_at`, `UNIQUE(app_id, api_name)`) with clean `down()` rollback.
    - Registered in `migrate.ts` and typed `SysCustomViewsTable` in `client.ts`.
  - **Shared Contract (`packages/shared/src/`):**
    - Added `custom-views.ts` (`CustomViewDtoSchema`, `CreateCustomViewInputSchema`, `UpdateCustomViewInputSchema`, `RuntimeCustomViewDtoSchema`, `CatalogCustomViewSchema`, `SmappCustomViewSchema`, `CustomViewRpcMethodSchema`, request/response/runtime-error envelopes) and exported from `index.ts`.
    - Added optional `customViews?: CatalogCustomView[]` on `CatalogAppSchema` and optional `customViews?: SmappCustomView[]` on `SmappPackageSchema`.
  - **Server Compiler, Service, Routes & `.smapp` Round-Trip (`apps/server/src/`):**
    - Added `custom-views/errors.ts`, `custom-views/compiler.ts` (reusing `esbuild.transform` with `loader: "ts"`, `target: "es2020"`, `format: "iife"`, max 200 KB, surfacing line/column as `400 COMPILE_ERROR`), and `custom-views/service.ts` (CRUD respecting package locks + `getRuntimeView` enforcing `enabled` and `allowed_roles`).
    - Added `routes/custom-views.ts` (`GET /data/apps/:app/views/:viewName` + admin `/meta/apps/:appId/custom-views` and `/meta/custom-views/:id`) and registered in `app.ts`.
    - Updated `data/catalog.ts` to expose role-filtered `customViews` on `CatalogApp`.
    - Updated `packages/exporter.ts` and `packages/applier.ts` to round-trip `customViews` (re-compiling `sourceTs` on apply).
  - **Web Sandboxed Renderer, `sm.*` RPC Bridge & Route (`apps/web/src/`):**
    - Added `lib/api/custom-views.ts` (`fetchRuntimeCustomView`, CRUD helpers).
    - Added `features/custom-views/sandbox-doc.ts` (`buildCustomViewSrcDoc` emitting strict CSP `default-src 'none'`, theme CSS vars, `dir`, safely escaped `</script>`/`</style>`, `window.sm` RPC client, and global error reporting).
    - Added `features/custom-views/CustomViewHost.tsx` (`<iframe sandbox="allow-scripts">` ONLY, per-view `channelId` nonce + `event.source` verification, RPC dispatch via `@/lib/api/data` and `@/lib/api/actions`, safe relative path validation for `ui.navigate`, Sonner toast for `ui.toast`, and dismissible runtime error banner).
    - Added `routes/custom-view.tsx` wired at `/c/:companyCode/apps/:app/views/:viewName` in `app/router.tsx` supporting standard `AppShell` mode and `fullScreen: true` kiosk mode (with floating "Exit Full Screen" button).
    - Added 100% EN/AR i18n parity keys under `customViews.*`.
  - **Gate Tests & Registry (`1239` Total):**
    - Added `apps/server/test/m54.custom-views.gate.test.ts` (`D265`–`D268`), `apps/web/src/test/m54.custom-views.gate.test.tsx` (`V269`–`V272`), and `apps/web/e2e/m54.custom-views.spec.ts` (`M203`–`M204`).
    - Updated `scripts/verify-gate.mjs` (`D` end `268`, `V` end `272`, `M` end `204` → `1239` total).
- **Migrations:** 1 additive migration (`038_custom_views.ts`).
- **New Dependencies:** Zero new npm dependencies.
- **Deferred:** Server Testcontainers live DB execution deferred to GitHub Actions CI (Docker socket unavailable locally).

## M55 — Custom View Studio Editor, App Menu Tree Integration & Ready-to-Use POS/Kiosk Templates

- **Built:**
  - **Starter Templates & Ambient `window.sm` Types (`apps/web/src/features/builder/custom-views/templates.ts`):**
    - Pure module with zero React dependencies.
    - Exported `CUSTOM_VIEW_TEMPLATES` (`pos_terminal`, `kiosk_lookup`, `blank_canvas`) and `getCustomViewTemplate(...)` using logical CSS and `sm.*` RPC calls (no `fetch(` inside templates).
    - Exported `CUSTOM_VIEW_SM_DTS` ambient TypeScript declarations for `window.sm` (`context`, `data.{list,get,create,update,delete}`, `actions.run`, `ui.{toast,navigate}`).
  - **Safe Preview Mode & RPC Activity Log (`apps/web/src/features/custom-views/CustomViewHost.tsx`):**
    - Exported `CustomViewRpcLogEntry` (`id`, `timestamp`, `method`, `status: "ok" | "error" | "simulated"`, `durationMs`, `summary`).
    - Added optional `readOnlyPreview?: boolean` (intercepting `data.create`, `data.update`, `data.delete`, `actions.run` with `{ simulated: true, id: "preview_mock" }` without hitting server APIs) and `onRpcEvent?: (entry: CustomViewRpcLogEntry) => void`.
  - **Monaco Language Prop (`apps/web/src/features/builder/scripts/MonacoCodeEditor.tsx`):**
    - Added optional `language?: string` (default `"typescript"`) passed to `<Editor language={language} defaultLanguage={language} />`.
  - **Builder App Card & Split-Screen Studio:**
    - Added `apps/web/src/features/builder/custom-views/AppCustomViewsCard.tsx` mounted on `/builder/apps/:app` (`builder-models.tsx`) with view list, "+ New Custom View" dialog + template picker cards (`pos_terminal`, `kiosk_lookup`, `blank_canvas`), Open Studio link, Open Live link, and Delete confirmation.
    - Added `apps/web/src/routes/builder-custom-view-editor.tsx` wired at `/builder/custom-views/:viewId` in `apps/web/src/app/router.tsx`:
      - Left pane: metadata bar (`label`, `description`, `icon`, `allowedRoles`, `fullScreen`, `enabled`) + tabbed HTML / CSS / TypeScript `MonacoCodeEditor` (injecting `CUSTOM_VIEW_SM_DTS` on TS tab) + Save & Compile button with structured `COMPILE_ERROR` banner.
      - Right pane: live `CustomViewHost` sandbox preview (wrapped in `CompanyProvider`) + Safe Preview (Read-Only) / Live Write toggle (defaulting to Safe Preview) + Refresh button + RPC Activity Log panel with Clear button.
  - **App Topbar & Menu Tree Integration:**
    - Updated `apps/web/src/features/shell/AppTopBarMenus.tsx` to render `app.customViews` links to `/c/:company/apps/:app/views/:viewName`.
    - Updated `apps/web/src/features/builder/AppMenuTreeEditor.tsx` with a quick "Custom View" picker shortcut populating a menu link node cleanly (zero DB migration).
  - **i18n (`en.json`, `ar.json`), Gate Tests & Registry (`1247` Total):**
    - Added full EN/AR parity keys under `builder.customViews.*`, `customViews.studio.*`, and `builderMenus.{customViewShortcutLabel,selectCustomView}`.
    - Added `apps/web/src/test/m55.custom-view-studio.gate.test.tsx` (`V273`–`V276`) and `apps/web/e2e/m55.custom-view-studio.spec.ts` (`M205`–`M208`).
    - Updated `scripts/verify-gate.mjs` (`V` end `276`, `M` end `208` → `1247` total).
- **Migrations:** Zero DB migrations.
- **Server Changes:** Zero server changes.
- **New Dependencies:** Zero new npm dependencies.
- **Deferred:** Live Playwright browser execution against running stack deferred to GitHub Actions CI.

## M56 — Silver & Moon `v2.4.0` Release

- **Built:**
  - **Version Bump & Pinned Test Alignment:**
    - Bumped `PLATFORM_VERSION` from `"2.3.0"` to `"2.4.0"` in `packages/shared/src/compat.ts` and rebuilt `packages/shared/dist/`.
    - Bumped `"version": "2.4.0"` in all 5 `package.json` files (`package.json`, `packages/shared/package.json`, `apps/server/package.json`, `apps/web/package.json`, `apps/docs/package.json`).
    - Updated pinned `2.3.0` assertions cleanly across `packages/shared/test/smoke.test.ts`, `apps/server/test/{smoke,m10,m27,m39,m41,m49}`, `apps/web/src/test/m49`, and `apps/web/e2e/{m39,m49}`.
  - **Official `starter-apps/*-2.4.0.smapp` & Validator:**
    - Replaced `starter-apps/*-2.3.0.smapp` with `contacts-2.4.0.smapp`, `sales-2.4.0.smapp`, `accounting-2.4.0.smapp`, and `inventory-2.4.0.smapp` (`version`/`minPlatformVersion`: `"2.4.0"`, using `"sequenceName"`).
    - Enriched `sales-2.4.0.smapp` to showcase all `v2.4` features:
      - M50 rich Smart Button (`metric: "sum"`, `metricField: "total"`, `metricFormat: "currency"`, `accent: "emerald"`, `domain`).
      - M51 multi-track statusbar-only workflows (`status` primary + `delivery_status` secondary, both `showInForm: false`).
      - M52 `sales_order_line` child model + `order_lines` `one_to_many` relation + `line_count` (`countLines`) and `lines_total` (`sumLines`) rollup formulas.
      - M53 `manifest.defaultDashboardName = "sales_overview"`.
      - M54–M55 `pos_terminal` sandboxed custom view (`fullScreen: true`, `window.sm`).
    - Extended `skills/silver-and-moon/scripts/validate-smapp.mjs` to validate `statButtons` rich metrics (`metricField`), `manifest.defaultDashboardName`, multi-track workflows (unknown models, duplicate `(modelApiName, fieldApiName)`, `showInForm`), and `customViews` uniqueness.
  - **Docusaurus `2.4.0` Docs & Snapshot (`apps/docs/`):**
    - Created `platform/smart-buttons-and-multi-workflows.md`, `platform/o2m-rollups-and-app-dashboards.md`, and `platform/custom-views-owl.md` and registered them in `apps/docs/sidebars.ts`.
    - Added `v2.4.0` release notes (`M50`–`M56`) to `apps/docs/docs/changelog.md`.
    - Snapshotted `apps/docs/versioned_docs/version-2.4.0/` and `apps/docs/versioned_sidebars/version-2.4.0-sidebars.json`.
    - Updated `apps/docs/versions.json` to `["2.4.0", "2.3.0", "2.2.0", "2.0.0", "1.5.0"]` and `apps/docs/docusaurus.config.ts` (`lastVersion: "2.4.0"`).
  - **AI Skill Sync:**
    - Updated `skills/silver-and-moon/SKILL.md` for `v2.4.0` (retaining `v2.3.0`/`v2.2.0` history references).
    - Synced byte-for-byte to `/home/ahmed/.gemini/config/skills/silver-and-moon/`.
  - **Gate Tests & Registry (`1253` Total):**
    - Added `apps/server/test/m56.v24-release.gate.test.ts` (`D269`–`D271`), `apps/web/src/test/m56.v24-release.gate.test.tsx` (`V277`–`V278`), and `apps/web/e2e/m56.v24-release.spec.ts` (`M209`).
    - Updated `scripts/verify-gate.mjs` (`D` end `271`, `V` end `278`, `M` end `209` → `1253` total).
- **Migrations:** Zero DB migrations.
- **New Dependencies:** Zero new npm dependencies.
- **Deferred:** Server Testcontainers live DB execution (`D269`–`D271` etc.) and Playwright live browser execution deferred to GitHub Actions CI (Docker socket unavailable locally).
