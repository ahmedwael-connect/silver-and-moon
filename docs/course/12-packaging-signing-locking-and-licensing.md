# Lesson 12: Packaging, Signing, Locking & Licensing

## Learning Objectives

- Export `service_desk-1.0.0.smapp` and perform safe additive upgrades (`1.0.0 → 1.1.0`).
- Sign, lock, and seal scripts with Ed25519 (`package:keygen`, `package:sign`).
- Issue offline license keys (`package:license`) and verify `403 APP_LOCKED` + `/* Protected by publisher */` redaction + additive customer field extensions.

---

## Concept Explanation

Silver & Moon separates **open-source core** (AGPL-3.0) from **commercial pre-built apps**:

- **`.smapp` Package:** Deterministic canonical JSON (`canonicalizeSmappJson`) containing models, sequences, workflows, rules, scripts, actions, wizards, print templates, dashboards, schedules, and optional permissions.
- **Additive Upgrades:** Importing `1.1.0` over `1.0.0` runs through the M2 planner, adding new fields/rules/scripts without losing customer data.
- **Ed25519 Signing & Locking:**
  - `--locked`: Prevents renaming, exporting, archiving vendor models, or editing `package_managed: true` items (`403 APP_LOCKED`). Customers can still add their own additive fields/rules/scripts!
  - `--seal-scripts`: Strips `sourceTs` (redacted to `/* Protected by publisher */` in Builder) and ships pre-compiled `compiledJs`.
  - `--requires-license`: Requires an offline Ed25519-signed license token (`_sys_app_licenses`) with optional `expiresAt` and `maxCompanies`.

---

## Hands-On Lab: Export, Sign, Lock & License `service_desk`

1. **Export `service_desk-1.0.0.smapp`:**
   In **Builder → Packages** (`/builder/packages`), click **Export** on `service_desk` (or compare your file against [solutions/service_desk-1.0.0.smapp](solutions/service_desk-1.0.0.smapp)).

2. **Generate Publisher Ed25519 Keys:**

   ```bash
   pnpm --filter @erp/server package:keygen -- --out-dir ./keys
   ```

   Add the public key JSON to `PACKAGE_TRUSTED_PUBLIC_KEYS` in `.env` (with `keyId`, `publisher`, `publicKeyPem`).

3. **Sign, Lock & Seal Scripts:**

   ```bash
   pnpm --filter @erp/server package:sign -- \
     --in docs/course/solutions/service_desk-1.0.0.smapp \
     --out /tmp/service_desk-1.0.0.signed.smapp \
     --key-id pub_xxxxxxxxxxxx \
     --publisher "Silver & Moon Commercial" \
     --private-key ./keys/pub_xxxxxxxxxxxx.priv.pem \
     --locked --seal-scripts --requires-license
   ```

4. **Issue an Offline License Token:**

   ```bash
   pnpm --filter @erp/server package:license -- \
     --app service_desk \
     --licensee "Apex Field Services" \
     --key-id pub_xxxxxxxxxxxx \
     --private-key ./keys/pub_xxxxxxxxxxxx.priv.pem \
     --max-companies 5 \
     --out /tmp/service_desk-license.json
   ```

5. **Install & Verify:**
   Upload `/tmp/service_desk-1.0.0.signed.smapp` + `/tmp/service_desk-license.json` in `/builder/packages`:
   - Signature status: `verified`, License status: `valid`.
   - Opening a vendor script in `/builder/scripts` shows `/* Protected by publisher */`.
   - Exporting or renaming the app returns `403 APP_LOCKED`.
   - Adding a new customer field `custom_po_ref` via the Model Builder succeeds!

---

## Check Your Work

Run the full automated capstone verification suite:

```bash
pnpm --filter @erp/server exec vitest run test/course.service-desk.test.ts
```

All 7 capstone tests pass end-to-end against PostgreSQL 17.

---

## Common Pitfalls

- **Key custody:** Never commit `*.priv.pem` to git. Only `publicKeyPem` goes into `PACKAGE_TRUSTED_PUBLIC_KEYS`.
- **Publisher field in `PACKAGE_TRUSTED_PUBLIC_KEYS`:** Each entry must include `keyId`, `publisher`, and `publicKeyPem`.
