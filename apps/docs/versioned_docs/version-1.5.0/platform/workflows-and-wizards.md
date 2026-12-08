---
id: workflows-and-wizards
title: Rules, Workflows & Wizards
sidebar_position: 5
---

# Declarative Rules, Workflows & Wizards

## Declarative Expression Rules (`M5c` / `M7b`)

For the common 80% of business logic, use declarative rules (`packages/shared/src/expression.ts`, max `2000` chars, max AST depth `20`) evaluated with exact `Decimal` math:

| Kind           | Purpose                                                                    |
| -------------- | -------------------------------------------------------------------------- |
| `default`      | Sets initial value on create when omitted/null                             |
| `computed`     | Topologically sorted computed field (cycles rejected at save time)         |
| `on_change`    | Updates `targetField` when `watchField` changes (optional `conditionExpr`) |
| `validation`   | Rejects save with `400` and `message` if `expression` evaluates falsy      |
| `ui_condition` | Dynamically sets `hidden` or `readonly` on `targetField`                   |

Supported functions include `round(val, scale?)`, `abs(val)`, `min(...)`, `max(...)`, `coalesce(...)`, `isEmpty(val)`, `concat(...)`, `lower(str)`, `upper(str)`, and `len(str)`.

## Status Workflows (`M7.5c`)

Workflows attach a state machine to a `select` field:

- **Locked States (`lockedStates`):** Prevent direct `PATCH` edits (returning `409 WORKFLOW_STATE_PROTECTED`), forcing changes through explicit transitions.
- **Transitions:** Define `fromState`, `toState`, `allowedRoles`, optional `guardExpr`, optional `confirmTitle`/`confirmMessage`, and optional `scriptName` executed transactionally during the transition.

## Custom Actions & Transient Wizards (`M6a` / `M6b`)

- **Record Actions (`_sys_actions`):** Toolbar buttons that execute server-side `action` scripts and return UI effects (`ui.toast`, `ui.navigate`, `ui.refresh`, `ui.highlightField`, `ui.confirm`, `ui.openWizard`).
- **Transient Wizards (`_sys_wizards`):** Modal forms with typed fields and validation that submit directly to an `action` script without creating a database table for the modal itself.
