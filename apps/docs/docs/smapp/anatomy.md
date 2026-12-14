---
id: anatomy
title: .smapp Package Anatomy
sidebar_position: 1
---

# `.smapp` Package Anatomy (`formatVersion: 1 | 2`)

A `.smapp` file (or exploded app folder) is a canonical JSON package (`SmappPackageSchema`) that captures an entire Silver & Moon application — models, fields, relations (including dynamic `domain`), layouts, sequences, workflows, rules, scripts, actions (`formLocation`), `activityTypes`, `menus`, `settingDefinitions`, wizards, print templates, dashboards, schedules, and RBAC permissions.

## Top-Level Structure

```json
{
  "formatVersion": 2,
  "manifest": {
    "apiName": "electro_sales",
    "label": "Sales & POS",
    "version": "2.0.0",
    "sdkVersion": "2.0",
    "minPlatformVersion": "2.0.0",
    "category": "Sales",
    "description": "Order-to-cash sales orders, invoicing, and payments",
    "author": "Silver & Moon",
    "exportedAt": "2026-12-14T00:00:00.000Z",
    "iconConfig": {
      "kind": "preset",
      "icon": "ShoppingCart",
      "color": "#ffffff",
      "bgColor": "#1e295b"
    },
    "depends": ["electro_catalog"],
    "dependencies": [{ "appApiName": "electro_catalog", "modelApiNames": ["product"] }]
  },
  "models": [],
  "sequences": [],
  "workflows": [],
  "rules": [],
  "scripts": [],
  "actions": [],
  "activityTypes": [],
  "wizards": [],
  "printTemplates": [],
  "dashboards": [],
  "schedules": [],
  "permissions": [],
  "menus": [],
  "settingDefinitions": []
}
```

## Exploded App Folders (`M25`)

Apps can also be stored as Git-friendly folders (`manifest.json` + `scripts/*.ts`) for discovery by the **App Gallery** (`/builder/gallery`) and `pnpm smapp:validate`:

- `manifest.json`: flat manifest (`{ apiName, label, version, sdkVersion, depends, models, ... }`) or full `.smapp` JSON.
- `scripts/*.ts`: TypeScript files with optional `// @trigger <trigger>` and `// @model <modelApiName>` headers.

## Naming & Canonicalization Rules

- **`ApiNameSchema`:** `/^[a-z][a-z0-9_]{0,39}$/` (lowercase letter followed by `[a-z0-9_]`, max 40 characters).
- **Reserved field names:** `id`, `created_at`, `updated_at`, `created_by`, `updated_by` (plus `company_id` on `company`-scoped models).
- **Canonical JSON:** `canonicalizeSmappJson` sorts all object keys alphabetically so diffs and Ed25519 signatures are deterministic.
- **Topological Dependencies:** List cross-app model dependencies in `manifest.dependencies`. Installers and `pnpm smapp:validate` resolve dependencies in topological order before installing dependents.
