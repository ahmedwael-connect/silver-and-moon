---
id: electronics-showcase
title: NovaTech Electronics Showcase
sidebar_position: 4
---

# NovaTech Electronics — Full Showcase ERP (`M18`)

**NovaTech Electronics** (`showcase/electronics-store/`) is a complete multi-company, role-gated Electronics Store ERP built 100% with `.smapp` packages, Scripting v2, workflows, wizards, print templates, saved views, and dashboards — with zero engine modifications.

## Quick Start

```bash
# Seed (idempotent — safe to re-run)
pnpm demo:electronics

# Full clean rebuild of showcase data
pnpm demo:electronics -- --reset
```

## The 4 Connected `.smapp` Packages

Installed in topological dependency order:

1. **`electro_catalog` (`Catalog & Brands`):** `brand` (`shared`), `tag` (`shared`), `product` (`company`) with `SKU-0001` sequence, `many_to_one` (`brand_id`), `many_to_many` (`tag_ids`), computed `margin_pct`, `stock_qty` progress widget, and tabbed M13 `formLayout`.
2. **`electro_inventory` (`Warehouse & Stock`):** `warehouse` (`company`), `stock_move` (`company`) with `STK-0001` sequence, `done`-locking workflow, and `confirm_stock_move` transition script atomically updating `electro_catalog.product.stock_qty` via `db.update` + `notify.send`.
3. **`electro_sales` (`Sales & POS`):** `customer` (`company`), `sales_order` (`company`), `sales_order_line` (`company`) with `SO-{YYYY}-0001` sequence, Scripting v2 `library` `pricing_lib`, `on_load` & `field_change` (`date.addDays`, `ui.setOptions`, `ui.setFieldProps`), `before_create` & `before_update` (`db.getLines`), 5-transition approval workflow, `record_payment_wizard`, `novatech_tax_invoice` print template, and `sales_executive_overview` dashboard.
4. **`electro_service` (`Warranty & Repairs`):** `repair_ticket` (`company`) with `RMA-0001` sequence, 4-transition repair workflow (`intake → diagnosing → repairing → ready → delivered`), and `service_bench_overview` dashboard.

## Demo Accounts (Password: `NovaTech!2026`)

| Name              | Email                     | Role              | Scope                                                                      |
| ----------------- | ------------------------- | ----------------- | -------------------------------------------------------------------------- |
| **Tarek Mansour** | `ceo@novatech.demo`       | `admin`           | All 4 apps, Builder, Admin, both companies (`RETAIL` & `ONLINE`)           |
| **Nadia Hassan**  | `manager@novatech.demo`   | `sales_manager`   | Catalog (R/C/U), Sales (full CRUD + approve/invoice/payment), Service (R)  |
| **Omar Adel**     | `sales@novatech.demo`     | `sales_rep`       | Catalog (R), Sales (draft orders & submit; blocked from approving/editing) |
| **Karim Fathy**   | `warehouse@novatech.demo` | `warehouse_clerk` | Catalog (R + stock update), Inventory (full CRUD + confirm moves)          |
| **Lina Samir**    | `tech@novatech.demo`      | `service_tech`    | Catalog (R), Service (full CRUD + RMA transitions)                         |

## Companies & Saved Views

- **`RETAIL`** — _NovaTech Retail (Cairo Flagship)_
- **`ONLINE`** — _NovaTech Online (Alexandria Fulfillment)_
- **Saved Views:** `"Pending Approvals"`, `"My Draft Orders"`, and `"High Priority Repairs"`.
