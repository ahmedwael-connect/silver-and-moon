# Lesson 09: Views, Search, CSV & Attachments

## Learning Objectives

- Switch between **Table**, **Kanban** (workflow-aware), and **Calendar** views.
- Use Arabic/English fuzzy search (`?q=` and `Ctrl+K` / `Cmd+K` global palette).
- Run transactional `SAVEPOINT` CSV imports/exports and upload record attachments.

---

## Concept Explanation

Silver & Moon ships four productivity tools out of the box for every model:

- **Kanban & Calendar Views:** URL-synced view switcher. Kanban columns map to `status` and respect workflow transitions; Calendar plots `date`/`datetime` fields on a pure UTC month grid.
- **Arabic-Aware Search (`pg_trgm` + `unaccent`):** `sm_normalize_search` normalizes Arabic alef/teh-marbuta/diacritics and Latin accents, powering both `?q=` list filtering and `GET /data/search` (`Ctrl+K`).
- **CSV Import (`SAVEPOINT`):** Dry-run validates every row before commit; row errors roll back cleanly without partial writes.
- **Record Attachments (`_sys_attachments`):** Supports `LocalDiskStorage` or `S3Storage` with MIME/size limits and `MalwareScanner` hooks.

---

## Hands-On Lab: Views, Search, CSV & Attachments

1. **Kanban & Calendar:** Open `service_desk` → `service_ticket` and switch the view toggle to **Kanban** (grouped by `status`) and **Calendar** (plotted by `due_date`).
2. **Global Search:** Press `Ctrl+K` (or `Cmd+K`) and type `Chiller` or `TKT-` to jump directly to a ticket or asset.
3. **CSV Export & Import:**
   - Export `customer_asset` records to UTF-8 BOM CSV.
   - Add a new row (`SN-PUMP-101`, `Booster Pump P101`, `Nile Logistics`) and run **Import CSV → Dry Run → Commit**.
4. **Attachments:** Open a `service_ticket`, attach a diagnostic photo or PDF report in the **Attachments** panel, and verify it downloads cleanly.

---

## Check Your Work

- `Ctrl+K` returns matching `customer_asset` and `service_ticket` records.
- CSV Dry Run reports `0` errors and Commit creates the new `customer_asset`.

---

## Common Pitfalls

- **Decimal/date formatting in CSV:** Keep `date` values in `YYYY-MM-DD` and `decimal` values as plain numeric strings (`200.00`) without currency symbols.
