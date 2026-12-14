---
id: ai-skill
title: Silver & Moon AI Skill
sidebar_position: 5
---

# Silver & Moon AI Skill (`M17` / `v2.0.0`)

Silver & Moon ships an official **AI Agent Skill** in `skills/silver-and-moon/` (installed locally at `~/.gemini/config/skills/silver-and-moon`) so AI coding assistants can author, review, and validate Scripting v2 / Fluent ORM v3 hooks, `.smapp` (`formatVersion: 1 | 2`) packages, and exploded app folders with zero hallucinated APIs.

## What's Inside `skills/silver-and-moon/`

- **`SKILL.md`:** Core platform invariants (`Decimal` strings, pure UTC `date.*`, synchronous QuickJS sandbox, multi-company RLS, topological `.smapp` dependencies, `formatVersion: 2`) and reference routing.
- **`references/scripting-v2.md`:** Complete compiler rules, 11 triggers, `db.*`, `Decimal`, `date.*`, `ui.*`, `secrets.get`, `http.fetch`, `ctx.runtime`, and `settings.get()`.
- **`references/scripting-v3-orm.md`:** Fluent ORM v3 (`env.<app>.<model>`, `env.current.*`, `.where()`, `.include()`, `.upsert()`, `.logNote()`, `.scheduleActivity()`, `.transition()`), `settings.get()`, and M24 compatibility shims.
- **`references/smapp-schema.md`:** Canonical `formatVersion: 1 | 2` `SmappPackageSchema`, `sdkVersion`, `depends`, `menus`, `settingDefinitions`, `activityTypes`, `formLocation`, dynamic `relation.domain`, exploded app folders, all 10 field types, widgets, `formLayout`, rules, workflows, print templates, dashboards, schedules, and permissions.
- **`references/cookbook-pos-and-erp.md`:** Multi-app ERP design patterns, Order-to-Cash `one_to_many` + `many_to_many` topologies, `env.*` rollups, RBAC matrices, and signing checklists.
- **`scripts/validate-smapp.mjs`:** CLI & programmatic `validateSmappFiles(filePaths)` validator wired to `pnpm smapp:validate` supporting `.smapp` files and exploded app folders (`manifest.json` + `scripts/*.ts`).

## Running the Validator

```bash
pnpm smapp:validate starter-apps/*.smapp
pnpm smapp:validate showcase/electronics-store/*.smapp
```
