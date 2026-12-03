# Silver & Moon Developer Course (`v1.0.0`)

Welcome to the official **Silver & Moon Developer Course**. By the end of these 12 hands-on lessons, you will have built, automated, secured, and packaged a complete **Field Service & Repair Desk (`service_desk`)** application on Silver & Moon — without writing a single line of engine code.

---

## What You Will Build: `service_desk` Capstone

```mermaid
flowchart LR
  A["customer_asset<br/>(serial_number, customer, warranty)"] -->|"asset_id (restrict)"| T["service_ticket<br/>(TKT-{YYYY}-0001, 14% VAT, 5-state workflow)"]
  H["technician<br/>(employee_code, specialty, hourly_rate)"] -->|"technician_id (set_null)"| T
  T -->|"before_create / before_update / field_change"| D["Decimal 14% VAT & Totals"]
  T -->|"assign_technician / apply_service_discount"| W["dispatch_wizard & discount_wizard"]
  T -->|"0 8 * * * UTC"| J["sla_overdue_check -> notify.send"]
  T -->|"A4 RTL/LTR"| P["job_sheet_invoice PDF/HTML"]
  T -->|"KPI / Bar / Donut"| B["service_desk_overview Dashboard"]
```

- **Reference Solution:** [solutions/service_desk-1.0.0.smapp](solutions/service_desk-1.0.0.smapp)
- **Developer & SDK Cheat Sheet:** [REFERENCE.md](REFERENCE.md)
- **Automated Capstone Verification:** `pnpm --filter @erp/server exec vitest run test/course.service-desk.test.ts`

---

## Prerequisites & Local Quickstart

- **Node.js** 22 LTS (`.nvmrc`)
- **pnpm** 12+ (`corepack enable pnpm`)
- **Docker** + **Docker Compose** (PostgreSQL 17)

```bash
cp .env.example .env
pnpm install
docker compose up -d --wait
pnpm dev
```

- **Web UI:** `http://localhost:5173`
- **API Health:** `http://localhost:3001/health`
- **Bootstrap first admin user (if needed):**
  ```bash
  pnpm --filter @erp/server admin:create -- --email admin@example.com --name "Admin"
  ```

---

## Syllabus (`01`–`12`)

| #   | Lesson                                                                                          | What You Build & Learn                                                                                                                |
| --- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| 01  | [Architecture & Setup](01-architecture-and-setup.md)                                            | Platform invariants, blank-canvas PostgreSQL architecture, local setup, creating `service_desk`                                       |
| 02  | [Models, Fields & Relations](02-models-fields-and-relations.md)                                 | `customer_asset`, `technician`, `service_ticket`, scopes, `many_to_one`, `softDelete`, safe M2 rebuild plans                          |
| 03  | [Sequences & Declarative Rules](03-sequences-and-declarative-rules.md)                          | Race-safe `TKT-{YYYY}-0001` sequence + `default`, `computed`, `on_change`, `validation`, `ui_condition` rules                         |
| 04  | [Scripting Fundamentals & Decimal](04-scripting-fundamentals-and-decimal.md)                    | QuickJS TypeScript subset, exact `Decimal` math, `before_create` / `before_update`, `abort()`, Monaco dry-run & diffs                 |
| 05  | [Database SDK & Live `field_change`](05-database-sdk-and-live-field-change.md)                  | Synchronous `db.*` SDK + live `field_change` pricing & 14% VAT calculation on `service_ticket`                                        |
| 06  | [Status Workflows & Record History](06-status-workflows-and-record-history.md)                  | 5-state workflow (`new -> assigned -> in_progress -> resolved -> closed` + `cancelled`), `guardExpr`, `lockedStates`, Record History  |
| 07  | [Custom Actions, UI Effects & Wizards](07-custom-actions-ui-effects-and-wizards.md)             | `ui.*` effects, `assign_technician` + `dispatch_wizard`, `apply_service_discount` + `discount_wizard`, `duplicate_ticket`             |
| 08  | [Background Jobs, Schedules & Notifications](08-background-jobs-schedules-and-notifications.md) | `jobs.enqueue`, UTC cron scheduled script (`sla_overdue_check`), `notify.send` & `notify.email`                                       |
| 09  | [Views, Search, CSV & Attachments](09-views-search-csv-and-attachments.md)                      | Kanban & Calendar views, Arabic/English fuzzy search (`?q=` & `Ctrl+K`), CSV `SAVEPOINT` import/export, Attachments                   |
| 10  | [Print Templates, Indexes & Dashboards](10-print-templates-indexes-and-dashboards.md)           | Bilingual EN/AR A4 `job_sheet_invoice` template, composite B-tree index, `service_desk_overview` Dashboard                            |
| 11  | [Permissions, Webhooks, API Keys & OpenAPI](11-permissions-webhooks-api-keys-and-openapi.md)    | Role permission matrix, scoped `smk_` API keys, HMAC-SHA256 Webhooks, generated OpenAPI 3.1.0                                         |
| 12  | [Packaging, Signing, Locking & Licensing](12-packaging-signing-locking-and-licensing.md)        | Exporting `.smapp`, additive upgrades, `package:keygen`, `package:sign --locked --seal-scripts --requires-license`, `package:license` |
