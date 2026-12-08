---
id: secrets-and-http
title: Secrets, HTTP, Jobs & Notify
sidebar_position: 5
---

# App Secrets, `http.fetch`, Jobs & Notifications

## AES-256-GCM App Secrets (`secrets.get`)

Store API keys and integration tokens per app in `_sys_app_secrets` via **Builder → App Settings → Integrations** (`AppIntegrationsCard` / `POST /meta/apps/:appId/secrets`).

- Secrets are encrypted at rest with **AES-256-GCM** using `APP_SECRETS_KEY`.
- `sm_app_user` has `REVOKE ALL PRIVILEGES` on `_sys_app_secrets`.
- **Automatic `[REDACTED]` Scrubbing:** Any secret value retrieved via `secrets.get(name)` is automatically scrubbed as `[REDACTED]` from `_sys_script_logs` and error responses across `ScriptDispatcher`, `ActionExecutor`, `WorkflowExecutor`, and `JobWorker`.

## SSRF-Safe `http.fetch`

```ts
const apiKey = secrets.get("STRIPE_SECRET_KEY");
if (!apiKey) abort("Missing STRIPE_SECRET_KEY");

const res = http.fetch("https://api.example.com/v1/charges", {
  method: "POST",
  headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
  body: JSON.stringify({ amount: "100.00" }),
  timeoutMs: 4000,
});
```

### Security Guardrails

- **Allowed triggers only:** `secrets.get` and `http.fetch` are allowed **only** in `action`, `scheduled`, and `after_*` hooks (blocked in `field_change`, `on_load`, `before_*`, and `dryRun`).
- **HTTPS-only & Allowlist:** Hostname must be registered in `_sys_app_http_allowlist` for the app.
- **SSRF Protection:** Blocks loopback, private, and link-local IP ranges, disables redirects (`redirect: "manual"`), caps calls at `5` per run, `5,000 ms` timeout, and `256 KiB` response body.

## Sequences, Background Jobs & Notifications

- `seq.next(name)` — Allocates next formatted sequence value (e.g., `SO-2026-0001`).
- `jobs.enqueue(scriptName, payload?, options?)` — Enqueues a transactional outbox job (blocked in `dryRun`).
- `notify.send({ userId?, role?, title, body, variant?, linkPath? })` — Sends in-app notifications (blocked in `dryRun`).
- `notify.email({ to, subject, text, html?, dedupeKey? })` — Enqueues transactional SMTP email (blocked in `dryRun`).
