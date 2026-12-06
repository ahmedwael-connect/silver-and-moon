# 03 — Testing, CI & Troubleshooting Playbook

## 1. Exact Local Verification Commands

Prefix subshell commands with:

```bash
export PATH="$HOME/.local/share/pnpm:$HOME/.nvm/versions/node/$(ls $HOME/.nvm/versions/node 2>/dev/null | tail -n 1)/bin:$PATH"
```

### Static & Build Checks

```bash
pnpm format && pnpm format:check
pnpm typecheck
pnpm lint
pnpm verify:gate
pnpm build
```

### Unit & Integration Tests

```bash
pnpm --filter @erp/shared test
pnpm --filter @erp/server exec vitest run --maxWorkers=2
TZ=Pacific/Auckland pnpm --filter web test
```

> Server integration tests use `@testcontainers/postgresql` with a shared template DB (`apps/server/test/helpers/global-setup.ts`). Docker must be running. `TZ=Pacific/Auckland` on web tests catches calendar-date timezone bugs.

### Fresh-Postgres Playwright E2E

```bash
docker compose down -v && docker compose up -d --wait
set -a && source .env && set +a
NODE_ENV=test SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test --workers=2 --fail-on-flaky-tests
```

### New E2E Spec Flake Check

```bash
set -a && source .env && set +a
NODE_ENV=test SCRYPT_N=1024 LOGIN_IP_MAX_ATTEMPTS=200 pnpm --filter web exec playwright test e2e/<new-spec>.spec.ts --repeat-each=2 --workers=1 --fail-on-flaky-tests
```

### Production Docker Smoke Test

```bash
docker build --target server -t silver-moon-server:1.0.0 .
```

Boot with a Postgres container + `NODE_ENV=production` and verify `GET /health` returns `200 OK` with security headers and `/app/starter-apps` contains the `.smapp` files. Clean up temporary containers/images afterward.

### Local Dev Server & Demo Seeding

```bash
docker compose up -d --wait
pnpm dev
# Create an admin user (never pass password as CLI flag):
printf '%s\n' 'YourStrongPassword123!' | pnpm --filter @erp/server admin:create -- --email admin@example.com --name "Admin" --password-stdin
```

---

## 2. How `scripts/verify-gate.mjs` Works

`pnpm verify:gate` performs 7 mechanical audits across `apps/` and `packages/`:

1. **Scenario ID completeness:** Every registered ID in `SCENARIO_RANGES` (`760/760` at `v1.0.0`) must exist as a named `it("ID...")` or `test("ID...")` in test/e2e files.
2. **No skipped/focused tests:** Rejects `.skip`, `.only`, `.todo`, `.fixme`.
3. **No `any` or `eslint-disable`:** Rejects `: any`, `as any`, and `eslint-disable`.
4. **Confined `fetch()`:** `fetch(` in `apps/web/src` is allowed **only** inside `apps/web/src/lib/api/` (and tests).
5. **No physical names in frontend:** Rejects `a_`/`m_`/`f_` + 16 hex chars in `apps/web/src`.
6. **Physical CSS utility guard:** Rejects `ml-`, `mr-`, `pl-`, `pr-`, `left-`, `right-`, `text-left`, `text-right`, `border-l-`, `border-r-` in `apps/web/src` (non-test files) to enforce RTL safety.
7. **Raw SQL inventory & static test counts:** Prints every `sql.raw` / `CompiledQuery.raw` site in `apps/server/src` and static test counts for CTO audit visibility.

In addition, ESLint enforces `react/jsx-no-literals` so all user-visible JSX strings go through `t("key")`, and `apps/web/src/test/` checks `en.json` / `ar.json` parity.

---

## 3. GitHub Actions CI Breakdown (`.github/workflows/ci.yml`)

- **Trigger:** `push` and `pull_request` to `main`.
- **Job:** `verify` on `ubuntu-latest`, **`timeout-minutes: 35`**.
- **Service:** `postgres:17-alpine` (`erp` / `erp_dev_password` / `erp_dev` on port `5432`) with `pg_isready` healthcheck.
- **Steps:** `pnpm install --frozen-lockfile` → `pnpm typecheck` → `pnpm lint` → `pnpm format:check` → `pnpm verify:gate` → `pnpm build` → `pnpm test` → `playwright install --with-deps chromium` → `playwright test --fail-on-flaky-tests`.
- **E2E Env:** `NODE_ENV=test`, `PORT=3001`, `APP_ORIGIN=http://127.0.0.1:5173`, `SCRYPT_N=1024`, `LOGIN_IP_MAX_ATTEMPTS=200`, `JOB_WORKER_ENABLED=true`, `JOB_POLL_INTERVAL_MS=500`.

---

## 4. Hard-Won CI & Playwright Troubleshooting Playbook

Every item below was hit in real CI/E2E runs and fixed permanently:

1. **Sonner Toast Mid-Fade Contrast Flake (`4.35:1` in `@axe-core/playwright`):**
   - _Cause:_ Sonner toasts animate opacity; when axe-core scans mid-fade, foreground/background contrast dips below `4.5:1`.
   - _Fix:_ Global `@media (prefers-reduced-motion: reduce)` rule in `apps/web/src/index.css` (`0.01ms` animation/transition duration) + `reducedMotion: "reduce"` in `apps/web/playwright.config.ts`.
2. **Tab `transition-colors` Mid-Fade Contrast Race:**
   - _Cause:_ Instant tab toggles with `transition-colors` caused axe-core to sample intermediate colors right after click.
   - _Fix:_ Removed `transition-colors` on instant tab toggles and asserted `await expect(tab).toHaveAttribute("aria-selected", "true")` before running `AxeBuilder`.
3. **`scrollable-region-focusable` on `overflow-x-auto` Tables:**
   - _Cause:_ Horizontally scrollable table wrappers without keyboard focus fail axe-core WCAG AA.
   - _Fix:_ Add `role="region" tabIndex={0} aria-label={t(...)}` on `overflow-x-auto` containers.
4. **`bg-emerald-600 text-white` Contrast Failure (`3.65:1`):**
   - _Cause:_ Tailwind `emerald-600` with white text fails WCAG AA `4.5:1`.
   - _Fix:_ Use `bg-emerald-700 text-white` (`>= 4.5:1`).
5. **20-Minute CI Timeout on Full E2E Suite:**
   - _Cause:_ Growing suite (213+ E2E tests + Testcontainers server tests) exceeded the original 20-minute job timeout.
   - _Fix:_ Raised `timeout-minutes: 35` in `.github/workflows/ci.yml` (`89c767d`).
6. **Parallel Worker Selector Collision (`Wizards` vs `Workflows`):**
   - _Cause:_ `getByRole("link", { name: "Wizards" })` without `exact: true` or parallel state assumptions can collide with similarly named links/items.
   - _Fix:_ Use `{ exact: true }` on link/button locators (e.g., `getByRole("link", { name: "Wizards", exact: true })`).
