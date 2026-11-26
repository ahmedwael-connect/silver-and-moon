# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in **Silver & Moon**, please **do not** open a public GitHub issue.

Instead, report it privately to the project maintainer:

- **Security Contact:** `security@silvermoon.example` _(placeholder — update with the official security contact address before public repository launch)_

Please include:

- A description of the vulnerability and its potential impact.
- Steps to reproduce or a proof-of-concept.
- Any suggested remediation if known.

We aim to acknowledge reports within 72 hours and provide status updates as we investigate and patch the issue.

## Supported Versions

During pre-1.0 milestone development, security fixes are applied to the `main` branch.

## Built-In Security Controls

- **Passwords:** `crypto.scrypt` (`N=131072, r=8, p=1`) with per-email + per-IP login throttling and concurrency limits.
- **Sessions & CSRF:** Opaque 32-byte `sha256`-hashed server sessions (`HttpOnly`, `SameSite=Strict`, `Secure` in production) and strict `Origin === APP_ORIGIN` checks on cookie-authenticated mutations.
- **SQL & Multi-Company Isolation:** Parameterized queries via Kysely/catalog physical identifiers (`assertPhysicalIdentifier`) and enforced `applyCompanyScope` isolation.
- **Production Guardrails:** `ENABLE_DEV_AUTH` and `DEV_AUTH_ALLOW_REMOTE` are rejected at startup when `NODE_ENV=production`.
