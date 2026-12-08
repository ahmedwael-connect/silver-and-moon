---
id: changelog
title: Changelog & Versioning
sidebar_position: 6
---

# Changelog & Documentation Versioning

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
