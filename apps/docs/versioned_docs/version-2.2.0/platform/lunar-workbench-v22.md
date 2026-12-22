---
id: lunar-workbench-v22
title: Lunar Workbench (v2.2.0)
sidebar_position: 10
---

# Lunar Workbench (`v2.2.0` — `M32`–`M39`)

Silver & Moon `v2.2.0` introduces the **Lunar Workbench** UI/UX overhaul, fine-grained security rules, relational intelligence, visual Builder studios, native Excel (`.xlsx`) I/O, and packaged shared saved views.

## Row-Level Record Rules & Field-Level Permissions (`M32`)

- **Record Rules (`ir.rule`):** Administrators define `FilterNode` domain policies per model (optionally scoped to a role) controlling read, update, and delete visibility in both the Data API and QuickJS scripts. Rules export and import cleanly inside `.smapp` `recordRules`.
- **Field-Level Permissions:** Each field supports optional `readableRoles` and `writableRoles` arrays so sensitive fields (e.g., cost, margin, tax ID) are masked or read-only for unauthorized roles.

## Lunar Workbench Design System & Workspace (`M33`)

- **Typography & Tokens:** `IBM Plex Sans`, `IBM Plex Sans Arabic`, and `IBM Plex Mono` paired with lunar-mist surfaces and Lunar Indigo accents across light and dark modes.
- **Home Workspace:** `GET /me/activities` powers the personal "My Workspace" strip alongside launcher labels and instant app filtering.
- **`ListOmnibar` & Direct-Edit Form Sheet:** Unified search, filters, saved views, density switcher, keyboard shortcuts, direct-edit Form Sheet with record pager, docked persistent Chatter, and grouped `Cmd/Ctrl+K` Command Palette.

## Smart Stat Buttons, `image`/`file` Fields & Modern Widgets (`M34`)

- **Smart Stat Buttons (`statButtons`):** Forms automatically display linked child-record counters (e.g., Contacts on Account, Orders on Product, Payments on Invoice). Override label, icon, visibility, or order in `model.settings.statButtons`.
- **First-Class `image` & `file` Fields:** Backed by migration `035_field_attachments.ts`. `image` supports `shape: "square" | "circle"` and MIME/size limits; `file` supports document upload/preview/download directly inside record fields.
- **Modern Widgets & Colored Select Options:**
  - `decimal` / `number`: `currency` (with ISO 4217 `currencyCode`), `percentage`, `rating`, `progress`
  - `select`: `pills`, `badge`, `radio` with option colors (`default`, `success`, `warning`, `info`, `destructive`, `secondary`)
  - `boolean`: `switch`
  - `text`: `email`, `phone`, `url`, `color`, `textarea`, `richtext`

## Relational Intelligence, Group-By Subtotals, 2D Pivot & Split Preview (`M35`)

- **Composite `displayTemplate`:** Define human-readable record titles such as `{order_number} — {title}` or `{sku} — {name}` in `model.settings.displayTemplate`.
- **1-Hop Dot-Path Filters & Print Templates:** Filter list views and saved views across related `many_to_one` fields (e.g., `customer_id.name`) and render 1-hop related attributes inside Mustache print templates (`{{customer_id.full_name}}`, `{{account_id.name}}`).
- **Group-By Subtotals, 2D Pivot & Split Preview:** Aggregate subtotals directly inside grouped lists, explore multidimensional metrics in the 2D Pivot matrix, and inspect records side-by-side in Split Preview.

## Kanban, Calendar Overhaul & Spreadsheet Edit Grid (`M36`)

- Refreshed Kanban cards and pure-UTC Calendar grid synced with URL state and saved views.
- Inline **Spreadsheet Edit Grid** for rapid batch editing with keyboard navigation.

## Visual Form Studio & Visual Workflow Pipeline Editor (`M37`)

- **Visual Form Studio:** Configure `headerFields`, collapsible `sections`, `tabs`, and per-field `displayStyle` (`width: "half" | "full"`, `height: "compact" | "normal" | "tall"`, `fontSize: "normal" | "large" | "hero"`).
- **Visual Workflow Pipeline Editor:** Visually design state pipelines, transitions, role gates, `guardExpr` conditions, and confirmation prompts.

## Native Excel (`.xlsx`) Import/Export (`M38`)

- Powered by `exceljs` for native `.xlsx` workbook export and import.
- Interactive column-mapping wizard with dry-run validation preview and **upsert-by-key** support to update existing records or create new ones in a single pass.

## Packaged Shared `savedViews` & `v2.2.0` Starter Apps (`M39`)

- `.smapp` `formatVersion: 2` supports an optional `savedViews` array (`{ modelApiName, name, label?, isDefault?, config }`).
- **Exporter:** Exports shared (`scope === "company"`) saved views for the app's models, excluding personal and role-specific views.
- **Applier:** Upserts packaged shared saved views idempotently into `_sys_saved_views` on install/upgrade without modifying or deleting personal user views.
- All 4 official starter apps are upgraded to `2.2.0`:
  - `starter-apps/contacts-2.2.0.smapp`
  - `starter-apps/sales-2.2.0.smapp`
  - `starter-apps/inventory-2.2.0.smapp`
  - `starter-apps/accounting-2.2.0.smapp`
