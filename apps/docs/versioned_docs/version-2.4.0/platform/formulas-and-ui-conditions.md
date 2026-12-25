---
id: formulas-and-ui-conditions
title: Formulas & Conditional UI Rules
sidebar_position: 12
---

# No-Code Formulas & Conditional UI Rules

Introduced in **`M45`**, Silver & Moon `v2.3.0` lets builders declare server-evaluated computed formulas and dynamic form visibility/readonly/required rules directly in field `config` — zero scripting required.

## Formula Fields (`config.formula`)

Any `text`, `number`, `decimal`, or `boolean` field can define `config.formula` using the safe expression engine:

```json
{
  "apiName": "subtotal",
  "type": "decimal",
  "config": {
    "formula": "round(quantity * unit_price, 2)"
  }
}
```

### Properties

- **Topological evaluation:** Formulas referencing other formula fields (e.g. `tax_amount` → `subtotal`, `total` → `subtotal` + `tax_amount`) are evaluated automatically in dependency order.
- **Cycle detection:** Circular dependencies are rejected by both the API validator and `validate-smapp.mjs`.
- **Readonly enforcement:** Formula fields are automatically treated as readonly in forms and cannot be overwritten directly by clients.
- **Function names:** Built-in functions such as `round(value, scale)` are lowercase.

## Conditional UI Rules (`config.uiConditions`)

Use `FilterNode` expressions to control field behavior dynamically based on record values:

```json
{
  "apiName": "tax_registration_number",
  "type": "text",
  "config": {
    "uiConditions": {
      "visibleWhen": { "field": "is_vip", "op": "eq", "value": true },
      "requiredWhen": { "field": "tier", "op": "eq", "value": "enterprise" }
    }
  }
}
```

Supported keys:

| Key            | Effect                                            |
| -------------- | ------------------------------------------------- |
| `visibleWhen`  | Show field only when the filter matches           |
| `readonlyWhen` | Disable editing when the filter matches           |
| `requiredWhen` | Require a value on submit when the filter matches |

Supported operators match `FILTER_OPERATORS`: `eq`, `ne`, `in`, `nin`, `isnull`, `gt`, `gte`, `lt`, `lte`, `contains`, `startswith`, `endswith`.
