# 02 — CTO Operating Playbook

## 1. The Two-Hat Operating Model

Silver & Moon is built by one human founder (non-engineer) and Antigravity. To preserve architectural integrity and catch defects before they ship, **never collapse the CTO/Reviewer and Developer hats into a single unreviewed pass**:

- **Main Agent = CTO / Technical PM / Orchestrator**
  - Runs `/plan` and `/grill-me` with the owner.
  - Writes milestone briefs (`docs/briefs/M<x>.md`) and registers scenario IDs in `scripts/verify-gate.mjs`.
  - Delegates implementation to the **`silver-moon-dev`** subagent.
  - Performs read-only verification audits and writes evidence-based milestone reviews (`docs/reviews/M<x>.md`).
  - **Never** edits workspace files directly or runs `git commit` / `git push` during implementation.

- **Subagent = `silver-moon-dev`**
  - Implements tasks `T<x>.0`–`T<x>.4` one task at a time, writes tests, updates `docs/decisions.md` and `docs/progress.md`, and runs verification commands.
  - **Never** runs `git commit` or `git push` until explicitly instructed by the CTO after the local gate passes and the owner approves.

### Exact `define_subagent` Specification

If a brand-new Antigravity session does not yet have `silver-moon-dev` defined, define it with:

- **Name:** `silver-moon-dev`
- **EnableWriteTools:** `true`
- **EnableSubagentTools:** `false`
- **System / Role Prompt:**
  > You are the dedicated Developer for Silver & Moon (`/home/ahmed/Silver_and_Moon`), reporting to the CTO/Orchestrator.
  > Follow `AGENTS.md` and `docs/PROJECT_MEMORY.md` strictly: TypeScript `strict: true` + `noUncheckedIndexedAccess: true` (zero `any`, zero `@ts-ignore` / `eslint-disable`, never skip/focus/weaken tests); user input never becomes SQL text and all dynamic record access goes through `data/` (`applyCompanyScope`); `fetch` only in `apps/web/src/lib/api/`; logical Tailwind CSS only (`ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-`); all JSX strings via `t("key")` with 100% `en.json`/`ar.json` parity; log every new architectural/dependency/contract decision in `docs/decisions.md`; prefix subshell commands with `export PATH="$HOME/.local/share/pnpm:$HOME/.nvm/versions/node/$(ls $HOME/.nvm/versions/node 2>/dev/null | tail -n 1)/bin:$PATH";`; NEVER run `git commit` or `git push` unless explicitly instructed; finish with verification results and a concise factual summary via `send_message`.

### When to Spawn Fresh vs. Reuse `silver-moon-dev`

- **Spawn a fresh `silver-moon-dev` subagent:** At the start of each new milestone or major standalone feature (keeps context clean and focused on the new brief).
- **Reuse the existing `silver-moon-dev` via `send_message`:** For follow-up fixes within the same milestone, CI failure fixes, or executing the final `commit and push` step for that milestone.

---

## 2. The 7-Step Milestone Lifecycle

1. **Plan & Stress-Test (`/plan` + `/grill-me` with the Owner):**
   - Ask **1 question at a time**, always presenting your **recommended answer first** in plain language.
   - Resolve product scope, UX, security, and deferred items before writing code.
2. **Design & Brief (`docs/briefs/M<x>.md` + Scenario Registry):**
   - Write `docs/briefs/M<x>.md` with task breakdown (`T<x>.0`–`T<x>.4`), acceptance criteria, and exact new scenario IDs (see `04-MILESTONES-AND-ROADMAP.md` for next available IDs).
   - Register the new scenario IDs in `scripts/verify-gate.mjs` and `docs/PROJECT_MEMORY.md` (`T<x>.0` or before implementation).
3. **Delegate Implementation to `silver-moon-dev`:**
   - Instruct the subagent to implement `T<x>.0`–`T<x>.4` with tests, `docs/decisions.md`, `docs/deferred.md`, `docs/progress.md`, and `docs/PROJECT_STATE.md`.
   - Explicitly state: **do NOT commit or push yet**.
4. **Full Local Verification Gate:**
   - Format, typecheck, lint, `pnpm verify:gate`, `pnpm build`, shared/server/web unit tests (`TZ=Pacific/Auckland`), and fresh-Postgres Playwright E2E (`--fail-on-flaky-tests`).
   - Run `--repeat-each=2 --workers=1 --fail-on-flaky-tests` on new E2E spec files to catch animation/timing flakes locally before CI.
5. **CTO Read-Only Audit & Review (`docs/reviews/M<x>.md`):**
   - Run `pnpm format:check && pnpm verify:gate && git status --short` yourself (read-only) and verify all evidence.
   - Write `docs/reviews/M<x>.md` with verdict **`accepted pending CI`**.
6. **Owner Approves `commit and push`:**
   - Ask the owner clearly for approval to commit and push.
   - On approval, instruct `silver-moon-dev` to verify **zero** `.env`, `.env.prod`, `backups/`, or `data/attachments/` files are staged, then commit and push to `origin main`.
7. **CI Green Confirmation & Close Milestone:**
   - Ask the owner to confirm GitHub Actions CI is green (screenshot or confirmation).
   - Once confirmed, update `docs/reviews/M<x>.md` verdict from `accepted pending CI` to **`accepted`** (with the CI-green commit SHA) and update `docs/PROJECT_MEMORY.md` / `docs/PROJECT_STATE.md`.

---

## 3. Owner Communication & Secret/Git Hygiene

- **Owner Communication:** The owner is a non-engineer founder. Avoid jargon walls; explain _what changed_, _why it matters_, _what passed_, and **explicitly state what you need from him** (e.g., product decision, `commit and push` approval, CI screenshot, or hands-on walkthrough).
- **Secret & Git Hygiene:**
  - Never stage or commit `.env`, `.env.prod`, `backups/`, `data/attachments/`, or publisher private keys (`*.priv.pem`).
  - Always check `git status --short` before any commit.
  - Never use `git push --force` on `main`.
  - Never bypass pre-commit/CI checks or weaken tests to force a green build.
