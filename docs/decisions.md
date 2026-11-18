# Architecture & Engineering Decisions Log (ADR-lite)

Record every stack, tooling, and architectural decision made during the project with a concise reason.

| Date       | Milestone | Decision                                                                  | Reason                                                                         |
| ---------- | --------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| 2026-11-18 | M0        | Monorepo managed with `pnpm` workspaces                                   | Fast installs, strict dependency isolation, and native workspace filtering.    |
| 2026-11-18 | M0        | TypeScript strict mode (`strict: true`, `noUncheckedIndexedAccess: true`) | Catch null/index bugs at compile time across server, web, and shared packages. |
