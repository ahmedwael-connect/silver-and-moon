# 04 — Milestones, Scenario Registry & Roadmap (`v1.1+`)

## 1. Milestone History (`M0`–`M10` + Developer Course)

| Milestone | Commit    | Key Deliverables                                                                              |
| --------- | --------- | --------------------------------------------------------------------------------------------- |
| `M0`      | `aa33923` | Monorepo skeleton, Fastify + Kysely + PG, healthcheck, CI, Playwright smoke                   |
| `M1`      | `1d3961d` | Metadata catalog (`002`), ID-based physical names, pure DDL planner, drift verifier           |
| `M2`      | `e632e55` | Desired-state diff, classified rebuild planner, conversions, preflight, archive-only drops    |
| `M3`      | `b530363` | Generic Data API (`/data/:app/:model`), filter AST, sort, paging, expand, permissions (`004`) |
| `M3.5`    | `625aeea` | Real auth (`005`), scrypt passwords, opaque sessions, CSRF, throttling, `admin:create` CLI    |
| `M3.6`    | `6da5d37` | Multi-company (`006`), `X-Company-Id`, `applyCompanyScope`, auth hardening                    |
| `M4.1`    | `2d6ab88` | Frontend foundation, `/catalog`, login, company switcher, app shell, axe-core E2E             |
| `M4.2`    | `6550d70` | Record list views, shared filter contract, URL state, column chooser                          |
| `M4.3`    | `b2070f7` | Record forms, shared validators, `If-Match` concurrency, all 8 field widgets                  |
| `M4.4a`   | `f16165b` | Builder UI Part 1: apps, create-model wizard, field editor, verify, plan-review               |
| `M4.4b`   | `85ff5e7` | Builder UI Part 2: edit structure, conversions, backfill remedies, two-admin rebase           |
| `M4.4c`   | `78e42fd` | Model settings (`007`): explicit `displayFieldId` and `defaultColumnIds`                      |
| `M4.5a`   | `f986a9b` | Admin screens Part 1: shared PG test harness, users, companies, members drawer                |
| `M4.5b`   | `84b81dc` | Admin screens Part 2: roles & permission matrix, effective access, change/security logs       |
| `M4.5c`   | `0210d18` | Arabic (`ar.json`), `erp:lang` switcher, `ar-EG-u-nu-latn` formatting, full-app RTL QA        |
| `M4.6`    | `654ea71` | Self-hosting package: `Dockerfile`, `Caddyfile`, prod compose, backup/restore, AGPL-3.0       |
| `M5a`     | `684104f` | QuickJS WASM sandbox, `BigInt` `Decimal`, `008_scripting.ts`, `/meta/scripts`                 |
| `M5b`     | `64290d7` | Data Engine `db` SDK (`get/getMany/query/create/update/delete`), `ScriptDispatcher` hooks     |
| `M5c`     | `b3a955d` | Declarative rules engine (`009`), expression AST, live form UI conditions                     |
| `M6a`     | `41b70eb` | UI Effect Protocol (`toast/navigate/refresh/highlightField/confirm`), `_sys_actions` (`010`)  |
| `M6b`     | `a0eed90` | Transient wizard modals (`011`), `openWizard`, read-only `field_change` events                |
| `M7a`     | `6a39b57` | Offline-capable Monaco Script Editor (`/builder/scripts`), live `.d.ts` typegen, dry-run      |
| `M7b`     | `cdb4640` | Builder UI for rules, custom actions, and transient wizards (`/builder/wizards`)              |
| `M7.5a`   | `2d17c68` | Persistent field `defaultValue`, blank-required-text guard, race-safe sequences (`012`)       |
| `M7.5b`   | `569a0fd` | Record History & Soft Delete Archive/Restore (`013`)                                          |
| `M7.5c`   | `269a82f` | Status Workflows (`014`), guards, locked states, transition actions                           |
| `M7.5d`   | `bdfc149` | Transactional outbox, background jobs & scheduled scripts (`015`), UTC cron                   |
| `M7.5e`   | `6f28dda` | In-app notifications inbox (`016`) & transactional outbox SMTP email (`nodemailer`)           |
| `M7.5f`   | `e6f4994` | Record attachments (`017`), `LocalDiskStorage` & `S3Storage`, security limits                 |
| `M7.5g`   | `b6f0dff` | Print templates (`018`), Mustache renderer, headless Chromium PDF (Arabic RTL)                |
| `M7.5h`   | `ef583bc` | Streaming CSV export (UTF-8 BOM) & atomic `SAVEPOINT` dry-run/commit CSV import               |
| `M7.5i`   | `1f1882a` | Workflow-aware Kanban board & timezone-safe Calendar month views                              |
| `M7.5j`   | `e70673f` | Arabic-aware full-text & fuzzy search (`019`, `pg_trgm` + `unaccent`), `Cmd/Ctrl+K`           |
| `M7.5k`   | `7095d74` | User-defined indexes (`020`), aggregates/group-by API, accessible SVG dashboards              |
| `M7.5l`   | `f82851c` | Scoped `smk_` API keys (`021`), HMAC webhooks with SSRF guard, OpenAPI 3.1.0                  |
| `M8a`     | `4ab1934` | Canonical `.smapp` packaging (`022`), dry-run planner, additive M2 upgrades                   |
| `M8b`     | `b57f879` | Ed25519 signed & locked paid apps (`023`), additive extensions, offline licenses              |
| `M9a`     | `2a9d937` | Official Starter Apps Part 1 (`contacts`, `sales`) & 1-Click Starter Gallery                  |
| `M9b`     | `034608a` | Official Starter Apps Part 2 (`inventory`, `accounting`) & topological gallery ordering       |
| `M10`     | `475e2a4` | `v1.0.0` security headers, `/me/sessions*`, `/me/password`, WCAG AA Dark Mode, `/account`     |
| Course    | `a5e6576` | 12-lesson Developer Course, `REFERENCE.md`, verified `service_desk-1.0.0.smapp` (`+7` tests)  |

**Current Verified Totals (`a5e6576`):** `760/760` registered scenarios; `594 + 7` server tests, `1` shared test, `140` web unit tests, `217` Playwright E2E tests.

---

## 2. Scenario ID Prefix Registry (Never Reuse an ID)

Always register new IDs in `scripts/verify-gate.mjs` and `docs/PROJECT_MEMORY.md` when authoring a new brief:

| Prefix | Domain                                            | Current Range | Next Available ID |
| ------ | ------------------------------------------------- | ------------- | ----------------- |
| `S`    | Rebuild engine                                    | `S01`–`S34`   | **`S35`**         |
| `D`    | Data API                                          | `D01`–`D106`  | **`D107`**        |
| `A`    | Authentication                                    | `A01`–`A30`   | **`A31`**         |
| `C`    | Multi-company                                     | `C01`–`C40`   | **`C41`**         |
| `H`    | Auth hardening                                    | `H01`–`H05`   | **`H06`**         |
| `K`    | Runtime catalog                                   | `K01`–`K11`   | **`K12`**         |
| `W`    | Web unit                                          | `W01`–`W10`   | **`W11`**         |
| `E`    | End-to-end                                        | `E01`–`E13`   | **`E14`**         |
| `X`    | Guards & regressions                              | `X01`–`X03`   | **`X04`**         |
| `V`    | Pure web logic                                    | `V01`–`V128`  | **`V129`**        |
| `I`    | Arabic & RTL E2E                                  | `I01`–`I08`   | **`I09`**         |
| `L`    | List views E2E                                    | `L01`–`L15`   | **`L16`**         |
| `R`    | `If-Match` concurrency                            | `R01`–`R06`   | **`R07`**         |
| `F`    | Forms E2E                                         | `F01`–`F19`   | **`F20`**         |
| `B`    | Builder & Packaging backend                       | `B01`–`B40`   | **`B41`**         |
| `G`    | Builder E2E                                       | `G01`–`G20`   | **`G21`**         |
| `P`    | Security defaults                                 | `P01`–`P07`   | **`P08`**         |
| `N`    | Plan contracts                                    | `N01`–`N04`   | **`N05`**         |
| `J`    | Evolving models E2E                               | `J01`–`J18`   | **`J19`**         |
| `Y`    | Model settings server                             | `Y01`–`Y08`   | **`Y09`**         |
| `Q`    | Model settings E2E                                | `Q01`–`Q10`   | **`Q11`**         |
| `U`    | Admin server                                      | `U01`–`U20`   | **`U21`**         |
| `Z`    | Admin E2E                                         | `Z01`–`Z28`   | **`Z29`**         |
| `O`    | Operations & self-hosting                         | `O01`–`O12`   | **`O13`**         |
| `T`    | Scripting, rules, jobs & notifications            | `T01`–`T67`   | **`T68`**         |
| `M`    | UI effects, views, dashboards, packages & M10 E2E | `M01`–`M98`   | **`M99`**         |

---

## 3. Open Founder Questions

Revisit with the owner before starting related milestones:

1. **Egyptian Tax Authority (ETA) e-invoicing / e-receipt** integration requirements (for Egypt-targeted Sales/Accounting).
2. **First pilot customers / real workflows** to validate `v1.1+` priorities.
3. **Name & trademark check** for "Silver & Moon" and commercial legal review of dual-licensing terms.
4. **Paid app catalog, pricing & Ed25519 signing key custody** (before distributing commercial `.smapp` packages).

---

## 4. Prioritized `v1.1+` Roadmap Candidates (from `docs/deferred.md`)

1. **Purchasing (and HR) Starter Apps:** Canonical `.smapp` packages (`purchasing-1.0.0.smapp`, `hr-1.0.0.smapp`) integrating with `contacts`, `inventory`, and `accounting`.
2. **TOTP 2FA & Email Password-Reset Flows:** Multi-factor authentication, password-reset / invitation emails (building on `M7.5e` outbox SMTP), and optional SSO/OIDC.
3. **Form Layout Sections/Tabs & Multi-Line Text Widgets:** Builder-configured form sections/tabs, multi-line textarea / rich text / toggle-vs-radio widgets, "Save and new", and inline create in relation picker.
4. **PostgreSQL Row-Level Security (RLS):** Database-level `company_id` enforcement + composite foreign keys `(company_id, target_id)` as defense-in-depth behind `applyCompanyScope`.
5. **Bulk List Actions & Saved Views:** Multi-row selection, bulk update/delete/archive, and per-user/per-role saved filter views.
6. **Arabic Translation of `docs/course/`:** Full Arabic edition of the 12-lesson Developer Course and `REFERENCE.md` for Egyptian/MENA developers.
