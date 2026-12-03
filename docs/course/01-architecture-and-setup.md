# Lesson 01: Platform Architecture & Local Setup

## Learning Objectives

- Understand Silver & Moon's **blank-canvas, real-PostgreSQL-table** architecture.
- Know the core invariants that keep customer apps safe, multi-company isolated, and upgradeable.
- Start the local development stack and create the `service_desk` app.

---

## Concept Explanation

Most low-code platforms store custom fields in an Entity-Attribute-Value (EAV) table, which makes SQL indexing, foreign keys, and reporting slow. **Silver & Moon** takes a different approach:

1. **Real PostgreSQL tables:** Every app you create gets its own PostgreSQL schema (`a_<16 hex>`), every model gets a real table (`m_<16 hex>`), and every field gets a real column (`f_<16 hex>`).
2. **Immutable IDs:** Physical names come from permanent 16-character hex IDs assigned at creation, so renaming an app, model, or field in the Builder is **metadata-only** — zero data migration needed.
3. **Plan → Acknowledge → Apply:** Schema changes never run raw DDL directly. You inspect a dry-run plan (`planHash`), acknowledge any destructive/conversion steps, and apply atomically. Dropped items are archived (`z_` / `zm_`), never deleted.
4. **Multi-company isolation:** Every `company`-scoped model includes a `company_id` column enforced by `applyCompanyScope` in the data engine.

---

## Hands-On Lab: Start Locally & Create `service_desk`

1. **Start PostgreSQL and the dev servers:**

   ```bash
   cp .env.example .env
   pnpm install
   docker compose up -d --wait
   pnpm dev
   ```

   Verify `http://localhost:3001/health` returns `{"status":"ok","db":"up","version":"1.0.0"}` and `http://localhost:5173` loads.

2. **Bootstrap an admin user (if your DB is fresh):**

   ```bash
   pnpm --filter @erp/server admin:create -- --email admin@example.com --name "Admin"
   ```

   Sign in at `http://localhost:5173/login`.

3. **Create a Company (if none exists):**
   Open **Settings → Companies** (`/settings/companies`) and create company **`APEX`** (`Apex Field Services`). Select `APEX` in the top-bar company switcher.

4. **Create the `service_desk` App:**
   Open **Builder** (`/builder`) → **New App**:
   - **API Name:** `service_desk`
   - **Label:** `Service Desk`
     Click **Create App**.

---

## Check Your Work

- `service_desk` appears in **Builder → Apps**.
- Opening `/builder/apps/service_desk` shows `0` models and an empty schema ready for Lesson 02.

---

## Common Pitfalls

- **API Name format:** `apiName` must match `^[a-z][a-z0-9_]{0,39}$` (lowercase letters, digits, underscores, starting with a letter).
- **No active company:** Company-scoped records require an active company in the URL (`/c/:companyCode/...`) or `X-Company-Id` header.
