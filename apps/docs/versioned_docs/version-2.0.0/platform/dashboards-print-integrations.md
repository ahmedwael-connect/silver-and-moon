---
id: dashboards-print-integrations
title: Dashboards, Print & Integrations
sidebar_position: 6
---

# Dashboards, Print Templates & Integrations

## Aggregates & Dashboards (`M7.5k`)

- **Aggregate API (`POST /data/:app/:model/aggregate`):** Server-side `GROUP BY` (including `day`, `month`, `year` date buckets) with `count`, `sum`, `avg`, `min`, and `max` metrics.
- **Dashboards:** Build role-gated dashboards with KPI cards, accessible SVG Bar & Donut charts, and data tables.

## Print Templates & PDF Generation (`M7.5g`)

- **Mustache Templates (`_sys_print_templates`):** Supports HTML-escaped `{{record.field}}`, `{{#if ...}}...{{else}}...{{/if}}`, and `{{#each items}}...{{/each}}` (max depth `10`, max output `512 KiB`).
- **Paper & Direction:** `paperSize` (`"A4" | "Letter"`), `orientation` (`"portrait" | "landscape"`), `direction` (`"auto" | "ltr" | "rtl"`).
- **Security:** Rendered HTML is served with strict `PRINT_DOCUMENT_CSP` (`default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:;`) and rendered to PDF via `ChromiumPdfRenderer`.

## Search, Attachments & External Integrations

- **Arabic-Aware Global Search (`M7.5j`):** `pg_trgm` + `unaccent` + `sm_normalize_search` power `?q=` list search and `Cmd/Ctrl+K` global search.
- **Record Attachments (`M7.5f`):** Local disk or S3 storage with `@fastify/multipart` and `MalwareScanner` hooks.
- **Webhooks & API Keys (`M7.5l`):** Transactional outbox webhooks with HMAC-SHA256 signatures and SSRF protection, scoped `smk_` API keys, and generated OpenAPI 3.1.0 specs (`/meta/openapi.json`, `/data/openapi.json`).
