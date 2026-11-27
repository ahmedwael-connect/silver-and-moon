# Review of M7b — Builder UI for Declarative Rules, Custom Actions & Transient Wizards

- **Reviewed scope:** `T7b.0`–`T7b.5` (working tree / ready to commit on `main`)
- **Previous milestone commit:** `6a39b57` (`M7a`, CI confirmed green)
- **Reviewer:** Antigravity (CTO / Technical Project Manager hat)
- **Date:** 2026-11-27
- **Verdict:** **`accepted pending CI`** (all local gates, `V57`–`V60`, `M25`–`M30`, `pnpm verify:gate` `486/486`, `TZ=Pacific/Auckland` web unit `72/72`, fresh-Postgres E2E `149/149`, and `m7b.automation-builder.spec.ts --repeat-each=2` `12/12` passed cleanly; formally closes when owner confirms GitHub Actions CI is green after push).

---

## 1. Evidence (Commands Run & Results)

1. `pnpm format && pnpm format:check && pnpm typecheck && pnpm lint && pnpm verify:gate && pnpm build` — **PASSED** (`486/486` registered scenario IDs verified; `0` violations; `0` lint errors).
2. `pnpm --filter @erp/shared test && pnpm --filter @erp/server test -- --maxWorkers=2 && TZ=Pacific/Auckland pnpm --filter web test` — **PASSED** (`1` shared in `1` file, `455` server in `62` files, `72` web unit in `16` files).
3. `docker compose down -v && docker compose up -d --wait && SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test --workers=2 --fail-on-flaky-tests` — **PASSED** (`149 passed (4.7m)`, `0` flaky).
4. `SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test e2e/m7b.automation-builder.spec.ts --repeat-each=2 --fail-on-flaky-tests` — **PASSED** (`12 passed (29.4s)`, `0` flaky).

### Totals Reconciliation

| Suite                      |   M7a Baseline | M7b New Scenarios | Expected |       Observed | Status      |
| -------------------------- | -------------: | ----------------: | -------: | -------------: | ----------- |
| Server (`apps/server`)     | 455 (62 files) |                +0 |      455 | 455 (62 files) | Exact match |
| Shared (`packages/shared`) |     1 (1 file) |                +0 |        1 |     1 (1 file) | Exact match |
| Web Unit (`apps/web`)      |  68 (15 files) |  +4 (`V57`–`V60`) |       72 |  72 (16 files) | Exact match |
| Web E2E (`apps/web/e2e`)   | 143 (14 files) |  +6 (`M25`–`M30`) |      149 | 149 (15 files) | Exact match |

---

## 2. Scenarios Verified

- **Web Unit (`apps/web/src/test/m7b.gate.test.tsx`):**
  - `V57`: `validateExpressionLive` validates valid, invalid, and empty expressions via `@erp/shared` `parseExpression`.
  - `V58`: `validateRuleForm` & `buildRulePayload` enforce `RuleKind`-specific requirements (`targetField`, `watchField`, `message`, `uiEffect`).
  - `V59`: `parseRolesInput` & `buildActionPayload` normalize roles, optional expressions, and confirmation fields.
  - `V60`: `draftFieldToWizardField`, `wizardFieldToDraftField`, and `reorderWizardFields` bridge `FieldEditorDialog` cleanly with `WizardField[]`.
- **Web E2E (`apps/web/e2e/m7b.automation-builder.spec.ts`):**
  - `M25`: Model Detail creates, edits, toggles, and deletes a `computed` rule via `ExpressionInput` (live syntax validation + field chip insertion) and verifies runtime calculation on record creation.
  - `M26`: Model Detail creates, edits, toggles, and deletes a custom `form` action linked to an `action` script and verifies runtime execution on the record form.
  - `M27`: Wizards Builder (`/builder/wizards` & `/builder/wizards/:wizardId`) creates a wizard, adds transient fields via `FieldEditorDialog`, reorders with Move up/down, saves (`v2`), and validates Live Modal Preview (`WizardPreviewModal`) without executing scripts.
  - `M28`: Non-admin user receives `403` (`Access denied`) on `/builder/wizards`.
  - `M29`: English (LTR) `@axe-core/playwright` WCAG AA audit (`0` violations) on Model Detail & Wizard Editor.
  - `M30`: Arabic (RTL) `@axe-core/playwright` WCAG AA audit (`0` violations) on Model Detail & Wizard Editor with `dir="ltr"` `ExpressionInput`.
