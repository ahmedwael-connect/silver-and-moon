# Odoo-Grade Sales & Contacts Showcase (`showcase/odoo-sales/`)

Two production-ready `formatVersion: 1` `.smapp` packages demonstrating Silver & Moon `v1.5.0` (Scripting v2, M13 tabbed forms, workflows, wizards, print templates, analytics dashboards, and fine-grained RBAC) modeled after Odoo's **Contacts** (`res.partner`) and **Sales** (`sale.order`) applications.

## Packages

1. **`odoo_contacts-1.0.0.smapp`** (_Contacts_)
   - `contact_tag` (`shared`): `name`, `color` (`color` widget)
   - `contact` (`company`): `contact_type` (`company` / `individual`), `parent_id` (self-referencing `many_to_one`), `tag_ids` (`many_to_many`), address & tax fields, `customer_rank` (`prospect` / `customer` / `vip`), `rating`, `credit_limit` (`currency`), `is_active` (`switch`), `internal_notes` (`textarea`), M13 tabbed `formLayout`.

2. **`odoo_sales-1.0.0.smapp`** (_Sales_, depends on `odoo_contacts`)
   - `payment_term` (`shared`), `product` (`company`, `PROD-0001` sequence, computed `margin_pct`), `sales_order` (`company`, `S00001` sequence, `one_to_many` `lines` with `sumColumns`), `sales_order_line` (`company`, computed `price_subtotal`).
   - Scripting v2: `library` `odoo_pricing`, `on_load` + `field_change` on `sales_order` & `sales_order_line`, `before_create` + `before_update` on `sales_order` (totals recalculation + `salesperson` >15% discount & locked-order guards).
   - Workflow (`sales_order.state`): `draft` → `sent` → `sale` → `done` / `cancel`, with manager approval guard on `confirm_order` for >15% discount or >$10,000 orders.
   - Wizards & Actions: `apply_discount_wizard`, `register_payment_wizard`, `duplicate_quotation`.
   - Print Template: `odoo_quotation_pdf`.
   - Dashboard: `sales_pipeline_overview`.

## Quick Start (Clean-Wipe & Seed)

```bash
# Validate packages
pnpm smapp:validate showcase/odoo-sales/*.smapp

# Clean-wipe database and seed Aurora Tech Solutions (idempotent without --reset)
pnpm demo:odoo-sales -- --reset
```

## Demo Accounts (Password: `Aurora!2026`)

| Email                  | Role                   | Access                                                                                    |
| ---------------------- | ---------------------- | ----------------------------------------------------------------------------------------- |
| `admin@aurora.demo`    | `admin`                | Full platform & builder access                                                            |
| `manager@aurora.demo`  | `sales_manager`        | Full CRUD on Contacts & Sales, lock/unlock, payments, >15% discounts                      |
| `sales@aurora.demo`    | `salesperson`          | Contacts R/C/U; Sales Products & Terms R/O, Orders R/C/U (draft/sent only, ≤15% discount) |
| `contacts@aurora.demo` | `contacts_coordinator` | Full CRUD on Contacts only; zero access to Sales                                          |

Company: **`AURORA`** — _Aurora Tech Solutions_.
