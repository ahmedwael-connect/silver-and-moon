---
id: lunarscript-v4
title: LunarScript v4 Globals & Document Generation
sidebar_position: 9
---

# LunarScript v4 Globals & Document Generation

Silver & Moon **`v2.3.0`** introduces **LunarScript v4** (`M46`–`M47`), adding ergonomic globals for relation traversal, decimal-safe aggregation, chatter/workflow actions, chainable UI feedback, and server-side PDF/Excel generation.

## Relation Helpers

- `rel(fieldApiName)` — Fetch the related record referenced by a `many_to_one` field (returns `null` if unset).
- `lines(fieldApiName, opts?)` — Fetch child rows linked via a `one_to_many` field.
- `relOf(modelRef, record, fieldApiName)` — Traverse a relation on any model/record pair.

## Decimal-Safe `calc.*`

- `calc.sum(rows, field?)`
- `calc.avg(rows, field?)`
- `calc.min(rows, field?)`
- `calc.max(rows, field?)`
- `calc.pct(amount, rate, scale?)`
- `calc.round(value, scale?, mode?)`
- `calc.money(value)`

## Chatter & Workflow Shortcuts

- `chatter.note(body, opts?)` / `chatter.log(modelRef, id, body, opts?)`
- `chatter.activity(summary, opts?)` / `chatter.schedule(modelRef, id, opts)`
- `workflow.go(transitionName)` / `workflow.transition(modelRef, id, transitionName)`

## Chainable `ui.*`

All UI feedback calls return `ui` so you can chain actions cleanly:

```ts
ui.toast("Order confirmed", "success").refresh();
```

## PDF & Excel Generation (`M46`)

- `pdf.render(templateKey, opts?)` — Renders a print template server-side and stores it as a record attachment (`{ attachmentId, fileName, sizeBytes }`).
- `excel.export(modelRef, opts?)` — Generates an `.xlsx` workbook server-side using `exceljs` and returns `{ attachmentId, fileName, sizeBytes, rowCount }`.
