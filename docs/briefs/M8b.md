# Milestone Brief — M8b: Ed25519 Signed & Locked Paid Apps, Safe Additive Extensions & Offline License Keys

**Status:** In Progress  
**Depends on:** `M8a` (`4ab1934`)  
**Scenario IDs:** `B15`–`B24` (Server integration), `V113`–`V116` (Web unit), `M83`–`M86` (E2E UI & accessibility verification)  
**DB Migration:** `023_signed_locked_packages.ts` (`_sys_app_licenses`, lock & `package_managed` / `sealed` columns)  
**New npm dependencies:** None (zero new dependencies; uses built-in `node:crypto` Ed25519)

---

## 1. Locked Decisions

1. **Zero new npm dependencies (`node:crypto` Ed25519):**
   - Ed25519 key generation, `.smapp` signing/verification, and offline license token signing/verification use Node.js built-in `node:crypto` (`generateKeyPairSync("ed25519")`, `sign(null, ...)`, `verify(null, ...)`).
   - Trusted publisher public keys are configured via `PACKAGE_TRUSTED_PUBLIC_KEYS` (JSON array of `{ keyId, publisher, publicKeyPem }`).
2. **Canonical `.smapp` Signature & Sealed Scripts:**
   - `SmappSignatureSchema`: `{ algorithm: "ed25519", keyId, publisher, signedAt, locked, requiresLicense, signatureBase64 }`.
   - `getSmappSigningPayload(pkg)` returns canonical JSON omitting `signature`.
   - `SmappScriptSchema` supports `sealed?: boolean`, `compiledJs?: string`, and `sourceTs?: string` (non-sealed scripts require `sourceTs`; sealed scripts require `compiledJs`).
   - Sealed scripts redact `sourceTs` as `/* Protected by publisher */` in Builder responses and block version source leaks.
3. **Locked Apps & Safe Additive Customer Extensions (`package_managed`):**
   - `_sys_apps`: `is_locked`, `publisher_key_id`, `publisher_name`, `requires_license`.
   - `package_managed` boolean on `_sys_models`, `_sys_fields`, `_sys_model_indexes`, `_sys_sequences`, `_sys_workflows`, `_sys_rules`, `_sys_scripts`, `_sys_actions`, `_sys_wizards`, `_sys_print_templates`, `_sys_dashboards`, `_sys_scheduled_jobs`.
   - Locked apps block app rename/export and editing/deleting `package_managed = true` items (`403 APP_LOCKED`), while allowing customers to add and manage `package_managed = false` additive extensions (fields, indexes, sequences, rules, scripts, actions, wizards, print templates, dashboards, schedules, workflows on customer models).
   - Locked app upgrades require a valid Ed25519 signature from the same `publisherKeyId` (`403 PACKAGE_PUBLISHER_MISMATCH` otherwise) and preserve all `package_managed = false` customer extensions.
4. **Offline License Keys (`_sys_app_licenses`):**
   - `SmappLicensePayloadSchema`: `{ formatVersion: 1, appApiName, licensee, issuedAt, expiresAt?, maxCompanies? }`.
   - `SmappLicenseTokenSchema`: `{ ...payload, keyId, signatureBase64 }`.
   - Verified offline against `PACKAGE_TRUSTED_PUBLIC_KEYS` (`keyId`), `appApiName` match, `expiresAt`, and `maxCompanies` vs active `_sys_companies` count.
   - Admin routes (`adminPreHandlers`): `GET /meta/packages/licenses`, `PUT /meta/apps/:appId/license`, `DELETE /meta/apps/:appId/license`.
5. **Publisher CLIs (`apps/server/src/cli/`):**
   - `package:keygen`, `package:sign` (`--locked`, `--seal-scripts`, `--requires-license`), `package:license`.

---

## 2. Scenario Matrix (`B15`–`B24`, `V113`–`V116`, `M83`–`M86`)

| ID     | Surface    | Description                                                                                                                                |
| ------ | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `B15`  | Server     | Ed25519 keygen, `.smapp` sign/verify, tampered payload -> `PACKAGE_SIGNATURE_INVALID`, untrusted key -> `PACKAGE_KEY_UNTRUSTED`            |
| `B16`  | Server     | Installing signed locked package sets `is_locked`, `publisher_key_id`, `publisher_name`, `package_managed = true` on vendor items          |
| `B17`  | Server     | Sealed scripts: `sealed = true` stores `compiledJs`, redacts `sourceTs` in Builder & version endpoints, and still executes at runtime      |
| `B18`  | Server     | Locked app rename/export blocked (`403 APP_LOCKED`); editing/deleting `package_managed = true` model/field/rule/script/etc. blocked        |
| `B19`  | Server     | Safe additive customer extensions: adding & editing/deleting `package_managed = false` fields/rules/scripts/actions on locked app succeeds |
| `B20`  | Server     | Locked app upgrade: wrong publisher key -> `PACKAGE_PUBLISHER_MISMATCH`; same publisher valid sig upgrades vendor items & keeps extensions |
| `B21`  | Server     | Offline license enforcement on apply: `requiresLicense: true` blocks without valid license (`PACKAGE_LICENSE_REQUIRED`), succeeds with one |
| `B22`  | Server     | License token validation: invalid signature -> `PACKAGE_LICENSE_INVALID`, expired -> `PACKAGE_LICENSE_EXPIRED`, `maxCompanies` exceeded    |
| `B23`  | Server     | License CRUD routes: `GET /meta/packages/licenses`, `PUT /meta/apps/:appId/license`, `DELETE /meta/apps/:appId/license` & non-admin `403`  |
| `B24`  | Server     | Publisher CLIs (`package:keygen`, `package:sign`, `package:license`) end-to-end execution                                                  |
| `V113` | Web unit   | `@erp/shared` M8b schemas (`SmappSignatureSchema`, `getSmappSigningPayload`, sealed `SmappScriptSchema`, license schemas & error codes)    |
| `V114` | Web unit   | `PackageImportCard`: signature badge (`Verified`/`Invalid`/`Untrusted`), `Locked Paid App` badge, license token input when required        |
| `V115` | Web unit   | `PackageLicensesCard`: list, install/renew, remove offline licenses (`role="region" tabIndex={0}` table)                                   |
| `V116` | Web unit   | Builder lock/sealed badges & read-only guards while keeping additive "+ Add …" controls enabled, plus 100% EN/AR i18n parity               |
| `M83`  | E2E        | Admin uploads a signed locked `.smapp` package, verifies `Verified` & `Locked Paid App` badges, enters license token, and installs app     |
| `M84`  | E2E        | Admin inspects locked app in Builder: vendor items show Locked/Protected & read-only, while additive customer field/rule creation works    |
| `M85`  | E2E        | Admin manages offline license on `/builder/packages` (`PackageLicensesCard`: view, renew, remove)                                          |
| `M86`  | E2E (a11y) | `@axe-core/playwright` WCAG AA passes on `/builder/packages` & locked app Builder pages in EN LTR & AR RTL                                 |
