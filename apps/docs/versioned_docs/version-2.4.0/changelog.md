---
id: changelog
title: Changelog & Versioning
sidebar_position: 6
---

# Changelog & Documentation Versioning

## Release `2.4.0` (2026-12-25) — "Smart Buttons, Rollups, Dashboards & Custom Views"

### Highlights (`M50`–`M56`)

- **Rich Smart Stat Buttons (`M50`):** Declarative `settings.statButtons` now support `metric` (`count`, `sum`, `avg`, `min`, `max`), `metricField`, `metricFormat`, `accent`, `domain`, `visibleWhen`, `hideWhenZero`, and `openSingleDirectly`.
- **Multi-Track Statusbar-Only Workflows (`M51`):** Multiple independent workflows per model keyed by `(modelApiName, fieldApiName)` with `showInForm: false` so statusbars drive transitions without duplicating raw select inputs.
- **Cross-Line O2M Rollup Formulas (`M52`):** `countLines`, `sumLines`, `avgLines`, `minLines`, and `maxLines` rollup functions inside `config.formula` validated against `one_to_many` relations with automatic dependency propagation.
- **App-Scoped Default Dashboards (`M53`):** `manifest.defaultDashboardName` routes apps straight to an executive dashboard declared in `dashboards[]`.
- **Sandboxed Custom Views (`M54`–`M55`):** Full-screen and embedded `customViews[]` compiled cleanly and executed in a hardened iframe sandbox powered by the typed `window.sm` bridge (showcased with `pos_terminal` in `sales-2.4.0.smapp`).
- **Official `starter-apps/` v2.4 Upgrade, Docs Snapshot & AI Skill Sync (`M56`):** All 4 official starter apps upgraded to `2.4.0` with full v2.4 showcase in `sales-2.4.0.smapp`; `validate-smapp.mjs` extended for `customViews`, `defaultDashboardName`, multi-track workflows, and rich `statButtons`; `2.4.0` Docusaurus snapshot; and byte-for-byte AI skill sync.

---

## Release `2.3.0` (2026-12-24) — "Builder Studio & LunarScript v4"

### Highlights (`M40`–`M49`)

- **Pinned App Dock Defaults (`M40`):** Support `manifest.iconConfig.pinned` on preset and uploaded app icons so curated starter apps pin to the dock by default.
- **Audit Stabilization (`M41`):** Deep dot-path print template interpolation (`{{record.customer_id.full_name}}`), Gallery `installed_state = "installed"` FK verification, and explicit `VALIDATION_ERROR` wizard aborts on missing dependencies.
- **Split-Screen Builder Studio (`M42`):** Dual-pane model/field/layout/script editing workspace with live preview and instant validation feedback.
- **Guided O2M Wizard & Readonly Sequences (`M43`):** One-step parent-child (`many_to_one` + `one_to_many`) relation wizard and readonly auto-sequence fields (`config.sequenceReadonly`).
- **Interactive ER Diagram (`M44`):** Visual schema relationship graph inside Builder Studio.
- **No-Code Formulas & Conditional UI Rules (`M45`):** Server-evaluated `config.formula` expressions with topological ordering and cycle detection, plus dynamic `config.uiConditions` (`visibleWhen`, `readonlyWhen`, `requiredWhen`).
- **Server-Side PDF & Excel in Scripts (`M46`):** `pdf.render(templateKey, opts?)` and `excel.export(modelRef, opts?)` script SDK calls producing record attachments.
- **LunarScript v4 Ergonomic Globals (`M47`):** First-class `rel()`, `lines()`, `relOf()`, decimal-safe `calc.*`, `chatter.*`, `workflow.*`, and chainable `ui.*` APIs.
- **Visual Script Studio & Debugger (`M48`):** Side-by-side Monaco authoring, live type-checking, dry-run execution, and trace logs.
- **Official `starter-apps/` v2.3 Upgrade, Docs Snapshot & AI Skill Sync (`M49`):** All 4 official starter apps upgraded to `2.3.0` showcasing pinned dock defaults, readonly sequences, formulas, `uiConditions`, and LunarScript v4; `validate-smapp.mjs` extended for v2.3 features; `2.3.0` Docusaurus snapshot; and byte-for-byte AI skill sync.

---

## Release `2.2.0` (2026-12-22) — "Lunar Workbench"

### Highlights (`M32`–`M39`)

- **Row-Level Record Rules & Field-Level Permissions (`M32`):** Odoo-style `ir.rule` domain policies (`_sys_record_rules`) evaluated server-side across Data API and scripts, plus per-field `readableRoles` / `writableRoles` enforcement.
- **"Lunar Workbench" Design System (`M33`):** `IBM Plex` EN/AR/Mono typography, lunar-mist & Lunar Indigo tokens, semantic badges, Home "My Workspace" strip with `GET /me/activities`, unified `ListOmnibar` with density toggle and keyboard shortcuts, direct-edit Form Sheet with record pager and docked persistent Chatter, and grouped `Cmd/Ctrl+K` Command Palette.
- **Smart Stat Buttons, `image`/`file` Fields & Modern Widgets (`M34`):** Automatic relational Smart Stat Buttons with declarative `settings.statButtons` overrides, first-class `image` (`square`/`circle`) and `file` field types (`035_field_attachments.ts`), and modern widgets (`currency` with ISO 4217 `currencyCode`, `percentage`, `rating`, `switch`, colored `pills` & `badge` select options).
- **Relational Intelligence, Group-By Subtotals, 2D Pivot & Split Preview (`M35`):** Composite `displayTemplate` labels (`{code} — {name}`), 1-hop dot-path filters and print template expressions (`{{customer_id.name}}`), Group-By list subtotals, 2D Pivot analytics matrix, and split-pane record preview.
- **Modern Kanban & Calendar Overhaul + Spreadsheet Edit Grid (`M36`):** Refreshed Kanban cards and Calendar grid, plus inline spreadsheet-style Edit Grid mode with keyboard navigation and batch saving.
- **Visual Form Studio & Visual Workflow Pipeline Editor (`M37`):** Interactive visual Form Studio for sections, tabs, header fields, and `displayStyle` (`width`, `height`, `fontSize`), alongside a visual Workflow Pipeline Editor for states, transitions, guards, and roles.
- **Native Excel (`.xlsx`) Import/Export (`M38`):** Full `.xlsx` export and import powered by `exceljs`, interactive column-mapping wizard, dry-run validation preview, and upsert-by-key support.
- **Official `starter-apps/` v2.2 Upgrade, Packaged Shared Saved Views & Docs (`M39`):** `.smapp` `formatVersion: 2` now supports packaged shared `savedViews` (exported from `scope = "company"`, upserted idempotently without touching personal/role views), all 4 official starter apps upgraded to `2.2.0` (`contacts`, `sales`, `inventory`, `accounting`), `validate-smapp.mjs` extended for v2.2 fields/widgets/`displayTemplate`/`statButtons`/`savedViews`, `2.2.0` Docusaurus snapshot, and AI skill sync.

---

## Release `2.0.0` (2026-12-14)

### Highlights (`M20`–`M27`)

- **Developer Mode, `...` Action Menu & Collapsible Chatter (`M20`):** Session Developer Mode toggle, `formLocation: "button" | "more_menu"` for record actions, right-edge collapsible Chatter drawer, and app-defined `activityTypes`.
- **App Menus & App Settings (`M21`):** Hierarchical `menus` (`group`, `model`, `dashboard`, `url`) with EN/AR labels, company-scoped `settingDefinitions` (`text`, `number`, `decimal`, `boolean`, `select`), and synchronous `settings.get(key, modelSlug?)` in QuickJS scripts.
- **Dynamic Relation `domain` & O2M Picker Controls (`M22`):** `FilterNode` domain filtering on `many_to_one`, `one_to_many`, and `many_to_many` relations plus `allowLinkExisting`, `allowCreateNew`, and `allowReassign` on `one_to_many` fields.
- **Fluent ORM v3 (`M23`):** Frozen `env.<app>.<model>` / `env.current.<model>` / `env.model(name)` query builder with `.where()`, `.orWhere()`, batched `.include()`, `.orderBy()`, `.limit()`, `.offset()`, `.select()`, `.all()`, `.first()`, `.find()`, `.findMany()`, `.count()`, `.exists()`, `.sum()`, `.avg()`, `.min()`, `.max()`, `.updateWhere()`, `.upsert()`, `.logNote()`, `.scheduleActivity()`, and `.transition()`.
- **Zero-Rewrite Version Compatibility Engine (`M24`):** `formatVersion: 2` `.smapp` support alongside `formatVersion: 1` auto-migration, `sdkVersion` (`"1.0" | "1.5" | "2.0"`), `minPlatformVersion`, `ctx.runtime`, `"1.0"`/`"1.5"` runtime shims, `_sys_compat_notices` telemetry, and `GET/PATCH /meta/apps/:appId/compatibility`.
- **App Gallery & Exploded App Folders (`M25`):** `/builder/gallery` discovery of `.smapp` files and exploded folders (`manifest.json` + `scripts/*.ts`), `depends` topological resolution, safe vs purge uninstall, and `silvermoon.config.json` / `SILVERMOON_APPS_PATHS`.
- **Odoo-Style Database Manager & `/login` DB Selector (`M26`):** Multi-DB pool registry (`DB_MANAGER_ENABLED`, `DB_MASTER_PASSWORD`, `DB_SUBDOMAIN_ROUTING`, `DB_FILTER`, `sm_db` cookie), `/db/manager` UI, and `/login` database selector.
- **`v2.0.0` Release, Versioned Docs & AI Skill Sync (`M27`):** Immutable `2.0.0` Docusaurus snapshot, `v2.0.0` AI skill & `validate-smapp.mjs` exploded-folder support, and `2.0.0` workspace alignment.

---

## Release `1.5.0` (2026-12-07)

### Highlights (`M11`–`M16`)

- **Scripting v2 (`M16`):** Same-app reusable libraries (`import { ... } from "lib:<name>"` with circular-import guard and live Monaco `.d.ts` typegen), `on_load` form hooks, dynamic form overrides (`ui.setOptions`, `ui.setDomain`, `ui.setFieldProps`), O2M/M2M & aggregate SDK (`db.count`, `db.aggregate`, `db.bulkUpdate`, `db.getLines`), pure UTC calendar `date.*` helpers, AES-256-GCM App Secrets (`secrets.get`), and SSRF-safe allowlisted `http.fetch` with automatic `[REDACTED]` log/error scrubbing.
- **Bulk List Actions & Saved Views (`M15`):** Atomic all-or-nothing `POST /data/:app/:model/bulk` (`update`, `archive`, `restore`, `delete`, `action`) and `personal` / `role` / `company` Saved Views with `personal > role > company` default precedence.
- **Circular App Launcher & Icon Studio (`M14`):** Full-width shell with `CircularAppLauncher`, `AppIconStudio` (preset icons + magic-byte PNG/WebP/JPEG uploads), and horizontal app sub-menu navigation.
- **Form Layout Engine & Rich Widgets (`M13`):** 14+ field widget variants (`richtext` with XSS sanitization, `toggle`, `radio`, `currency`, `email`, `phone`, `url`, etc.), Sections/Tabs/Header form layout builder, "Save & New", and `RelationQuickCreateModal`.
- **`one_to_many` & `many_to_many` Relations (`M12`):** Virtual `one_to_many` inline tables with exact-`Decimal` footer totals and `j_<16hex>` `many_to_many` junction tables with `FORCE ROW LEVEL SECURITY`.
- **5-Layer Multi-Company Vault (`M11`):** Least-privilege `sm_app_user` role, optional `DATABASE_APP_URL`, `FORCE ROW LEVEL SECURITY` (`sm_company_isolation`), and composite company-scoped foreign keys.

### Ecosystem Additions (`M17`–`M19`)

- **AI Skill (`M17`):** `skills/silver-and-moon/` + `pnpm smapp:validate`.
- **NovaTech Electronics Showcase (`M18`):** 4 connected `.smapp` apps + `pnpm demo:electronics`.
- **Versioned Docs Portal (`M19`):** Docusaurus 3 site in `apps/docs/` with `1.5.0 (Latest)` and `Next`.

---

## Release `1.0.0` (2026-12-03)

- **Blank-Canvas Metadata-Driven Platform:** Real PostgreSQL schemas & tables (`a_`/`m_`/`f_` ID-based physical naming), classified schema evolution planner, archive-only drops, and multi-company isolation (`applyCompanyScope`).
- **Sandboxed Scripting & Automation:** QuickJS WASM worker-thread scripting with exact `BigInt` `Decimal`, transactional hooks, declarative expression rules, custom actions, transient wizards, workflows, sequences, background jobs, and in-app/SMTP notifications.
- **ERP Platform Capabilities:** Record history & soft delete, local/S3 attachments, bilingual EN/AR A4 print templates & Chromium PDF rendering, RFC 4180 CSV import/export, Kanban & Calendar views, Arabic-aware full-text/fuzzy search (`Cmd/Ctrl+K`), user-defined indexes, aggregates & dashboards, HMAC-SHA256 webhooks, scoped `smk_` API keys, and OpenAPI 3.1.0.
- **App Packaging & Official Dogfood Suite:** Canonical `.smapp` export/import/upgrade, Ed25519 signed & locked paid apps, offline license tokens, and 4 official Starter Gallery apps (`Contacts`, `Sales`, `Inventory`, `Accounting`).
- **Launch Readiness (`M10`):** HTTP security headers, self-service `/account` session & password management, WCAG AA Dark Mode, and zero-telemetry policy.

---

## Versioning This Documentation Site

When cutting a new release (e.g., `1.6.0`), update `apps/docs/docs/` and snapshot the version:

```bash
pnpm --filter @erp/docs docs:version 1.6.0
```

Then update `lastVersion` and `versions` in `apps/docs/docusaurus.config.ts` and rebuild with `pnpm docs:build`.
