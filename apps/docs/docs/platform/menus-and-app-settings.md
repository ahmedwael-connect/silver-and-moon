---
sidebar_position: 8
title: Menus & App Settings
---

# App Menus & App Settings (`M21`)

Silver & Moon `v2.0.0` allows each app to define structured **Top/Sidebar Navigation Menus** and **Company-Scoped App Settings**.

## App Menus (`menus`)

Apps can organize navigation into hierarchical groups, models, dashboards, and external/internal URLs using `SmappMenuNodeSchema`:

| `kind`      | Target Field    | Description                                  |
| ----------- | --------------- | -------------------------------------------- |
| `group`     | —               | Collapsible menu group (`parentKey: null`).  |
| `model`     | `modelApiName`  | Opens the model's list/kanban/calendar view. |
| `dashboard` | `dashboardName` | Opens a configured analytics dashboard.      |
| `url`       | `targetUrl`     | Opens an internal route or external URL.     |

Each node supports `key`, `parentKey`, `label`, `labelAr` (Arabic translation), `icon`, and `sequence`.

## App Settings (`settingDefinitions` & `settings.get()`)

Apps can declare typed configuration settings (`settingDefinitions`) that administrators edit in the UI per company:

- Supported `fieldType` values: `"text"`, `"number"`, `"decimal"`, `"boolean"`, `"select"`.
- Each definition includes `key`, `label`, `labelAr?`, `description?`, `options?`, `defaultValue?`, `groupName?`, `modelApiName?` (optional model-specific setting), and `sequence`.

### Reading Settings in Scripts

Use the synchronous `settings` global inside any QuickJS script:

```ts
const taxRate = settings.get("default_tax_rate") ?? "0.14";
const prefix = settings.get("number_prefix", "sales_order");
```

`settings.get(key, modelSlug?)` returns the active company's override if configured, or falls back to `defaultValue`.
