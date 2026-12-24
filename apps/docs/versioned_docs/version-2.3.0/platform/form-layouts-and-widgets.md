---
id: form-layouts-and-widgets
title: Form Layouts & Widgets
sidebar_position: 3
---

# Form Layout Engine & Field Widgets

Silver & Moon `v1.5.0` includes a rich Form Layout Engine (`M13`) configurable in the Builder (`FormLayoutBuilderCard`) or directly in `.smapp` `settings.formLayout`.

## `formLayout` Structure

A model's `formLayout` organizes fields into three areas:

1. **`headerFields`:** Pinned summary fields at the top of the form (e.g., `order_number`, `status`).
2. **`sections`:** Collapsible field groups (`{ id, title, collapsed, columns?, fields }`).
3. **`tabs`:** Tabbed pages (`{ id, title, fields }`) for complex records like Products or Invoices.

Any fields not explicitly placed in `headerFields`, `sections`, or `tabs` appear automatically in an **"Other fields"** fallback section so no field is ever stranded.

## Field Widgets & Display Styles

All 14+ field widgets are validated against `WIDGETS_BY_FIELD_TYPE`:

- **Text widgets:** `text`, `textarea`, `richtext` (XSS-sanitized server-side via `sanitizeRichTextHtml`), `email`, `phone`, `url`, `color`
- **Numeric & Boolean widgets:** `number`, `decimal`, `currency`, `percentage`, `progress`, `checkbox`, `toggle`
- **Choice & Date widgets:** `select`, `radio`, `badge`, `date`, `datetime`
- **Relation widgets:** `many_to_one` (with `RelationQuickCreateModal`), `one_to_many` (inline table), `many_to_many` (multi-select chips)

Fields also support `FieldDisplayStyleSchema` (`colSpan`, `badgeTone`, `placeholder`, `helpText`) and **"Save & New"** rapid data entry.
