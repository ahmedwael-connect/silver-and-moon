---
id: o2m-rollups-and-app-dashboards
title: O2M Rollup Formulas & App Dashboards
sidebar_position: 14
---

# O2M Rollup Formulas & App-Scoped Dashboards (`v2.4.0`)

Silver & Moon `v2.4.0` enables live parent-child rollups inside no-code `config.formula` expressions (`M52`) and lets every app designate an app-scoped default dashboard (`M53`).

## Cross-Line O2M Rollup Formulas (`M52`)

When a model defines a `one_to_many` field (such as `order_lines` pointing to `sales_order_line`), numeric and decimal formula fields on the parent model can aggregate child lines with:

- `countLines(order_lines)`
- `sumLines(order_lines, line_total)`
- `avgLines(order_lines, line_total)`
- `minLines(order_lines, line_total)`
- `maxLines(order_lines, line_total)`

```json
{
  "apiName": "lines_total",
  "label": "Lines Total",
  "type": "decimal",
  "config": {
    "currencyCode": "EGP",
    "precision": 14,
    "scale": 2,
    "widget": "currency",
    "formula": "sumLines(order_lines, line_total)"
  }
}
```

`validateModelFormulas` verifies that every rollup call targets an existing `one_to_many` field on the same model and keeps the formula dependency graph acyclic. Rollup updates propagate automatically when child records change.

## App-Scoped Default Dashboards (`M53`)

Apps can declare `manifest.defaultDashboardName` in `.smapp` formatVersion `2` packages referencing any dashboard in `dashboards[]`:

```json
{
  "manifest": {
    "apiName": "sales",
    "version": "2.4.0",
    "minPlatformVersion": "2.4.0",
    "defaultDashboardName": "sales_overview"
  }
}
```

Opening the app routes directly to the configured dashboard with live KPI, bar, and donut widgets scoped to the active company.
