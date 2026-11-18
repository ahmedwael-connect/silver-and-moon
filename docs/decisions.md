# Architecture & Engineering Decisions Log (ADR-lite)

Record every stack, tooling, and architectural decision made during the project with a concise reason.

| Date       | Milestone | Decision                                                                  | Reason                                                                                                                       |
| ---------- | --------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| 2026-11-18 | M0        | Monorepo managed with `pnpm` workspaces                                   | Fast installs, strict dependency isolation, and native workspace filtering.                                                  |
| 2026-11-18 | M0        | TypeScript strict mode (`strict: true`, `noUncheckedIndexedAccess: true`) | Catch null/index bugs at compile time across server, web, and shared packages.                                               |
| 2026-11-18 | M0        | Kysely `Migrator` with static `MigrationProvider`                         | Already in stack (zero extra dependency), strict TypeScript migrations, and works identically in `tsx`, `dist/`, and Vitest. |
| 2026-11-18 | M0        | `tsx` for server dev watch + `@testcontainers/postgresql` for DB tests    | Fast TypeScript execution in dev and real Postgres 17 containers in integration tests.                                       |
| 2026-11-18 | M0        | `allowBuilds` in `pnpm-workspace.yaml` (`esbuild: true`)                  | Allows `tsx`/`vite` native binary postinstall under pnpm v12 supply-chain policy.                                            |
| 2026-11-18 | M0        | Auth is a stub until after M3                                             | `DevTokenAuthProvider` behind `AuthProvider` interface validates `DEV_API_TOKEN` so routes stay decoupled from real auth.    |
