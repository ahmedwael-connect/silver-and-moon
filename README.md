# ERP Platform (M0 — Foundation)

Blank-canvas, metadata-driven ERP platform. Users will create apps, models, fields, and relations in a visual builder and run logic in a sandboxed script runtime.

## Prerequisites

- **Node.js** 22 LTS (see `.nvmrc`)
- **pnpm** 12+ (`corepack enable pnpm`)
- **Docker** + **Docker Compose** (for PostgreSQL 17 and Testcontainers)

## First-Time Setup

```bash
# 1. Copy environment variables
cp .env.example .env

# 2. Install workspace dependencies
pnpm install

# 3. Start PostgreSQL 17 and wait until healthy
docker compose up -d --wait

# 4. Run backend + frontend in development mode
pnpm dev
```

- Web UI: `http://localhost:5173` (displays `API: ok, DB: up`)
- API Health: `http://localhost:3001/health`
- Auth-stubbed endpoint: `GET http://localhost:3001/me` with header `Authorization: Bearer dev-secret-token`

## Common Commands

| Command                             | Description                                                     |
| ----------------------------------- | --------------------------------------------------------------- |
| `pnpm dev`                          | Run `apps/server` and `apps/web` concurrently                   |
| `pnpm build`                        | Build all packages (`@erp/shared`, `@erp/server`, `web`)        |
| `pnpm typecheck`                    | Run `tsc --noEmit` across all workspaces                        |
| `pnpm lint`                         | Run strict ESLint (`@typescript-eslint/no-explicit-any: error`) |
| `pnpm format` / `pnpm format:check` | Format or verify formatting with Prettier                       |
| `pnpm test`                         | Run Vitest unit and Testcontainers integration tests            |
| `pnpm --filter web build`           | Typecheck and build the frontend production bundle              |
| `pnpm test:e2e`                     | Run Playwright smoke test against the stack                     |

## Repository Structure

```text
.
├── .github/workflows/ci.yml   # GitHub Actions CI pipeline
├── AGENTS.md                  # AI developer rules
├── docker-compose.yml         # PostgreSQL 17 for local development
├── docs/
│   ├── decisions.md           # ADR-lite engineering decisions log
│   ├── deferred.md            # Deferred M1+ ideas
│   └── progress.md            # Per-task progress reports
├── apps/
│   ├── server/                # Fastify + Kysely + Zod API server
│   │   ├── src/
│   │   │   ├── auth/stub.ts   # Bearer token auth stub (until M4+)
│   │   │   ├── db/            # Kysely client and system migrations
│   │   │   └── routes/        # /health and /me routes
│   │   └── test/              # Unit + Testcontainers integration tests
│   └── web/                   # React + Vite + Tailwind + TanStack Query shell
│       └── e2e/               # Playwright smoke tests
└── packages/
    └── shared/                # Shared TypeScript types
```

## Troubleshooting

1. **Port `5432` already in use when running `docker compose up -d`:**
   Another PostgreSQL instance is already listening on `5432`. Set `POSTGRES_PORT=5433` in `.env` and update `DATABASE_URL` to `postgresql://erp:erp_dev_password@localhost:5433/erp_dev`.
2. **Port `3001` or `5173` already in use:**
   Change `PORT` in `.env` and set `VITE_API_TARGET=http://127.0.0.1:<PORT>` when starting `apps/web`.
3. **Testcontainers fails to start Postgres in `pnpm test`:**
   Ensure the Docker daemon is running and your user has permission to access `/var/run/docker.sock`.
4. **Playwright fails with missing browser executable:**
   Run `pnpm --filter web exec playwright install chromium` (or `--with-deps chromium` on fresh Linux hosts).
5. **`pnpm` command not found:**
   Enable Corepack (`corepack enable pnpm`) or use `nvm use` to activate Node 22+.
