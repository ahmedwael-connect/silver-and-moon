---
id: ai-skill
title: Silver & Moon AI Skill
sidebar_position: 5
---

# Silver & Moon AI Skill (`M17`)

Silver & Moon ships an official **AI Agent Skill** in `skills/silver-and-moon/` (installed locally at `~/.gemini/config/skills/silver-and-moon`) so AI coding assistants can author, review, and validate Scripting v2 hooks and `.smapp` packages with zero hallucinated APIs.

## What's Inside `skills/silver-and-moon/`

- **`SKILL.md`:** Core platform invariants (`Decimal` strings, pure UTC `date.*`, synchronous QuickJS sandbox, multi-company RLS, topological `.smapp` dependencies) and reference routing.
- **`references/scripting-v2.md`:** Complete compiler rules, 11 triggers, `db.*`, `Decimal`, `date.*`, `ui.*`, `secrets.get`, `http.fetch`, and recipes.
- **`references/smapp-schema.md`:** Canonical `formatVersion: 1` `SmappPackageSchema`, `iconConfig`, all 10 field types, 24 widgets, `FieldDisplayStyleSchema`, `formLayout`, rules, workflows, print templates, dashboards, schedules, and permissions.
- **`references/cookbook-pos-and-erp.md`:** Multi-app ERP design patterns, Order-to-Cash `one_to_many` + `many_to_many` topologies, RBAC matrices, and signing checklists.
- **`scripts/validate-smapp.mjs`:** CLI & programmatic `validateSmappFiles(filePaths)` validator wired to `pnpm smapp:validate`.

## Running the Validator

```bash
pnpm smapp:validate starter-apps/*.smapp
pnpm smapp:validate showcase/electronics-store/*.smapp
```
