# Contributing to Silver & Moon

Thank you for your interest in contributing to **Silver & Moon**!

## Local Development Setup

1. **Prerequisites:** Node.js 22 LTS (`.nvmrc`), `pnpm` 12+, and Docker (for PostgreSQL 17 and Testcontainers).
2. **Install & configure:**
   ```bash
   cp .env.example .env
   pnpm install
   docker compose up -d --wait
   pnpm dev
   ```
3. **Create a local admin user:**
   ```bash
   printf '%s\n' 'YourLocalDevPass123!' | pnpm --filter @erp/server admin:create --email admin@silvermoon.local --name "Admin" --password-stdin
   ```

## Engineering Standards

- **Strict TypeScript:** `strict: true`, `noUncheckedIndexedAccess: true`, **zero `any`**, and **never** disable ESLint rules.
- **Database & Schema Safety:** Never build SQL from user input; use bound parameters and catalog physical identifiers (`a_`/`m_`/`f_`). Schema changes flow through the M2 plan/apply engine.
- **Frontend Rules (`apps/web`):**
  - Call `fetch` **only** inside `apps/web/src/lib/api/`.
  - Never store secrets, tokens, or passwords in `localStorage` or `sessionStorage`.
  - Use logical Tailwind CSS utilities (`ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-`, `text-start`) — never physical left/right utilities.
  - All user-visible JSX text must go through `t("key")` with 100% parity between `en.json` and `ar.json`.
- **Tests Required:** Every feature or bugfix must include tests (`apps/server/test/`, `apps/web/src/`, `apps/web/e2e/`). Never skip, focus, or weaken existing tests.

## Verification Gate (Run Before Opening a PR)

```bash
pnpm build
pnpm typecheck
pnpm lint
pnpm format:check
pnpm verify:gate
pnpm test
TZ=Pacific/Auckland pnpm --filter web test
SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test --workers=4 --fail-on-flaky-tests
```

## Pull Request Checklist

- [ ] All checks in the verification gate pass with zero warnings.
- [ ] `docs/decisions.md` records any new architectural or dependency choice.
- [ ] Changes stay focused on a single task and include tests.
