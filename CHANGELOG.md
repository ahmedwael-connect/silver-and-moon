# Changelog

All notable changes to **Silver & Moon** are documented in this file.

## [1.5.0] - 2026-12-07

### Highlights (v1.5 Pillars: M11–M16)

- **Scripting v2 (M16):** Same-app reusable libraries (`import { ... } from "lib:<name>"` with circular-import guard and live Monaco `.d.ts` typegen), `on_load` form hooks, dynamic form overrides (`ui.setOptions`, `ui.setDomain`, `ui.setFieldProps`), O2M/M2M & aggregate SDK (`db.count`, `db.aggregate`, `db.bulkUpdate`, `db.getLines`), pure UTC calendar `date.*` helpers, AES-256-GCM App Secrets (`secrets.get`), and SSRF-safe allowlisted `http.fetch` with automatic `[REDACTED]` log/error scrubbing.
- **Bulk List Actions & Saved Views (M15):** Atomic all-or-nothing `POST /data/:app/:model/bulk` (`update`, `archive`, `restore`, `delete`, `action`) and `personal` / `role` / `company` Saved Views with default view precedence.
- **Circular App Launcher & Icon Studio (M14):** Full-width shell with `CircularAppLauncher`, `AppIconStudio` (preset icons + magic-byte PNG/WebP/JPEG uploads), and horizontal app sub-menu navigation.
- **Form Layout Engine & Rich Widgets (M13):** 14 field widget variants (`richtext` with XSS sanitization, `toggle`, `radio`, `currency`, `email`, `phone`, `url`, etc.), Sections/Tabs/Header form layout builder, "Save & New", and `RelationQuickCreateModal`.
- **`one_to_many` & `many_to_many` Relations (M12):** Virtual `one_to_many` inline tables with exact-`Decimal` footer totals and `j_<16hex>` `many_to_many` junction tables with `FORCE ROW LEVEL SECURITY`.
- **5-Layer Multi-Company Vault (M11):** Least-privilege `sm_app_user` role, optional `DATABASE_APP_URL`, `FORCE ROW LEVEL SECURITY` (`sm_company_isolation`), and composite company-scoped foreign keys.

## [1.0.0] - 2026-12-03

### Highlights

- **Blank-Canvas Metadata-Driven Platform:** Real PostgreSQL schemas & tables (`a_`/`m_`/`f_` ID-based physical naming), classified schema evolution planner (`planModelChange` / `applyModelChange`), archive-only drops, and multi-company isolation (`applyCompanyScope`).
- **Sandboxed Scripting & Automation:** QuickJS WASM worker-thread scripting with exact `BigInt` `Decimal`, transactional hooks, declarative expression rules, custom actions, transient wizards, workflows, sequences, background jobs, and in-app/SMTP notifications.
- **ERP Platform Capabilities:** Record history & soft delete, local/S3 attachments, bilingual EN/AR A4 print templates & Chromium PDF rendering, RFC 4180 CSV import/export, Kanban & Calendar views, Arabic-aware full-text/fuzzy search (`Cmd/Ctrl+K`), user-defined indexes, aggregates & dashboards, HMAC-SHA256 webhooks, scoped `smk_` API keys, and OpenAPI 3.1.0.
- **App Packaging & Official Dogfood Suite:** Canonical `.smapp` export/import/upgrade, Ed25519 signed & locked paid apps, offline license tokens, and 4 official 1-click Starter Gallery apps (`Contacts`, `Sales`, `Inventory`, `Accounting`) in topological dependency order.
- **Bilingual EN / AR & RTL:** Full English (LTR) and Arabic (RTL, `ar-EG-u-nu-latn`) UI with automated `@axe-core/playwright` WCAG AA accessibility verification.

### Added in v1.0.0 (M10 Launch Readiness)

- **HTTP Security Headers:** Server `onSend` hook setting `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, and default `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'` (preserving custom `PRINT_DOCUMENT_CSP` on print HTML responses), plus matching `Permissions-Policy` in `deploy/Caddyfile`.
- **Self-Service Account Security (`/account`):**
  - `GET /me/sessions`, `DELETE /me/sessions/others`, `DELETE /me/sessions/:sessionId`, and `POST /me/password` (with current session cookie rotation, revocation of other sessions, and `password_changed` / `sessions_revoked` audit events).
  - `/account` UI for viewing active sessions, revoking individual or other-device sessions, and changing own password.
- **WCAG AA Dark Mode:** `.dark` CSS custom properties, `@custom-variant dark`, `erp:theme` (`light | dark | system`) persistence, pre-paint FOUC prevention script in `index.html`, and `ThemeSwitcher` in all shell headers and login.
- **Release Documentation:** Added `SUPPORT.md` (explicitly documenting zero phone-home telemetry) and `CHANGELOG.md`; bumped workspace packages and `PLATFORM_VERSION` to `1.0.0`.
