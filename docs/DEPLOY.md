# Self-Hosting Silver & Moon

This guide explains how to deploy **Silver & Moon** on your own Linux server (or test the full production stack locally) using Docker Compose, Caddy, and PostgreSQL 17.

---

## 1. Prerequisites

- **Linux VPS / Server** (x86_64 or ARM64, minimum 1–2 GB RAM recommended; 2+ GB RAM recommended for comfortable `scrypt` concurrency and Postgres headroom)
- **Docker Engine** 24+ and **Docker Compose** v2 (`docker compose version`)
- **Ports `80` and `443`** open in your firewall when serving a real domain with automatic HTTPS
- A **domain name** (`A`/`AAAA` DNS record pointing to your server's IP) for production HTTPS

---

## 2. Quick Start (Production with Automatic HTTPS)

1. **Clone the repository** onto your server and enter the directory:

   ```bash
   git clone <your-repo-url> silver-moon
   cd silver-moon
   ```

2. **Generate `.env.prod`** with a cryptographically random PostgreSQL password:

   ```bash
   node scripts/init-prod-env.mjs --domain erp.example.com
   ```

   This creates `.env.prod` (mode `0600`) with:
   - `SITE_ADDRESS=erp.example.com` (Caddy automatically provisions and renews Let's Encrypt TLS)
   - `APP_ORIGIN=https://erp.example.com`
   - `COOKIE_SECURE=true`
   - A 32-character random `POSTGRES_PASSWORD`

3. **Build and start the 3-container stack** (`postgres`, `server`, `caddy`):

   ```bash
   docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build --wait
   ```

   Database migrations (`001`–`023`) run automatically when `server` starts, and `GET /health` reports `{"status":"ok","db":"up","version":"1.0.0"}`.

4. **Create the first administrator user** (CLI bootstrap — there is no unauthenticated web setup route):

   ```bash
   docker compose -f docker-compose.prod.yml --env-file .env.prod exec server \
     node --conditions=production apps/server/dist/cli/admin-create.js \
     --email admin@example.com --name "Admin"
   ```

   (Or non-interactively via stdin: `printf '%s\n' 'StrongPassword123!' | docker compose -f docker-compose.prod.yml --env-file .env.prod exec -T server node --conditions=production apps/server/dist/cli/admin-create.js --email admin@example.com --name "Admin" --password-stdin`.)

5. **Open `https://erp.example.com`** in your browser and sign in.

---

## 3. Local / LAN HTTP Mode (Testing Without a Domain)

To test the exact production containers locally on port `8080` over plain HTTP:

```bash
node scripts/init-prod-env.mjs --local --http-port 8080
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build --wait
docker compose -f docker-compose.prod.yml --env-file .env.prod exec server \
  node --conditions=production apps/server/dist/cli/admin-create.js \
  --email admin@silvermoon.local --name "Admin"
```

Open `http://localhost:8080`.

> **Important:** In `--local` mode, `COOKIE_SECURE` is `false` so browsers accept session cookies over `http://localhost`. Always use `--domain` (`COOKIE_SECURE=true` + HTTPS) for any internet-facing deployment.

---

## 4. Backups & Restores

### Creating a Backup

```bash
./scripts/backup.sh
```

This creates a verified PostgreSQL custom-format dump in `backups/silver-moon-YYYYMMDD-HHMMSS.dump` (mode `0600`) and validates it with `pg_restore --list`.

For automated nightly backups, add a root/deploy user cron job (for example at 02:30 UTC):

```cron
30 2 * * * cd /path/to/silver-moon && ./scripts/backup.sh >> /var/log/silver-moon-backup.log 2>&1
```

Copy `backups/*.dump` off-server (object storage or another machine) so a disk failure does not take both the database and its backups.

### Restoring a Backup

```bash
./scripts/restore.sh backups/silver-moon-YYYYMMDD-HHMMSS.dump
```

The script verifies the archive with `pg_restore --list`, asks for `RESTORE` confirmation (or pass `--yes` for non-interactive automation), stops the `server` container briefly, restores the database, and starts `server` again.

---

## 5. Upgrading Safely

1. **Take a backup first:**
   ```bash
   ./scripts/backup.sh
   ```
2. **Pull the new code and rebuild:**
   ```bash
   git pull --ff-only
   docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build --wait
   ```
3. **Check health:**
   ```bash
   docker compose -f docker-compose.prod.yml --env-file .env.prod ps
   ```

---

## 6. Security Checklist & Troubleshooting

- **PostgreSQL isolation:** `docker-compose.prod.yml` does not publish port `5432` to the host; Postgres is reachable only from `silver-moon-server` on the internal Docker bridge network.
- **Split-role database hardening (`DATABASE_APP_URL`):** By default, the server connects via `DATABASE_URL` and drops privileges to the non-superuser, `NOBYPASSRLS` role `sm_app_user` (`SET LOCAL ROLE "sm_app_user"`) for every dynamic data transaction. For strict connection-level role separation in production, set a password on `sm_app_user` in Postgres (`ALTER ROLE sm_app_user WITH LOGIN PASSWORD '...';`) and configure `DATABASE_APP_URL=postgresql://sm_app_user:...@postgres:5432/silvermoon` in `.env.prod` so runtime data queries use a separate pool without DDL/owner privileges.
- **App Secrets key (`APP_SECRETS_KEY`):** `scripts/init-prod-env.mjs` generates a random `APP_SECRETS_KEY` used to encrypt/decrypt per-app Scripting v2 secrets in `_sys_app_secrets` with AES-256-GCM. Back up `APP_SECRETS_KEY` alongside your database backups; rotating or losing it invalidates stored secrets until re-entered in the Builder.
- **Dev auth disabled:** `ENABLE_DEV_AUTH=false` and `NODE_ENV=production` are enforced in `docker-compose.prod.yml`.
- **CSRF `403 CSRF_REJECTED`:** `APP_ORIGIN` in `.env.prod` must match the exact scheme, host, and port in the browser address bar (e.g. `https://erp.example.com`, no trailing slash). After editing `.env.prod`, recreate the `server` container (`docker compose -f docker-compose.prod.yml --env-file .env.prod up -d`).
- **Reverse proxy headers:** `TRUST_PROXY=true` is enabled in `docker-compose.prod.yml` because Caddy sits directly in front of `server` and sets `X-Forwarded-For` / `X-Forwarded-Proto`.
- **Container logs:**
  ```bash
  docker compose -f docker-compose.prod.yml --env-file .env.prod logs -f server caddy
  ```
