# Lesson 03: Sequences & Declarative Rules

## Learning Objectives

- Create a race-safe yearly sequence (`TKT-{YYYY}-0001`).
- Use all 5 declarative rule kinds (`default`, `computed`, `on_change`, `validation`, `ui_condition`) without writing scripts.

---

## Concept Explanation

About 80% of ERP form logic is declarative: default values, simple formulas, cross-field clearing, range checks, and hiding/locking fields. Silver & Moon evaluates declarative rules using a safe, side-effect-free **Expression AST** (`packages/shared/src/expression.ts`) with exact `Decimal` math and automatic topological sorting.

For human-readable document numbers (`TKT-2026-0001`), **Sequences** use an atomic PostgreSQL counter (`_sys_sequence_counters`) so concurrent requests never generate duplicate numbers.

---

## Hands-On Lab: Sequence & Rules on `service_ticket`

### 1. Create the `ticket_number` Sequence

In **Builder → `service_desk` → Sequences → New Sequence**:

- **Name:** `ticket_number`
- **Label:** `Ticket Number`
- **Prefix:** `TKT-{YYYY}-`
- **Padding:** `4`
- **Step:** `1`
- **Start Value:** `1`
- **Reset Period:** `yearly`

### 2. Add the 7 Declarative Rules on `service_ticket`

In **Builder → `service_desk` → `service_ticket` → Rules**:

| `name`                        | `kind`         | Target / Watch                                                 | `expression`                                                                                                                        | Extra                                                       |
| ----------------------------- | -------------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `default_priority`            | `default`      | `targetField: "priority"`                                      | `'medium'`                                                                                                                          | —                                                           |
| `default_status`              | `default`      | `targetField: "status"`                                        | `'new'`                                                                                                                             | —                                                           |
| `compute_subtotal`            | `computed`     | `targetField: "subtotal"`                                      | `round((coalesce(labor_hours, 0) * coalesce(hourly_rate, 0) + coalesce(parts_cost, 0)) * (1 - coalesce(discount_pct, 0) / 100), 2)` | —                                                           |
| `clear_discount_reason`       | `on_change`    | `watchField: "discount_pct"`, `targetField: "discount_reason"` | `''`                                                                                                                                | `conditionExpr: "coalesce(discount_pct, 0) == 0"`           |
| `validate_discount_max`       | `validation`   | —                                                              | `coalesce(discount_pct, 0) >= 0 && coalesce(discount_pct, 0) <= 50`                                                                 | `message: "Discount percentage must be between 0% and 50%"` |
| `ui_hide_resolution_when_new` | `ui_condition` | `targetField: "resolution_notes"`                              | `status == 'new'                                                                                                                    |                                                             | status == 'assigned'` | `uiEffect: "hidden"` |
| `ui_readonly_ticket_number`   | `ui_condition` | `targetField: "ticket_number"`                                 | `true`                                                                                                                              | `uiEffect: "readonly"`                                      |

---

## Check Your Work

- Open a new `service_ticket` form in the runtime UI:
  - `priority` defaults to `medium`, `status` defaults to `new`.
  - `ticket_number` is read-only and `resolution_notes` is hidden.
  - Entering `discount_pct = 60` triggers the validation error `"Discount percentage must be between 0% and 50%"`.

---

## Common Pitfalls

- **Circular `computed` rules:** `topologicalSortRules` rejects cycles with `RuleCycleError` — a `computed` rule cannot reference its own `targetField`.
- **String quotes:** String literals in expressions use `'...'` or `"..."`. Field names are bare lowercase identifiers (`discount_pct`).
