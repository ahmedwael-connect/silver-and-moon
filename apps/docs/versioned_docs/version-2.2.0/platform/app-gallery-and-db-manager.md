---
sidebar_position: 9
title: App Gallery & DB Manager
---

# App Gallery (`M25`) & Multi-DB Manager (`M26`)

## App Gallery (`/builder/gallery`)

The **App Gallery** discovers installable `.smapp` files and **exploded app folders** (`manifest.json` + `scripts/*.ts`) from configured `appsPaths` (via `SILVERMOON_APPS_PATHS` or `silvermoon.config.json`).

- **Discovery & Compatibility:** Computes SHA-256 `sourceHash` and runs M24 compatibility checks (`sdkVersion`, `minPlatformVersion`, `formatVersion`) before showing packages.
- **Topological Install & Upgrade:** Resolves `depends` / `dependencies` automatically, detects cycles or missing dependencies, and applies additive M2 schema upgrades without losing existing records.
- **Safe vs Purge Uninstall:**
  - **Safe Uninstall:** Hides the app from `/catalog`, `/data/:appSlug/*`, and scheduled jobs while preserving its Postgres schema and data.
  - **Purge Uninstall:** Requires exact `confirmAppName` confirmation and drops the app schema (`DROP SCHEMA CASCADE`).

---

## Odoo-Style Database Manager (`/db/manager`)

Silver & Moon `v2.0.0` supports hosting **multiple isolated PostgreSQL databases** from a single server instance:

- **Enablement:** Set `DB_MANAGER_ENABLED=true` and `DB_MASTER_PASSWORD` (minimum 12 characters) in `.env`.
- **Database Routing:** Requests resolve the target database in order:
  1. Subdomain (`DB_SUBDOMAIN_ROUTING=true`, e.g. `acme.erp.example.com`)
  2. `sm_db` `HttpOnly` cookie (set on `/auth/login` or `/db/manager`)
  3. Default `DATABASE_URL`
- **`/login` Database Selector:** When more than one database exists (matching optional `DB_FILTER` regex), `/login` renders a database selector dropdown.
- **`/db/manager` UI:** Protected by Master Password (held in memory only, never in `localStorage`/`sessionStorage`) and per-IP rate limiting for listing, creating (with full migrations), and deleting databases.
