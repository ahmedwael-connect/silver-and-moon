# Support & Telemetry Policy — Silver & Moon

## Zero Phone-Home Telemetry

**Silver & Moon makes zero outbound telemetry, analytics, or phone-home requests.**

- There is no usage tracking, crash reporting beacon, or automatic update-check ping to any external server.
- All application data, audit logs, background jobs, attachments, and licenses remain strictly inside your self-hosted PostgreSQL database and configured storage backend (`local` or your own `S3`-compatible bucket).
- Outbound network requests occur **only** when you explicitly configure:
  - SMTP email delivery (`SMTP_HOST` / `SMTP_PORT`)
  - Webhooks (`/settings/integrations`)

## Community Support (Open-Source Core)

- **Bug Reports & Feature Requests:** Open an issue in the repository issue tracker with your Silver & Moon version (`GET /health` -> `version`), Node.js/PostgreSQL versions, and minimal reproduction steps.
- **Self-Hosting & Deployment Docs:** See [docs/DEPLOY.md](docs/DEPLOY.md) for Docker Compose, Caddy HTTPS, backup (`scripts/backup.sh`), and restore (`scripts/restore.sh`) guides.
- **Security Vulnerabilities:** Please follow [SECURITY.md](SECURITY.md) for responsible disclosure rather than opening a public issue.

## Commercial Support & Official Apps

- Commercial support, SLA contracts, custom app development, and signed/licensed commercial `.smapp` packages are available through the Silver & Moon maintainers.
- See [LICENSE](LICENSE) for AGPL-3.0 open-source core terms.
