# Lesson 02: Models, Fields & Relations

## Learning Objectives

- Model a 3-table domain (`customer_asset`, `technician`, `service_ticket`) using Silver & Moon's 8 field types.
- Configure `many_to_one` relations (`restrict` vs `set_null`), `softDelete`, `displayFieldApiName`, and `defaultColumnApiNames`.
- Evolve a model safely through the M2 Rebuild Planner.

---

## Concept Explanation

In Silver & Moon, every model has a **scope**:

- `company`: Isolated per company (`company_id` enforced by `applyCompanyScope`).
- `shared`: Shared across all companies in the deployment.

All three `service_desk` models use `scope: "company"`. When linking models with `many_to_one`:

- `onDelete: "restrict"` prevents deleting a `customer_asset` that still has tickets referencing it.
- `onDelete: "set_null"` clears `technician_id` on tickets if a `technician` is deleted.

---

## Hands-On Lab: Build the 3 `service_desk` Models

Open **Builder → `service_desk`** and create these three models (`scope: company`):

### 1. `customer_asset` (`Customer Asset`)

| `apiName`         | `label`         | `type`    | `required` | `unique` | `config`                   |
| ----------------- | --------------- | --------- | ---------- | -------- | -------------------------- |
| `serial_number`   | Serial Number   | `text`    | `true`     | `true`   | `{}`                       |
| `model_name`      | Model Name      | `text`    | `true`     | `false`  | `{}`                       |
| `customer_name`   | Customer Name   | `text`    | `true`     | `false`  | `{}`                       |
| `customer_email`  | Customer Email  | `text`    | `false`    | `false`  | `{}`                       |
| `warranty_expiry` | Warranty Expiry | `date`    | `false`    | `false`  | `{}`                       |
| `active`          | Active          | `boolean` | `false`    | `false`  | `{ "defaultValue": true }` |

Model Settings:

- **Display Field:** `serial_number`
- **Default Columns:** `serial_number`, `model_name`, `customer_name`, `warranty_expiry`, `active`
- **Soft Delete:** `true`

### 2. `technician` (`Technician`)

| `apiName`       | `label`       | `type`    | `required` | `unique` | `config`                                                    |
| --------------- | ------------- | --------- | ---------- | -------- | ----------------------------------------------------------- |
| `employee_code` | Employee Code | `text`    | `true`     | `true`   | `{}`                                                        |
| `full_name`     | Full Name     | `text`    | `true`     | `false`  | `{}`                                                        |
| `specialty`     | Specialty     | `select`  | `false`    | `false`  | Options: `electrical`, `mechanical`, `software`, `general`  |
| `hourly_rate`   | Hourly Rate   | `decimal` | `true`     | `false`  | `{ "precision": 12, "scale": 2, "defaultValue": "150.00" }` |
| `available`     | Available     | `boolean` | `false`    | `false`  | `{ "defaultValue": true }`                                  |

Model Settings: `displayFieldApiName: "full_name"`, `softDelete: false`.

### 3. `service_ticket` (`Service Ticket`)

Create `service_ticket` with:

- `ticket_number` (`text`, `required: true`, `unique: true`)
- `title` (`text`, `required: true`)
- `description` (`text`)
- `asset_id` (`many_to_one` -> `service_desk.customer_asset`, `required: true`, `onDelete: "restrict"`)
- `technician_id` (`many_to_one` -> `service_desk.technician`, `required: false`, `onDelete: "set_null"`)
- `priority` (`select`, `required: true`, options: `low`, `medium`, `high`, `urgent`, `defaultValue: "medium"`)
- `status` (`select`, `required: true`, options: `new`, `assigned`, `in_progress`, `resolved`, `closed`, `cancelled`, `defaultValue: "new"`)
- `due_date` (`date`)
- `labor_hours` (`decimal`, `precision: 8, scale: 2, defaultValue: "1.00"`)
- `hourly_rate` (`decimal`, `precision: 12, scale: 2, defaultValue: "0.00"`)
- `parts_cost` (`decimal`, `precision: 12, scale: 2, defaultValue: "0.00"`)
- `discount_pct` (`decimal`, `precision: 5, scale: 2, defaultValue: "0.00"`)
- `discount_reason` (`text`)
- `subtotal`, `vat_amount`, `total_amount` (`decimal`, `precision: 14, scale: 2, defaultValue: "0.00"`)
- `resolution_notes` (`text`)

Model Settings: `displayFieldApiName: "ticket_number"`, `softDelete: true`.

---

## Check Your Work

- Click **Verify** on each model in Builder: all 3 report `clean: true` with `0` discrepancies.
- Open the runtime app and create a test `customer_asset` and `technician`.

---

## Common Pitfalls

- **Decimal precision/scale:** Always set `precision` and `scale` explicitly on currency/rate fields (e.g. `12, 2` or `14, 2`) and pass decimal defaults as strings (`"150.00"`), never JS numbers.
- **Reserved names:** Never name a field `id`, `created_at`, `updated_at`, `created_by`, or `updated_by`.
