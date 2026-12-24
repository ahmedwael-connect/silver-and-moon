---
id: models-and-relations
title: Models, Fields & Relations
sidebar_position: 2
---

# Models, Fields & Relations

Every model in Silver & Moon maps to a real PostgreSQL table in its app's schema (`a_<16hex>.m_<16hex>`).

## Model Scopes

- **`company`:** Includes `company_id` and `FORCE ROW LEVEL SECURITY` (`sm_company_isolation`). Ideal for transactional records (orders, invoices, stock moves, tickets).
- **`shared`:** Global across all companies in the deployment (e.g., currencies, brands, tags). Note: `shared` models cannot hold `many_to_one` foreign keys to `company`-scoped models.

## The 10 Field Types

| Type           | Wire / JSON Value       | Notes                                                                                  |
| -------------- | ----------------------- | -------------------------------------------------------------------------------------- |
| `text`         | `string`                | Blank whitespace-only strings rejected when `required: true`                           |
| `number`       | `number` (safe integer) | Stored as 64-bit integer (`BIGINT`)                                                    |
| `decimal`      | `string` (never float)  | Defaults: `precision: 18, scale: 4`. Always stored and transmitted as strings          |
| `boolean`      | `boolean`               | Stored as `BOOLEAN`                                                                    |
| `date`         | `string` (`YYYY-MM-DD`) | Pure calendar date string, never JS `Date`                                             |
| `datetime`     | `string` (ISO 8601 UTC) | Stored as `TIMESTAMPTZ`                                                                |
| `select`       | `string`                | Validated against `{ value, label }` `options`                                         |
| `many_to_one`  | `string` (UUID)         | Foreign key (`onDelete: "restrict"` or `"set_null"`)                                   |
| `one_to_many`  | Virtual inline array    | Points to a child model's `many_to_one` field; supports atomic nested `POST` / `PATCH` |
| `many_to_many` | `string[]` (UUIDs)      | Backed by a `j_<16hex>` junction table with `FORCE ROW LEVEL SECURITY`                 |

## System Columns

Every model table automatically includes: `id` (UUID), `company_id` (when `scope: "company"`), `created_at`, `updated_at` (`updatedAt` in DTOs), `created_by`, and `updated_by`.

## `one_to_many` Inline Lines & Exact Totals

On parent forms (such as `sales_order` → `sales_order_line`), `one_to_many` fields render as editable inline tables with exact-`Decimal` footer totals and save atomically inside the parent `POST` or `PATCH` transaction.

## Dynamic Relation `domain` & O2M Picker Controls (`M22`)

Relation fields (`many_to_one`, `one_to_many`, `many_to_many`) support a static/dynamic `domain` (`FilterNode`) on `relation.domain` to restrict selectable target records at runtime (e.g. `{ op: "eq", field: "is_active", value: true }`).

For `one_to_many` fields, `relation` also supports:

- `allowLinkExisting` (`boolean`): enable linking existing unattached child records via the O2M picker modal.
- `allowCreateNew` (`boolean`): enable inline/modal creation of new child records.
- `allowReassign` (`boolean`): allow reassigning child records from another parent when linking.
