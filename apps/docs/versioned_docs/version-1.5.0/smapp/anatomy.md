---
id: anatomy
title: .smapp Package Anatomy
sidebar_position: 1
---

# `.smapp` Package Anatomy (`formatVersion: 1`)

A `.smapp` file is a canonical JSON package (`SmappPackageSchema`) that captures an entire Silver & Moon application — models, fields, relations, layouts, sequences, workflows, rules, scripts, actions, wizards, print templates, dashboards, schedules, and RBAC permissions.

## Top-Level Structure

```json
{
  "formatVersion": 1,
  "manifest": {
    "apiName": "electro_sales",
    "label": "Sales & POS",
    "version": "1.0.0",
    "description": "Order-to-cash sales orders, invoicing, and payments",
    "author": "Silver & Moon",
    "exportedAt": "2026-12-08T00:00:00.000Z",
    "iconConfig": {
      "kind": "preset",
      "icon": "ShoppingCart",
      "color": "#ffffff",
      "bgColor": "#1e295b"
    },
    "dependencies": [{ "appApiName": "electro_catalog", "modelApiNames": ["product"] }]
  },
  "models": [],
  "sequences": [],
  "workflows": [],
  "rules": [],
  "scripts": [],
  "actions": [],
  "wizards": [],
  "printTemplates": [],
  "dashboards": [],
  "schedules": [],
  "permissions": []
}
```

## Naming & Canonicalization Rules

- **`ApiNameSchema`:** `/^[a-z][a-z0-9_]{0,39}$/` (lowercase letter followed by `[a-z0-9_]`, max 40 characters).
- **Reserved field names:** `id`, `created_at`, `updated_at`, `created_by`, `updated_by` (plus `company_id` on `company`-scoped models).
- **Canonical JSON:** `canonicalizeSmappJson` sorts all object keys alphabetically so diffs and Ed25519 signatures are deterministic.
- **Topological Dependencies:** List cross-app model dependencies in `manifest.dependencies`. Installers and `pnpm smapp:validate` resolve dependencies in topological order before installing dependents.
