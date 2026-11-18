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
