---
id: local-setup
title: Local Setup
sidebar_position: 1
---

# Local Development Setup

## Prerequisites

- **Node.js** `>= 22.0.0` (Node 22 LTS recommended)
- **pnpm** `>= 9.0.0` (workspace configured with `pnpm@12.21.0`)
- **Docker** & **Docker Compose** (for PostgreSQL 17)

## 1. Install Dependencies & Start PostgreSQL

```bash
pnpm install
docker compose up -d --wait
```

## 2. Configure Environment

Copy `.env.example` to `.env` if needed, then run migrations and start the development servers:

```bash
pnpm dev
```

This starts:

- `@erp/server` (Fastify API on `http://localhost:3001`)
- `web` (Vite + React 19 frontend on `http://localhost:5173`)

## 3. Useful Workspace Commands

```bash
# Typecheck, lint, format, invariant gate, and full build
pnpm typecheck
pnpm lint
pnpm format:check
pnpm verify:gate
pnpm build

# Run tests
pnpm --filter @erp/shared test
pnpm --filter web test
pnpm --filter @erp/server exec vitest run --maxWorkers=2

# Validate .smapp packages locally
pnpm smapp:validate starter-apps/*.smapp
pnpm smapp:validate showcase/electronics-store/*.smapp

# Seed the NovaTech Electronics showcase ERP
pnpm demo:electronics
```

## 4. Docs Site Commands

```bash
# Start Docusaurus dev server
pnpm docs:dev

# Build static documentation site (includes broken-link & MDX checks)
pnpm docs:build
```
