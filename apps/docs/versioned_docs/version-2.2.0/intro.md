---
id: intro
title: Introduction to Silver & Moon
sidebar_position: 1
---

# Welcome to Silver & Moon (`v2.2.0`)

**Silver & Moon** is an open-source, self-hosted, blank-canvas metadata-driven ERP platform. Instead of shipping hard-coded ERP modules in the engine, users design apps, models, fields, relations, workflows, dashboards, and sandboxed TypeScript business logic directly in the Builder or as portable `.smapp` packages — all backed by real PostgreSQL 17 tables.

## Core Design Principles

1. **Real PostgreSQL Tables, Not EAV:** Every app gets its own PostgreSQL schema (`a_<16hex>`), and every model gets a real table (`m_<16hex>`) with immutable ID-based physical names. Renaming labels or `apiName`s is metadata-only.
2. **Classified Schema Evolution:** Schema changes go through `plan → acknowledge → apply`. Rebuilds never delete user data — removed columns or tables are archived (`z_` / `zm_`).
3. **5-Layer Multi-Company Isolation & Record Rules:** Company-scoped models are isolated by `applyCompanyScope`, least-privilege `sm_app_user`, parameterized `set_config`, `FORCE ROW LEVEL SECURITY`, composite foreign keys, row-level record rules (`ir.rule`), and field-level permissions (`M32`).
4. **Lunar Workbench UI/UX (`v2.2.0`):** `IBM Plex` typography, unified `ListOmnibar`, direct-edit Form Sheet, Smart Stat Buttons, first-class `image`/`file` fields, modern widgets (`currency`, `percentage`, `rating`, colored `pills`/`badge`), composite `displayTemplate`, 2D Pivot, spreadsheet Edit Grid, Visual Form Studio, Visual Workflow Pipeline Editor, and native Excel (`.xlsx`) import/export (`M33`–`M39`).
5. **Sandboxed Scripting v2 & Fluent ORM v3:** Server-authoritative TypeScript executes synchronously inside an isolated QuickJS WASM worker thread with `env.<app>.<model>` Fluent ORM v3, `settings.get()`, exact `BigInt` `Decimal`, pure UTC `date.*` calendar math, reusable `lib:<name>` libraries, dynamic UI overrides, and allowlisted SSRF-safe `http.fetch`.
6. **Bilingual EN / AR & RTL:** Full English (LTR) and Arabic (RTL, `ar-EG-u-nu-latn`) support with WCAG AA light & dark modes.

## Documentation Map

- **[Getting Started](./getting-started/local-setup.md):** Local development, Docker self-hosting, and monorepo architecture.
- **[Platform Guide](./platform/multi-company-security.md):** Security vault, models, dynamic `domain` relations, form layouts, launcher, workflows, dashboards, Developer Mode & Chatter (`M20`), Menus & App Settings (`M21`), App Gallery & Multi-DB Manager (`M25`–`M26`), and **[Lunar Workbench `v2.2.0` (`M32`–`M39`)](./platform/lunar-workbench-v22.md)**.
- **[Scripting v2 & ORM v3 Handbook](./scripting/overview.md):** Compiler rules, 11 triggers, `env.*` Fluent ORM v3 (`M23`), `settings.get()`, `db.*`, `Decimal`, `date.*`, `ui.*`, `secrets.get`, `http.fetch`, Zero-Rewrite Version Compatibility (`M24`), and recipes.
- **[.smapp Packaging & Showcase](./smapp/anatomy.md):** Canonical `formatVersion: 1 | 2` format (including `savedViews`, `displayTemplate`, `statButtons`, `image`/`file`), exploded app folders, `pnpm smapp:validate`, Ed25519 signing/locking, and the **NovaTech Electronics** showcase.
- **[AI Skill](./ai-skill.md):** Using the Silver & Moon AI Skill (`skills/silver-and-moon/`) with coding agents.
- **[Changelog](./changelog.md):** Release notes (`v1.0.0` → `v2.2.0`) and docs versioning workflow.
