---
id: architecture
title: Architecture Overview
sidebar_position: 3
---

# Monorepo & Engine Architecture

Silver & Moon is a strict TypeScript monorepo (`strict: true`, `noUncheckedIndexedAccess: true`, zero `any`) organized into `apps/` and `packages/`.

## Workspace Layout

| Package       | Path              | Role                                                                                         |
| ------------- | ----------------- | -------------------------------------------------------------------------------------------- |
| `@erp/shared` | `packages/shared` | Shared Zod schemas, validators, expression AST & `Decimal`, UTC `date-math`, `.smapp` DTOs   |
| `@erp/server` | `apps/server`     | Fastify API, Kysely + PostgreSQL 17, DDL rebuild engine, QuickJS worker, jobs, PDF, `.smapp` |
| `web`         | `apps/web`        | React 19, Vite, React Router v7, TanStack Query & Table, shadcn/ui, Tailwind CSS v4, i18next |
| `@erp/docs`   | `apps/docs`       | Docusaurus 3 versioned documentation portal (`1.5.0 (Latest)` + `Next`)                      |

## Architectural Invariants

1. **No Raw SQL from User Input:** All values are bound parameters; identifiers resolve through the metadata catalog.
2. **Immutable Physical Names:** Schemas (`a_`), tables (`m_`), columns (`f_`), foreign keys (`fk_`), unique constraints (`uq_`), and indexes (`ix_` / `ixu_`) use 16-hex-char suffixes derived from immutable UUIDs.
3. **Plan-First DDL:** Every structural change goes through `planModelChange` → preflight → `applyModelChange`. Drops are archive-only (`z_` / `zm_`).
4. **Data Engine Choke Point:** All record access flows through `applyCompanyScope` and `withCompanyDbContext`.
5. **Exact Precision Strings:** `decimal` fields are always strings (never JS floats) and `date` fields are always `"YYYY-MM-DD"` strings (never JS `Date` objects).
6. **Prefix Separation:** Browser routes never collide with `API_PREFIXES` (`/auth`, `/data`, `/catalog`, `/meta`, `/admin`, `/health`, `/me`).
