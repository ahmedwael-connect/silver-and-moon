---
id: docker-deploy
title: Docker & Self-Hosting
sidebar_position: 2
---

# Docker & Production Self-Hosting

Silver & Moon ships a production-ready Docker Compose stack with **Caddy** (TLS reverse proxy), **Node 22** (`@erp/server` + static `web` bundle), and **PostgreSQL 17**.

## 1. Generate Production Environment

Use the built-in environment initializer to generate cryptographically strong secrets (`SESSION_SECRET`, `APP_SECRETS_KEY`, `DATABASE_URL`, and `DATABASE_APP_URL`):

```bash
pnpm prod:init
```

### Important Production Environment Variables

| Variable           | Purpose                                                                                                                 |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`     | Primary Postgres connection for migrations, DDL, and admin operations                                                   |
| `DATABASE_APP_URL` | Optional least-privilege `sm_app_user` connection pool (`dataDb`) for company-scoped runtime data queries (`FORCE RLS`) |
| `SESSION_SECRET`   | HMAC signing key for opaque session tokens                                                                              |
| `APP_SECRETS_KEY`  | 32-byte AES-256-GCM key required in production to encrypt/decrypt `_sys_app_secrets`                                    |
| `NODE_ENV`         | Must be `production` (disables `DEV_API_TOKEN` and `DEV_USERS` unconditionally)                                         |

## 2. Launch with Docker Compose

```bash
docker compose -f deploy/docker-compose.prod.yml up -d --build
```

## 3. Security Headers & Zero Telemetry

- **HTTP Security Headers:** Server `onSend` hook sets `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, and default `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'` (while preserving `PRINT_DOCUMENT_CSP` on HTML print responses).
- **Zero Telemetry:** Silver & Moon makes **zero** outbound telemetry, analytics, or update-check calls. Outbound network requests occur only when you configure SMTP email, webhooks, or allowlisted `http.fetch` scripts.
