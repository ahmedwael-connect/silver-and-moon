# NovaTech Electronics — Full Showcase ERP (`v1.5.0`)

A multi-company, role-gated Electronics Store ERP built entirely with **Silver & Moon** metadata packages (`.smapp`), **Scripting v2**, **Workflows**, **Saved Views**, **Dashboards**, and **Print Templates** — zero engine edits.

## Quick Start

```bash
# Seed (idempotent — safe to re-run)
pnpm demo:electronics

# Full clean rebuild of showcase data
pnpm demo:electronics -- --reset
```

## Demo Accounts (Password: `NovaTech!2026`)

| Name              | Email                     | Role              | Accessible Apps & Capabilities                                                                                                                                    |
| ----------------- | ------------------------- | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Tarek Mansour** | `ceo@novatech.demo`       | `admin`           | All 4 apps, Builder, Admin, both companies (`RETAIL` & `ONLINE`)                                                                                                  |
| **Nadia Hassan**  | `manager@novatech.demo`   | `sales_manager`   | Catalog (R/C/U), Sales (full CRUD + approve/reject/invoice/cancel + Record Payment), Service (R); no Inventory, no Builder                                        |
| **Omar Adel**     | `sales@novatech.demo`     | `sales_rep`       | Catalog (read-only), Sales (`customer` R/C/U, `sales_order` & lines R/C/U in `draft` + `submit_for_approval`; blocked from approving or editing submitted orders) |
| **Karim Fathy**   | `warehouse@novatech.demo` | `warehouse_clerk` | Catalog (read + stock qty update via `confirm_stock_move`), Inventory (full CRUD + `confirm_stock_move`); no Sales, no Service                                    |
| **Lina Samir**    | `tech@novatech.demo`      | `service_tech`    | Catalog (read-only), Service (full CRUD + RMA workflow transitions); no Inventory, no Sales in app launcher                                                       |

## Companies

- **`RETAIL`** — _NovaTech Retail (Cairo Flagship)_
- **`ONLINE`** — _NovaTech Online (Alexandria Fulfillment)_

All transactional models (`product`, `customer`, `sales_order`, `sales_order_line`, `warehouse`, `stock_move`, `repair_ticket`) are company-scoped and isolated via Postgres `FORCE ROW LEVEL SECURITY`. `brand` and `tag` are `shared` across both companies.

## Guided Walkthrough

1. **Multi-App Launcher & Catalog (`ceo@novatech.demo`)**: Open the circular app launcher to see all 4 custom-icon apps (`Catalog & Brands`, `Warehouse & Stock`, `Sales & POS`, `Warranty & Repairs`). Open a `product` to inspect the tabbed M13 `formLayout`, `margin_pct` computed rule, and `many_to_many` tags.
2. **Sales Rep Draft & Submit (`sales@novatech.demo`)**: Open **Sales & POS → Sales Orders** (loads `"My Draft Orders"` saved view). Create a draft order with `sales_order_line` items (unit price auto-populates from `electro_catalog.product`), click **Submit for Approval**, and verify you can no longer edit the submitted order.
3. **Sales Manager Approval & Payment (`manager@novatech.demo`)**: Open **Sales & POS → Sales Orders** (loads `"Pending Approvals"` saved view). Approve the order, issue the **NovaTech USD Tax Invoice**, and click **Record Payment** (`record_payment_wizard`) to record a USD payment and trigger an in-app notification.
4. **Warehouse Stock Confirmation (`warehouse@novatech.demo`)**: Open **Warehouse & Stock → Stock Moves**, open a `draft` receipt (`STK-*`), and run **Confirm Stock Move** to lock the move as `done` and atomically increment `electro_catalog.product.stock_qty`.
5. **Service Bench & Strict RBAC (`tech@novatech.demo`)**: Confirm the app launcher shows only **Catalog & Brands** and **Warranty & Repairs** (no Sales, no Inventory). Open `"High Priority Repairs"` and advance an RMA ticket through `intake → diagnosing → repairing → ready → delivered`.
6. **Multi-Company Isolation**: Switch between `RETAIL` and `ONLINE` in the top bar and confirm each branch has independent stock, orders, warehouses, and repair tickets while sharing `brand` and `tag`.
