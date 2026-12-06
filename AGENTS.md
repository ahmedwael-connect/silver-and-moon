# Rules for the AI developer

> **Context recovery (read first in every session or after compaction):**
> Read `docs/handover/README.md` and `docs/PROJECT_MEMORY.md`, then `docs/PROJECT_STATE.md`, `docs/decisions.md`, `docs/deferred.md`, the last 3 entries of `docs/progress.md`, and the active brief in `docs/briefs/` (see `docs/HANDOVER.md` for historical M0–M4.5a context).

## Project

Blank-canvas metadata-driven ERP platform. Users build apps, models and fields
in a builder; logic runs in a sandboxed script runtime. TypeScript end to end.

## Working rules

1. Work on ONE milestone at a time and ONE task at a time. Never start a task
   before the previous task's acceptance checks pass.
2. Each task must fit in one reviewable change. If it will not, split it and say so.
3. Write tests before or together with code. A task is done only when its
   acceptance checklist is verified with evidence (command output).
4. No new dependency without a written reason in docs/decisions.md.
5. No change to the database schema or metadata without a migration AND a test.
6. Never use `any`, never disable lint rules, never skip or delete tests to make
   CI pass. If something blocks you, stop and report it.
7. Do not build features from future milestones. Record ideas in docs/deferred.md.
8. Do not silently change a decision in the stack or design. Ask first.
9. Keep functions small, name things clearly, and comment WHY, not WHAT.
10. Secrets never go in git. Everything configurable goes through .env.

## Architectural principles (apply from M1 onward)

- Real Postgres tables, not EAV. Each app gets its own Postgres schema.
- Every model and field has an immutable internal ID; physical names derive
  from it. Renaming is metadata-only.
- Schema changes are PLANS (diff, classify, dry-run), never raw commands.
- Server-authoritative scripting; all script calls go through a permission-checked SDK.

## Frontend rules (apply from M4.1 onward)

- `fetch` is called **only** inside `apps/web/src/lib/api/`.
- Never store secrets, tokens, hashes, or passwords in `localStorage` or `sessionStorage`.
- Use logical Tailwind utilities (`ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-`, `text-start`) — never `ml-`, `mr-`, `pl-`, `pr-`, `left-`, `right-`.
- All user-visible JSX text must go through `t("key")` (`react/jsx-no-literals`).

## Project management (CTO / Reviewer hat)

Antigravity holds both the **CTO / Technical Project Manager** and **Developer** roles. Separate the two hats deliberately:

- Before writing a new milestone brief, run `pnpm verify:gate` and the full gate, and write an evidence-based review in `docs/reviews/M<x>.md` (never accept a milestone on memory or your own prior summary).
- Archive every milestone brief in `docs/briefs/M<x>.md` (starting from `M4.5b`).
- A milestone closes only when local gates pass AND the owner confirms GitHub Actions CI is green.
- Keep explanations to the owner in plain language and clearly state what is needed from him (CI screenshot, product decisions, hands-on walkthrough).

## Reporting

After every task, append to docs/progress.md: what you built, what you tested
(with commands), what you deferred, and any open questions.
Update docs/PROJECT_STATE.md at the end of every milestone.
