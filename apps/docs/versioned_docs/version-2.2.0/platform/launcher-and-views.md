---
id: launcher-and-views
title: Launcher, Views & Bulk Actions
sidebar_position: 4
---

# App Launcher, Views & Bulk Actions

## Circular App Launcher & Icon Studio (`M14`)

Inside `/c/:companyCode`, Silver & Moon uses a full-width shell with:

- **Circular App Launcher:** Concentric radial grid of installed apps, respecting `prefers-reduced-motion` and RTL layouts.
- **App Icon Studio (`iconConfig`):** Choose from preset Lucide icons (`ShoppingCart`, `Warehouse`, `Wrench`, `Calculator`, `Users`, etc.) with custom foreground/background colors, or upload PNG/WebP/JPEG icons (magic-byte validated, max 256 KiB).
- **Top Sub-Menu Bar:** Horizontal navigation across a selected app's models and dashboards.

## View Modes: Table, Kanban & Calendar (`M7.5i`)

Every model list supports URL-synced switching between:

- **Table View:** Sortable columns, filter AST builder, search (`?q=`), column picker, and CSV import/export.
- **Kanban View:** Grouped by a `select` or workflow state field, with keyboard-accessible transitions.
- **Calendar View:** Pure UTC month grid driven by a `date` or `datetime` field.

## Bulk List Actions & Saved Views (`M15`)

- **Bulk Actions (`POST /data/:app/:model/bulk`):** Select up to `200` (`MAX_BULK_IDS`) rows to `update`, `archive`, `restore`, `delete`, or run a custom `action` inside a single all-or-nothing `withCompanyDbContext` transaction. Any failure rolls back 100% of the batch and reports `{ failedRecordId, failedIndex, reason }`.
- **Saved Views (`/data/:app/:model/views`):** Save filters, sort order, columns, and view mode as `personal`, `role` (admin-managed), or `company` (admin-managed) views. Default view resolution follows **`personal > role > company`** precedence when opening a bare list route, while explicit URL query parameters always override.
