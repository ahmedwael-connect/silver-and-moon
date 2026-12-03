# Changelog

All notable changes to **Silver & Moon** are documented in this file.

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
