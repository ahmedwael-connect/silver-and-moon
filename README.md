# Silver & Moon

Blank-canvas, metadata-driven ERP platform. Users create apps, models, fields, and relations in a visual builder and run logic in a sandboxed script runtime.

## Status

Silver & Moon **v1.0.0** is production-ready for self-hosting (see [CHANGELOG.md](CHANGELOG.md) and [SUPPORT.md](SUPPORT.md)). Core platform is licensed under **AGPL-3.0** (with a commercial licence for paid, signed, locked pre-built apps).

## Self-Hosting (Production)

Run the full 3-container production stack (**Caddy** with automatic HTTPS + **Node 22 API** + **PostgreSQL 17**) in minutes:

```bash
# 1. Generate .env.prod with a random PostgreSQL password
node scripts/init-prod-env.mjs --domain erp.example.com
# Or for local/LAN HTTP testing on port 8080:
# node scripts/init-prod-env.mjs --local --http-port 8080

# 2. Build and start the stack
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build --wait

# 3. Bootstrap the first admin user via CLI
docker compose -f docker-compose.prod.yml --env-file .env.prod exec server \
  node --conditions=production apps/server/dist/cli/admin-create.js \
  --email admin@example.com --name "Admin"
```

See [docs/DEPLOY.md](docs/DEPLOY.md) for full deployment, backup (`./scripts/backup.sh`), restore (`./scripts/restore.sh`), and upgrade instructions.

## Developer Course & SDK Reference

Learn to build, automate, secure, and package production apps on Silver & Moon with our 12-lesson hands-on course and `service_desk` capstone:

- **[Course Hub & Syllabus (`docs/course/README.md`)](docs/course/README.md)** — 12 progressive lessons from blank-canvas modeling to Ed25519 signed & licensed `.smapp` packages.
- **[Developer & SDK Reference (`docs/course/REFERENCE.md`)](docs/course/REFERENCE.md)** — Complete `v1.0.0` cheat sheet covering field types, Expression AST, QuickJS sandbox limits, `db.*` / `Decimal` / `ui.*` / `seq` / `jobs` / `notify` APIs, Mustache print templates, and publisher CLIs.
- **[Verified Capstone Package (`docs/course/solutions/service_desk-1.0.0.smapp`)](docs/course/solutions/service_desk-1.0.0.smapp)** — Verified end-to-end by `apps/server/test/course.service-desk.test.ts`.

## Licence

- **Core Platform:** [GNU Affero General Public License v3.0 (AGPL-3.0)](LICENSE) (subject to final legal review before public launch).
- **Commercial Pre-Built Apps (future `M8`):** Paid, signed, locked pre-built apps will be distributed under a separate commercial licence.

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

## Security Defaults

- **Dev auth disabled by default:** `ENABLE_DEV_AUTH` defaults to `false` both in code and in `.env.example`. When enabling `ENABLE_DEV_AUTH=true` locally, you must provide a random `DEV_API_TOKEN` of at least 24 characters (published placeholder tokens are rejected at startup).
- **Loopback binding:** The API server binds to `HOST=127.0.0.1` by default, and `docker-compose.yml` publishes PostgreSQL on `127.0.0.1` only. Binding dev auth to a non-loopback `HOST` is refused unless `DEV_AUTH_ALLOW_REMOTE=true` (and both `ENABLE_DEV_AUTH` and `DEV_AUTH_ALLOW_REMOTE` are unconditionally rejected in `production`).
- **Physical identifier guard:** `ModelRuntimeCache` validates every schema, table, and column identifier via `assertPhysicalIdentifier` before building runtime queries.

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

## How Metadata Becomes Tables

Every app, model, and field receives a permanent 16-character lowercase hex ID at creation (`crypto.randomBytes(8).toString("hex")`). Physical PostgreSQL identifiers derive exclusively from these immutable IDs so future renames are metadata-only:

| Object                   | Physical Name                      | Example               |
| ------------------------ | ---------------------------------- | --------------------- |
| App -> Postgres schema   | `a_<16 hex>`                       | `a_3f9c1b2d4e5a6f70`  |
| Model -> Postgres table  | `m_<16 hex>`                       | `m_91ab04c7d2e8f365`  |
| Field -> Postgres column | `f_<16 hex>`                       | `f_0d77e1b3a9c24f58`  |
| FK / Unique / Index      | `fk_` / `uq_` / `ix_` + `<16 hex>` | `fk_0d77e1b3a9c24f58` |

- **System columns:** Every model table includes `id` (`uuid` PK), `created_at`, `updated_at`, `created_by`, and `updated_by`.
- **Relations:** `many_to_one` fields target existing models (same app, cross-app, or `"self"` for self-relations). Circular creation between two new models in a single call is not supported in M1; add the second relation in M2.
- **Transactional DDL:** `createApp` and `createModel` execute catalog inserts and DDL in a single transaction under `pg_advisory_xact_lock`.

## How Rebuilds Work

Schema evolutions never run raw DDL directly. Every change passes through three stages:

1. **Differ:** Compares the live catalog against the complete desired model spec (`fields` matched by `id`, new fields identified by `clientKey`) to produce a semantic `ChangeSet`.
2. **Planner (Dry Run):** Orders steps deterministically, runs read-only preflight checks against live rows, classifies each step, and computes a `planHash` (excluding live row counts). Nothing is written during planning.
3. **Executor (Atomic Apply):** Re-acquires `pg_advisory_xact_lock`, enforces `lock_timeout` and `statement_timeout`, recomputes the plan to detect staleness (`PLAN_STALE`), checks acknowledgement, runs DDL with bound parameters (e.g. `backfillValue`), updates `_sys_archives` and `_sys_change_log`, and runs the drift verifier before committing.

### Step Classifications

| Class                | Meaning                                                                                  | Acknowledgement Required |
| -------------------- | ---------------------------------------------------------------------------------------- | ------------------------ |
| `metadata_only`      | Catalog-only change (`label`, `api_name`, `position`, add select options)                | None                     |
| `safe`               | Non-destructive DDL (add nullable column, add required with backfill, relax constraints) | None                     |
| `needs_confirmation` | Data conversion, rounding, truncation, or removing in-use select options                 | `"needs_confirmation"`   |
| `destructive`        | Archiving a field or model                                                               | `"destructive"`          |
| `blocked`            | Preflight failed, referenced model archive, or unsupported conversion                    | Cannot be applied        |

### Archiving (Never Deleting)

- **Dropped fields** are renamed from `f_<id>` to `z_<id>_<revision>` (with `NOT NULL`, `UNIQUE`, and `FK` constraints dropped) and recorded in `_sys_archives`.
- **Type conversions** archive the old column to `z_<id>_<revision>`, create a fresh `f_<id>` column with the new type, and cast existing values.
- **Archived models** rename `m_<id>` to `zm_<id>_<revision>` (blocked if any active field references the model).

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

## Data API (M3)

All `/data/:app/:model` endpoints require a valid bearer token (`DEV_API_TOKEN` or an entry in `DEV_USERS`) and per-model permissions (`admin` role bypasses checks; all `/meta/*` routes require `admin`).

- `GET /data/:app/:model` — list records with optional query parameters:
  - `filter`: URL-encoded JSON AST (`and`, `or`, `not`, `{ field, op, value }`), depth <= 5, nodes <= 50.
  - `sort`: comma-separated field names with optional `-` prefix (max 3 keys; `id` is appended as a tie-breaker).
  - `limit`: default `50`, max `200`.
  - `offset`: default `0`.
  - `withTotal`: `true` includes `page.total`.
  - `fields`: comma-separated projection (`id` always included).
  - `expand`: comma-separated `many_to_one` field names (1-level batched lookup; requires `read` permission on target model).
- `POST /data/:app/:model` — create a record (`201`).
- `GET /data/:app/:model/:id` — read one record (`200`), supports `fields` and `expand`.
- `PATCH /data/:app/:model/:id` — partial update (`200`).
- `DELETE /data/:app/:model/:id` — hard delete (`204`).
- `PUT /meta/permissions`, `GET /meta/permissions`, `DELETE /meta/permissions` — admin-only role permission management.
- `DEV_USERS`: optional JSON array env var of `{ "token", "id", "roles": [...] }` for testing multi-role permissions.

## Authentication (M3.5)

Authentication uses server-side opaque sessions (`erp_session` `HttpOnly` cookie or `Authorization: Bearer <token>`) backed by `_sys_users`, `_sys_user_roles`, and `_sys_sessions` (stored as `sha256(token)`).

### Endpoints

| Method & Path                          | Access  | Purpose                                                                                  |
| -------------------------------------- | ------- | ---------------------------------------------------------------------------------------- |
| `POST /auth/login`                     | Public  | Verify `{ email, password }`, set `erp_session` cookie, return `{ token, user }`         |
| `POST /auth/logout`                    | Session | Revoke current session and clear cookie                                                  |
| `POST /auth/logout-all`                | Session | Revoke all sessions for the current user                                                 |
| `GET /auth/me`                         | Session | Return current authenticated `AuthUser` (`/me` also works)                               |
| `POST /auth/change-password`           | Session | Verify `{ currentPassword, newPassword }`, update hash, revoke other sessions            |
| `POST /admin/users`                    | Admin   | Create user `{ email, displayName, password, roles }`                                    |
| `GET /admin/users`                     | Admin   | List users (never includes password hashes)                                              |
| `PATCH /admin/users/:id`               | Admin   | Update `displayName`, `isActive`, `roles` (protected against removing last active admin) |
| `POST /admin/users/:id/reset-password` | Admin   | Set `{ newPassword }` and revoke all sessions of that user                               |

### Cookie vs Bearer

- **Browser clients** use the `erp_session` cookie (`HttpOnly`, `SameSite=Strict`, `Path=/`, `Secure` in production). Mutating requests (`POST`, `PUT`, `PATCH`, `DELETE`) authenticated via cookie must include an `Origin` header matching `APP_ORIGIN`, or they fail with `403 CSRF_REJECTED`.
- **CLI / API clients** pass `Authorization: Bearer <token>`. If both cookie and bearer are sent, bearer takes precedence and CSRF origin checks are skipped.

### Production Checklist

- `NODE_ENV=production`
- `ENABLE_DEV_AUTH=false` (server refuses to start if `true` in production)
- `APP_ORIGIN=https://your-erp.example.com` (required in production)
- `COOKIE_SECURE=true` (automatic when `NODE_ENV=production`; serve behind HTTPS)
- `SCRYPT_N=131072` (OWASP default `2^17`; server refuses lower values in production)
- `TRUST_PROXY=false` (set to `true` only when running behind a trusted reverse proxy; when `false`, `X-Forwarded-For` headers are ignored so clients cannot spoof their IP for login rate limits)
- `SCRYPT_MAX_CONCURRENT=4` & `SCRYPT_QUEUE_TIMEOUT_MS=5000` (caps concurrent `scrypt` operations to prevent memory exhaustion; excess logins wait up to 5s before returning `503 SERVER_BUSY` with `Retry-After`)
- `LOGIN_IP_MAX_ATTEMPTS=30` & `LOGIN_IP_WINDOW_MINUTES=1` (per-IP rate limit independent of email; returns `429 TOO_MANY_ATTEMPTS` with `Retry-After`)
- Bootstrap the first admin via CLI (never via env or argv password):
  ```bash
  printf '%s\n' 'your-strong-password-123' | pnpm --filter server admin:create --email admin@example.com --name "Admin" --password-stdin
  ```

### Curl Walkthrough

```bash
# 1. Bootstrap first admin
printf '%s\n' 'admin-secret-password-123' | pnpm --filter server admin:create --email admin@example.com --name "Admin" --password-stdin

# 2. Login and capture token
TOKEN=$(curl -s -X POST http://localhost:3001/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"admin@example.com","password":"admin-secret-password-123"}' | node -e "console.log(JSON.parse(require('fs').readFileSync(0,'utf8')).token)")

# 3. Call /meta and /data APIs
curl -s -H "Authorization: Bearer $TOKEN" http://localhost:3001/meta/apps

# 4. Logout
curl -s -X POST -H "Authorization: Bearer $TOKEN" http://localhost:3001/auth/logout
```

## Multi-company (M3.6)

A single deployment (one PostgreSQL database) can hold multiple legal entities (`_sys_companies`, seeded with `MAIN`). Every model declares an immutable `scope`:

- **`shared`**: global data shared across all companies (for example, currencies, units of measure, or global tags). Shared models have no `company_id` column and cannot have `many_to_one` relations targeting `company`-scoped models.
- **`company`**: isolated per-company data (for example, invoices, partners, or journals). Company models include a `company_id` column, `fkc_<model>` foreign key, `ixc_<model>` index, and composite `UNIQUE (company_id, <col>)` constraints.

### Selecting the Active Company (`X-Company-Id`)

The active company is selected **per HTTP request** via the `X-Company-Id: <uuid>` header (never stored in the server session so two browser tabs on different companies never interfere). When `X-Company-Id` is omitted, the user's default active membership is used.

```bash
# Create two companies (admin)
CAIRO=$(curl -s -X POST http://localhost:3001/admin/companies \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"name":"Cairo Branch","code":"CAIRO"}' | node -e "console.log(JSON.parse(require('fs').readFileSync(0,'utf8')).data.id)")

DUBAI=$(curl -s -X POST http://localhost:3001/admin/companies \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"name":"Dubai Branch","code":"DUBAI"}' | node -e "console.log(JSON.parse(require('fs').readFileSync(0,'utf8')).data.id)")

# Write and read isolated records per company
curl -s -X POST http://localhost:3001/data/sales/invoice \
  -H "Authorization: Bearer $TOKEN" -H "X-Company-Id: $CAIRO" -H 'Content-Type: application/json' \
  -d '{"number":"INV-001"}'

curl -s http://localhost:3001/data/sales/invoice \
  -H "Authorization: Bearer $TOKEN" -H "X-Company-Id: $DUBAI"
```

### Per-Company Settings-Model Pattern

`_sys_companies` intentionally stays minimal (`id`, `name`, `code`, `is_active`, `parent_id`). Apps that need company-specific configuration (such as default currency, tax ID, or fiscal settings) define a `company`-scoped settings model (one record per company).

### What Isolation Does and Does Not Guarantee

- **Guaranteed:** Every `/data/*` CRUD, filter, count, relation write, and batched `expand` passes through `applyCompanyScope` in the data engine. Cross-company reads/writes return `404 RECORD_NOT_FOUND` (or `400 INVALID_REFERENCE` on relation writes), and `admin` users do not bypass company membership.
- **Not yet guaranteed at the database layer:** PostgreSQL Row-Level Security (RLS) and composite foreign keys `(company_id, target_id)` are deferred to a later hardening pass. Isolation in v1 is enforced by the data engine, verified by the `C38` architecture test.

## Frontend (M4.1)

The web application (`apps/web`) is built with React 19, Vite, React Router v7, TanStack Query, Tailwind CSS v4, shadcn/ui (Radix primitives), `react-hook-form`, `sonner`, and `i18next`.

### Development Proxy & `APP_ORIGIN`

- In development (`pnpm dev`), Vite runs on `http://localhost:5173` and proxies API paths (`/auth`, `/data`, `/catalog`, `/meta`, `/admin`, `/health`, `/me`) to `VITE_API_TARGET` (`http://127.0.0.1:3001`). Browser top-level route prefixes (`/login`, `/c`, `/builder`, `/settings`, `/403`, `/404`) are strictly disjoint from API route prefixes (`X01`).
- Because cookie-authenticated mutations check `Origin === APP_ORIGIN`, `.env` must set `APP_ORIGIN` to the exact origin the browser visits (`http://localhost:5173` locally; Playwright E2E sets `http://127.0.0.1:5173`).

### Folder Structure (`apps/web/src/`)

- `app/`: router (`createBrowserRouter`), route guards (`RequireAuth`, `CompanyRouteGuard`, `RequireAdmin`)
- `features/`: `auth`, `companies`, `catalog`, `shell`
- `components/ui/`: shadcn/ui primitives styled with Tailwind v4 CSS tokens
- `components/state/`: `PageLoading`, `EmptyState`, `ErrorState`, `ForbiddenPage`, `NotFoundPage`, `AppErrorBoundary`
- `lib/api/`: **the only directory allowed to call `fetch`** (enforced by ESLint + unit test)
- `lib/errors/`: typed errors (`ApiError`, `NetworkError`, `TimeoutError`, `NonJsonResponseError`, `ContractError`) and exhaustive `ERROR_MESSAGE_KEYS`
- `lib/query-keys.ts`: TanStack Query key factory (company-scoped keys include `companyCode`)
- `lib/i18n/`: `i18next` setup, `en.json`, and `document.documentElement.dir` plumbing
- `routes/`: thin route components (`/login`, `/c/:companyCode`, `/c/:companyCode/apps/:app/:model`, `/builder`, `/settings`)

### Company URLs & Conventions

- Every company-scoped view lives under `/c/:companyCode/...`. Switching companies cancels in-flight queries, clears the TanStack Query cache + catalog ETag cache, and navigates to the new `:companyCode` prefix so two browser tabs on different companies never interfere.
- No secrets, tokens, or passwords are stored in `localStorage` or `sessionStorage` (sessions use `HttpOnly` cookies).
- All user-visible JSX text uses `t("key")` (`react/jsx-no-literals`), and layout styling uses logical Tailwind utilities (`ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-`, `text-start`).

## List Views (M4.2)

Opening `/c/:companyCode/apps/:app/:model` for any runtime model renders a metadata-driven record list view powered by TanStack Table (manual server-side sorting and paging), TanStack Query (`keepPreviousData`), and the shared filter-operator contract (`@erp/shared`).

### URL Parameters (Single Source of Truth)

| Parameter | Description                                                                                                                                                                                                          |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `q`       | Quick search text (builds an `or` of case-insensitive `contains` across at most the first 5 `text` fields by position; combined with `f` via `and`)                                                                  |
| `f`       | URL-encoded JSON of the single-level UI filter state `{ match: "all" \| "any", conditions: [{ field, op, value }] }` (validated with Zod and against the live catalog; capped at 4,000 characters and 20 conditions) |
| `sort`    | Comma-separated sort keys (`-price,name`, at most 3 keys; click cycles `asc` -> `desc` -> `none`, Shift-click adds secondary keys; relation columns are not sortable)                                                |
| `page`    | 1-based page number (default `1`)                                                                                                                                                                                    |
| `size`    | Page size: `25`, `50`, or `100` (default `50`)                                                                                                                                                                       |

Any malformed JSON, unknown field, disallowed operator, wrong value type, or oversized parameter in the URL is rejected on the client before any request reaches the API; the view falls back to safe defaults and displays a dismissible notice.

### Display-Field Heuristic (`getDisplayField`)

Until explicit per-model display fields are configured in the builder (`M4.4`), relation columns (`many_to_one` expanded via `expand`) and record pickers choose a target model's display field deterministically:

1. A `text` field with `apiName === "name"`
2. Else the first **required** `text` field by `position` (tie-broken by `apiName`)
3. Else the first `text` field by `position` (tie-broken by `apiName`)
4. Else none (falls back to the first 8 characters of the record `id`)

### Operators by Field Type (`@erp/shared`)

Both server filter validation (`FILTER_OPERATORS_BY_FIELD_TYPE`) and the UI filter builder (`UI_FILTER_OPERATORS_BY_FIELD_TYPE`) derive from `packages/shared/src/data.ts`:

| Field Type          | UI Filter Operators                                                                                                                              |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `text`              | `contains`, `starts with` (`startswith`), `ends with` (`endswith`), `equals` (`eq`), `not equals` (`ne`), `is empty`, `is not empty`             |
| `number`, `decimal` | `equals` (`eq`), `not equals` (`ne`), `>` (`gt`), `>=` (`gte`), `<` (`lt`), `<=` (`lte`), `is empty`, `is not empty`                             |
| `boolean`           | `is` (`eq`), `is empty`                                                                                                                          |
| `date`              | `equals` (`eq`), `not equals` (`ne`), `before` (`lt`), `on or before` (`lte`), `after` (`gt`), `on or after` (`gte`), `is empty`, `is not empty` |
| `datetime`          | `before` (`lt`), `after` (`gt`), `is empty`, `is not empty`                                                                                      |
| `select`            | `is` (`eq`), `is not` (`ne`), `is empty`, `is not empty`                                                                                         |
| `many_to_one`       | `is` (`eq`), `is not` (`ne`), `is empty`, `is not empty` (with a 20-result searchable record picker)                                             |

### Column Persistence & Stale-Catalog Recovery

- Default visible columns are all active user fields in `position` order (capped at the first 8 on viewports under `768px`); system columns (`createdAt`, `updatedAt`, `createdBy`, `updatedBy`) are available in the column chooser and hidden by default.
- Chosen columns are persisted per user and model in `localStorage` under `erp:columns:<userId>:<app>.<model>`. At least one column must remain visible, and any column removed from the catalog is silently dropped.
- If a model's schema changes while a list is open (`M2 apply`), the next list error referencing a removed or renamed field triggers a single catalog refetch, prunes missing columns/sorts/filters, and displays a notice without looping.

## Record Forms (M4.3)

Opening `/c/:companyCode/apps/:app/:model/new` or `/c/:companyCode/apps/:app/:model/:id` (including clicking or pressing `Enter` on a row in a list view) renders a metadata-driven record form supporting create, read-only view, edit, and delete across all 8 field types.

### Routes & Widgets

- **Routes:** `/c/:companyCode/apps/:app/:model/new` (create; renders `ForbiddenPage` if `!model.permissions.create`) and `/c/:companyCode/apps/:app/:model/:id` (edit or read-only view; renders `NotFoundPage` on invalid UUID, missing record, or cross-company access).
- **Exhaustive Widget Registry (`FIELD_WIDGETS`):** Maps every `FieldType` (`text`, `number`, `decimal`, `boolean`, `date`, `datetime`, `select`, `many_to_one`) in a single `Record<FieldType, FieldWidget>` dictionary:
  - `number` uses `type="text" inputMode="numeric"` (never `<input type="number">`) so invalid strings like `"1.5"`, `"1e3"`, or `"+5"` are preserved and rejected inline.
  - `decimal` uses monospace `inputMode="decimal"` and never converts to floating-point.
  - `datetime` converts between UTC ISO strings and `<input type="datetime-local" step="1">` using `utcIsoToLocalInput` / `localInputToUtcIso` (`NONEXISTENT_LOCAL_TIME` on DST spring-forward gaps; ambiguous fall-back repeated hours resolve to the **first occurrence**, i.e. earlier UTC instant).
  - `many_to_one` uses a 200ms-debounced searchable combobox (`limit=20`) when readable and a read-only shortened-ID display when `!targetReadable`.

### Shared Validation & Blank-Text Note

- Pure value validators live once in `packages/shared/src/validators.ts` and are called identically by both the server (`FIELD_RUNTIME_REGISTRY`) and the browser form schema (`buildFormSchema`).
- **Blank-text note:** Required `text` fields reject whitespace-only strings (`value.trim().length > 0`) in the form UI without trimming stored values; server-side `text` validation continues to allow non-empty strings per the M3 contract.
- Removed `select` options remain valid on an existing record only while unchanged; changing away removes the legacy option.

### Optimistic Concurrency (`If-Match`) & Conflict Handling

- `PATCH` and `DELETE /data/:app/:model/:id` accept an optional `If-Match: "<updatedAt>"` header enforced as a single compare-and-set SQL statement through `applyCompanyScope` with monotonic millisecond-precision `updated_at`:

```bash
curl -X PATCH http://127.0.0.1:3001/data/inv/product/<record-id> \
  -H "Cookie: erp_session=<session>" \
  -H "X-Company-Id: <company-id>" \
  -H "X-CSRF-Token: <csrf>" \
  -H 'If-Match: "2026-07-15T02:30:45.123Z"' \
  -H "Content-Type: application/json" \
  -d '{"title":"Updated Hammer"}'
```

- **Responses:** `412 RECORD_CHANGED` when the record exists in the active company with a newer `updatedAt`; `404 RECORD_NOT_FOUND` when missing or in another company (no cross-company existence leak); `400` on malformed `If-Match`; absent `If-Match` preserves last-write-wins (used by **Overwrite** in the Conflict dialog).
- **UI Concurrency & Guards:** A `412` on Save/Delete opens the Conflict dialog (**Reload**, **Overwrite**, **Cancel**). Returning browser focus refetches the record and displays a dismissible **Background Change** banner when dirty. Navigating away, closing the tab (`beforeunload`), switching companies, or logging out while dirty prompts via the Unsaved Changes dialog (**Stay** / **Leave**).

## Builder (M4.4a)

Administrators can open `/builder` from the shell sidebar (non-admins receive `403`, unauthenticated users redirect to `/login`) to manage metadata without writing code.

### Builder Screens

- **Applications (`/builder`):** Lists all applications with active model counts and lets admins create new apps (`POST /meta/apps`).
- **Application Models (`/builder/apps/:app`):** Lists active models in the app with scope badges and field counts, and supports metadata-only app renaming (`POST /meta/apps/:appId/rename`), immediately updating runtime URLs.
- **Create-Model Wizard (`/builder/apps/:app/new-model`):** Three-step wizard (**1. Basics**, **2. Fields**, **3. Review**) with keyboard-accessible Move up / Move down / Remove field ordering, reusable `FieldEditorDialog` (`FIELD_CONFIG_EDITORS` covering all 8 field types including `decimal`, `select`, and `many_to_one` with `"self"` relations), and `UnsavedChangesContext` draft protection.
- **Model Structure (`/builder/apps/:app/models/:model`):** Displays the active fields in order with clickable relation links (zero physical identifiers anywhere on the page), on-demand read-only **Integrity check** (`GET /meta/models/:id/verify`, no automatic repair), **Change log** (`GET /meta/models/:id/changes`), **Open in app** link, and **Rename** / **Archive** via the reusable **Plan Review** dialog.

### Scope Guidance & API-Name Rules

- **Per company (recommended):** Records belong to a single company and remain isolated; suitable for business documents (invoices, stock moves, employees).
- **Shared:** One set of records shared across all companies; suitable for reference data (countries, currencies, units). Scope is **immutable after creation**, and shared models cannot reference per-company models.
- **API names:** Labels accept any language (including Arabic), while API names must match `^[a-z][a-z0-9_]{0,39}$`. `slugifyApiName` auto-suggests a Latin API name until edited manually; non-Latin labels leave the API name blank with inline guidance to enter a Latin identifier.

### Plan Review & Acknowledgements

Every structural mutation (`POST /meta/models/:id/plan` -> `POST /meta/models/:id/apply`) is reviewed in `PlanReviewDialog` with a badge (text + icon), ordered steps, preflight results (including copyable sample record IDs), warnings, and a collapsed **"Technical details (SQL)"** section (closed by default; the only admin-only place where SQL/physical identifiers appear):

| Highest Class           | Required Acknowledgement                     |
| ----------------------- | -------------------------------------------- |
| `metadata_only`, `safe` | None; Apply enabled immediately              |
| `needs_confirmation`    | Tick the confirmation checkbox               |
| `destructive`           | Type the model's exact `apiName`             |
| `blocked`               | Apply stays disabled; blocking reasons shown |

## Evolving Models (M4.4b)

Administrators can evolve existing models safely from the model detail page (`/builder/apps/:app/models/:model`) via **Edit structure**:

- **Edit Mode & Operations:** Structure edits accumulate as typed operations (`add_field`, `edit_field`, `remove_field`, `reorder`) with a **Pending changes bar** (added/changed/removed/reordered counts, per-change **Undo**, **Discard all**, and **Review changes**). Pending-removal fields display struck through with an archive explanation; model Rename and Archive are disabled while editing; leaving with pending edits prompts via `UnsavedChangesContext`.
- **Safe Field Editing:** Editing an existing field warns when changing its `apiName` (scripts/URLs/integrations), disables unsupported type conversions (`FIELD_CONVERSIONS`), and locks existing `select` option values (allowing relabeling, reordering, and adding new options).
- **Blocked Remedies & Re-plan Loop:** `PlanReviewDialog` maps every `PlanBlockedCode` through `BLOCKED_REMEDIES` (`BlockedRemedyPanel`) — rendering type-validated `"Value for existing records"` backfill inputs for `REQUIRED_NEEDS_BACKFILL` / `NULLS_EXIST`, affected counts + copyable sample IDs (no links), and `"Undo this change"`, automatically re-planning as inputs change. Per-company models display an explicit notice that schema changes and pre-flight checks span all companies.
- **Concurrent Edits (`PLAN_STALE`):** If another admin updates the model while edits are pending, a conflict banner offers **Reload latest and re-apply my changes** (`rebaseOperations`), replaying non-conflicting operations and listing any property/name conflicts or dropped reorders.

## Model settings

Administrators can configure per-model runtime defaults from the **Model settings** panel on `/builder/apps/:app/models/:model` without triggering a schema rebuild (`PUT /meta/models/:modelId/settings`, stored by immutable field ID in `_sys_models.settings` via migration `007`):

- **Display field:** Select any active `text` field of the model (or leave **Automatic**, which previews the current heuristic choice such as `"Automatic (currently: Name)"`). Relation columns, filter relation pickers, and form relation pickers read `displayField` from `/catalog` and reflect changes without reloading the page; missing or blank values fall back safely to the heuristic / shortened ID.
- **Default list columns:** Pick 1–12 active user fields in custom display order using checkboxes and **Move up / Move down** buttons, or click **Reset to automatic**. Users with no personal preference see configured columns in exact order (bypassing the 8-column narrow-screen automatic cap); personal `localStorage` preferences still take precedence and reset via **Use model defaults** in the column chooser.
- **Safety & Automatic Cleanup:** Saving requires `baseRevision` (`409 PLAN_STALE` on concurrent edits), bumps `revision`, writes a plain-language `metadata_only` change-log entry, and refreshes `/catalog` (`displayField` and `defaultColumns` as API names, never IDs). Field renames leave settings intact, while archiving a referenced field or converting the display field away from `text` adds an explicit `clear_setting` step to the M2 plan review, clears the reference atomically in the same transaction, shows a notice in the Builder, and leaves zero dangling IDs (`verifyModel` `invalid_setting_reference`).

## Administration (M4.5a)

Administrators can open **Settings** (`/settings`) from the workspace sidebar (non-admins receive `403`, unauthenticated users redirect to `/login`) to manage users and companies:

- **Users (`/settings/users` and `/settings/users/:id`):**
  - Search by email or display name (case-insensitive, `%`/`_` escaped, 300ms debounced and URL-synced), filter by active status (`All` / `Active` / `Inactive`), and page by `25`, `50`, or `100` rows.
  - Create new users with email, display name, initial password (manual or cryptographically generated via `crypto.getRandomValues` with rejection sampling, default 20 characters across 4 unambiguous classes excluding `0 O o 1 l I`), roles, and company memberships.
  - Manage existing users in independent sections (**Profile**, **Account status**, **Roles**, **Company access**, **Password**), each with its own Save action. Deactivating a user or resetting their password immediately revokes all active sessions.
  - **Self-protection:** Attempting to deactivate your own account or remove your own `admin` role prompts for confirmation, calls `refreshUser()`, and redirects to `/login` or `/403` on success. The server remains the sole authority for `409 LAST_ADMIN`.
  - **Password handling:** Generated passwords are shown once with a Copy button, cleared from memory and DOM as soon as the dialog closes, and never written to URLs, `localStorage`, `sessionStorage`, toasts, logs, or server responses.
  - **Concurrency:** Admin user and company updates use last-write-wins semantics (`PATCH /admin/users/:id`, `PUT /admin/users/:id/companies`, `PATCH /admin/companies/:id`).
- **Companies (`/settings/companies`):**
  - View all companies with immutable code, name, active status badge, and live member count.
  - Create new companies (`COMPANY_CODE_TAKEN` mapped inline), edit company name and active status (`LAST_COMPANY` surfaced as a banner), and inspect read-only paged company members (`GET /admin/companies/:id/members`) with direct links to each user's detail page.
