---
id: smart-buttons-and-multi-workflows
title: Smart Buttons & Multi-Track Workflows
sidebar_position: 13
---

# Rich Smart Buttons & Multi-Track Workflows (`v2.4.0`)

Silver & Moon `v2.4.0` expands Form Header intelligence with rich aggregate **Smart Stat Buttons** (`M50`) and independent **multi-track statusbar-only workflows** (`M51`).

## Rich Smart Stat Buttons (`M50`)

Models declare declarative `settings.statButtons` overrides that compute live aggregates directly in Postgres:

- **`metric`**: `"count"` (default), `"sum"`, `"avg"`, `"min"`, or `"max"`.
- **`metricField`**: Required target numeric/decimal column when using `"sum"`, `"avg"`, `"min"`, or `"max"`.
- **`metricFormat`**: Optional display format (`"integer"`, `"decimal"`, `"currency"`, `"percent"`).
- **`accent`**: Visual accent token (`"default"`, `"primary"`, `"emerald"`, `"amber"`, `"rose"`, `"violet"`).
- **`domain`**: Optional `FilterNode` AST narrowing counted/aggregated records (for example `{ "field": "status", "op": "ne", "value": "cancelled" }`).
- **`visibleWhen`**: Optional `FilterNode` AST evaluated against the current parent record.
- **`hideWhenZero`**: Suppress the button when the computed value is `0`.
- **`openSingleDirectly`**: Navigate straight to the record form when exactly one matching record exists.

```json
{
  "appApiName": "sales",
  "modelApiName": "sales_order",
  "filterFieldApiName": "product_id",
  "label": "Active Orders",
  "icon": "shopping-cart",
  "metric": "sum",
  "metricField": "total",
  "metricFormat": "currency",
  "accent": "emerald",
  "domain": { "field": "status", "op": "ne", "value": "cancelled" }
}
```

## Multi-Track Statusbar-Only Workflows (`M51`)

A single model can now host multiple independent workflows keyed by `(modelApiName, fieldApiName)` — for example, a primary `status` commercial lifecycle alongside a secondary `delivery_status` fulfillment track.

Set `showInForm: false` on a workflow definition to render it exclusively in the form header statusbar without duplicating the raw `select` input inside the form body:

```json
{
  "modelApiName": "sales_order",
  "fieldApiName": "delivery_status",
  "initialState": "pending",
  "lockedStates": ["delivered"],
  "showInForm": false,
  "enabled": true,
  "transitions": [
    {
      "name": "pack_order",
      "label": "Pack Order",
      "fromStates": ["pending"],
      "toState": "packed"
    },
    {
      "name": "ship_order",
      "label": "Ship Order",
      "fromStates": ["packed"],
      "toState": "shipped"
    },
    {
      "name": "deliver_order",
      "label": "Mark Delivered",
      "fromStates": ["shipped"],
      "toState": "delivered"
    }
  ]
}
```

The `validate-smapp.mjs` CLI checks for duplicate `(modelApiName, fieldApiName)` workflows, unknown target models, and invalid `showInForm` types.
