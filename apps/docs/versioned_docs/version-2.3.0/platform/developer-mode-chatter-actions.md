---
sidebar_position: 7
title: Developer Mode, Chatter & Actions
---

# Developer Mode, Chatter & Action Menus (`M20`)

Silver & Moon `v2.0.0` introduces **Developer Mode**, a cleaner **Record Form Action Bar** with a `...` More Menu (`formLocation`), and a **Right-Edge Collapsible Chatter & Activities** panel.

## Developer Mode

- Toggle **Developer Mode** from the user/header menu (persisted per session).
- When active, technical metadata (field `apiName`, physical column/table names, script triggers, and compatibility details) is surfaced in non-intrusive tooltips and collapsible **"Technical details"** panels.

## Action Bar & `...` More Menu (`formLocation`)

Custom actions (`_sys_actions`) on a record form support `formLocation`:

- `"bar"` (default): renders directly in the primary action bar.
- `"menu"`: places secondary or destructive actions inside the clean `...` dropdown menu on the form header, keeping the primary bar uncluttered.
- `"both"`: renders in both the primary bar and the `...` menu.

In `.smapp` packages (`SmappActionSchema`):

```json
{
  "modelApiName": "sales_order",
  "scriptName": "archive_order",
  "name": "archive_order",
  "label": "Archive Order",
  "placement": "form",
  "formLocation": "menu",
  "variant": "secondary"
}
```

## Collapsible Chatter & Activities

Every record form includes a right-edge collapsible **Chatter** drawer (`lg:grid-cols` split) with:

- **Messages & Internal Notes:** Post notes from the UI or programmatically via `env.<app>.<model>.logNote(id, body)`.
- **Scheduled Activities (`activityTypes`):** Schedule follow-up tasks (Call, Email, Meeting, To-Do, or app-defined `activityTypes`) with due dates, assignees, and completion tracking, or schedule from scripts via `env.<app>.<model>.scheduleActivity(id, input)`.
- **Audit History:** View field-level diffs and workflow transitions alongside conversation history.
