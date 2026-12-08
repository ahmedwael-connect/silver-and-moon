---
id: intro
title: Introduction to Silver & Moon
sidebar_position: 1
---

# Welcome to Silver & Moon (`v1.5.0`)

**Silver & Moon** is an open-source, self-hosted, blank-canvas metadata-driven ERP platform. Instead of shipping hard-coded ERP modules in the engine, users design apps, models, fields, relations, workflows, dashboards, and sandboxed TypeScript business logic directly in the Builder or as portable `.smapp` packages — all backed by real PostgreSQL 17 tables.

## Core Design Principles

1. **Real PostgreSQL Tables, Not EAV:** Every app gets its own PostgreSQL schema (`a_<16hex>`), and every model gets a real table (`m_<16hex>`) with immutable ID-based physical names. Renaming labels or `apiName`s is metadata-only.
2. **Classified Schema Evolution:** Schema changes go through `plan → acknowledge → apply`. Rebuilds never delete user data — removed columns or tables are archived (`z_` / `zm_`).
3. **5-Layer Multi-Company Isolation:** Company-scoped models are isolated by `applyCompanyScope`, a least-privilege `sm_app_user` role, parameterized `set_config`, `FORCE ROW LEVEL SECURITY`, and composite company-scoped foreign keys.
4. **Sandboxed Scripting v2:** Server-authoritative TypeScript executes synchronously inside an isolated QuickJS WASM worker thread with exact `BigInt` `Decimal`, pure UTC `date.*` calendar math, reusable `lib:<name>` libraries, dynamic UI overrides, and allowlisted SSRF-safe `http.fetch`.
5. **Bilingual EN / AR & RTL:** Full English (LTR) and Arabic (RTL, `ar-EG-u-nu-latn`) support with WCAG AA light & dark modes.

## Documentation Map

- **[Getting Started](./getting-started/local-setup.md):** Local development, Docker self-hosting, and monorepo architecture.
- **[Platform Guide](./platform/multi-company-security.md):** Security vault, models & relations, form layouts, launcher, workflows, dashboards, print templates, and integrations.
- **[Scripting v2 Handbook](./scripting/overview.md):** Compiler rules, 11 triggers, `db.*`, `Decimal`, `date.*`, `ui.*`, `secrets.get`, `http.fetch`, and recipes.
- **[.smapp Packaging & Showcase](./smapp/anatomy.md):** Canonical `formatVersion: 1` format, `pnpm smapp:validate`, Ed25519 signing/locking, and the **NovaTech Electronics** 4-app showcase.
- **[AI Skill](./ai-skill.md):** Using the Silver & Moon AI Skill (`skills/silver-and-moon/`) with coding agents.
- **[Changelog](./changelog.md):** Release notes (`v1.0.0` → `v1.5.0`) and docs versioning workflow.
