# M0 — Foundation Progress Log

Per-task progress reports appended after completing each task.

## T0.1 — Monorepo skeleton — 2026-11-18
**Built:**
- Initialized git repository on `main` and `pnpm` workspace (`apps/server`, `apps/web`, `packages/shared`).
- Added `tsconfig.base.json` (`strict: true`, `noUncheckedIndexedAccess: true`), `.nvmrc` (Node 22), `engines` in `package.json`, `.gitignore`, `.editorconfig`, `.env.example`, `AGENTS.md`, and `docs/{decisions,deferred,progress}.md`.

**Tested:**
- `pnpm install` — exited 0.
- `pnpm typecheck` — passed across `packages/shared`, `apps/server`, `apps/web`.

**Acceptance checklist:**
- [x] `pnpm install` succeeds from a clean clone (verified).
- [x] `pnpm typecheck` passes across all packages (verified).
- [x] Node version pinned (`.nvmrc` = `22`, `engines.node` = `>=22.0.0`).

**Deferred / noticed:**
- Added `typescript@^5.8.2` (resolved `5.9.3`) as root devDependency so `tsc --noEmit` works immediately and stays compatible with `typescript-eslint`.

**Decisions made:** (also added to decisions.md? yes)
- `pnpm` workspaces + strict TypeScript base config; `@erp/shared` exports `./src/index.ts` for direct workspace typechecking.

**Open questions for CTO:** None.
