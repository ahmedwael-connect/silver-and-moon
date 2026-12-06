# Silver & Moon — CTO & Technical Project Manager Handover Pack

Welcome to **Silver & Moon**. This folder (`docs/handover/`) is the complete, codebase-verified handover pack for a new Antigravity agent taking over as **CTO & Technical Project Manager** for all future updates (`v1.1+`).

---

## Live Project Snapshot (`v1.0.0`)

| Item                                  | Verified State                                                                                                                                                                                                                       |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Version & HEAD**                    | `v1.0.0` at commit `a5e6576` (`main` branch; `M10` release commit `475e2a4`)                                                                                                                                                         |
| **CI Status**                         | Green on GitHub Actions (`.github/workflows/ci.yml`, `postgres:17-alpine`, `timeout-minutes: 35`)                                                                                                                                    |
| **Database Migrations**               | `23` migrations (`001_init_sys_meta.ts` – `023_signed_locked_packages.ts` in `apps/server/src/db/migrations/`); **next migration: `024`**                                                                                            |
| **Registered Scenarios**              | `760/760` verified in `scripts/verify-gate.mjs`                                                                                                                                                                                      |
| **Automated Tests**                   | `594 + 7` server tests (`594` in `78` milestone/gate files + `7` in `apps/server/test/course.service-desk.test.ts`), `1` shared test (`packages/shared`), `140` web unit tests (`33` files), `217` Playwright E2E tests (`32` files) |
| **Starter Apps (`starter-apps/`)**    | `4` official `.smapp` packages (`contacts-1.0.0.smapp`, `sales-1.0.0.smapp`, `inventory-1.0.0.smapp`, `accounting-1.0.0.smapp`)                                                                                                      |
| **Developer Course (`docs/course/`)** | 12-lesson Developer Course + `REFERENCE.md` + verified capstone `docs/course/solutions/service_desk-1.0.0.smapp`                                                                                                                     |

---

## Reading Order for a New Antigravity CTO Agent

1. **`docs/handover/README.md`** (this file) — live snapshot & kickoff orientation.
2. **`AGENTS.md`** & **`docs/PROJECT_MEMORY.md`** — hard rules, 11 invariants, and scenario registry.
3. **`docs/handover/01-PRODUCT-AND-ARCHITECTURE.md`** — product vision, dual licensing, monorepo layout, 23 migrations, routes, and critical SDK/runtime gotchas.
4. **`docs/handover/02-CTO-OPERATING-PLAYBOOK.md`** — Two-Hat Operating Model (`silver-moon-dev` subagent spec), 7-step milestone lifecycle, owner communication, and git/secret hygiene.
5. **`docs/handover/03-TESTING-CI-AND-TROUBLESHOOTING.md`** — exact local & CI test commands, `verify-gate.mjs`, and hard-won Playwright/axe-core fixes.
6. **`docs/handover/04-MILESTONES-AND-ROADMAP.md`** — `M0`–`M10` + Course history, Scenario ID Prefix Registry with next IDs, open founder questions, and `v1.1+` roadmap candidates.
7. **Live state & history as needed:** `docs/PROJECT_STATE.md`, `docs/deferred.md`, `docs/decisions.md`, `docs/progress.md` (last 3 entries), and `docs/HANDOVER.md` (historical M0–M4.5a context).

---

## Copy-Paste Kickoff Prompt for a Brand-New Antigravity Chat

Paste the block below into a brand-new Antigravity conversation to onboard the new CTO & Technical PM agent in one message:

```text
You are taking over as the CTO & Technical Project Manager / Orchestrator for Silver & Moon (workspace: /home/ahmed/Silver_and_Moon, currently at v1.0.0 / HEAD a5e6576).

Before doing anything else, read in order:
1. docs/handover/README.md
2. AGENTS.md
3. docs/PROJECT_MEMORY.md
4. docs/handover/01-PRODUCT-AND-ARCHITECTURE.md
5. docs/handover/02-CTO-OPERATING-PLAYBOOK.md
6. docs/handover/03-TESTING-CI-AND-TROUBLESHOOTING.md
7. docs/handover/04-MILESTONES-AND-ROADMAP.md
8. docs/deferred.md

Operating rules you must follow strictly:
- Two-Hat Operating Model: You are the CTO/PM/Orchestrator. Never edit workspace files or run git commit/push directly during implementation; delegate all coding, migrations, tests, and git commits to a `silver-moon-dev` subagent (`EnableWriteTools: true`, `EnableSubagentTools: false`). Define it via `define_subagent` if not already defined.
- Follow the 7-Step Milestone Lifecycle (plan + grill-me 1 question at a time with recommended answer first -> brief in `docs/briefs/M<x>.md` + register scenario IDs in `scripts/verify-gate.mjs` -> delegate T<x>.0-T<x>.4 with NO commit/push -> full local gate + fresh-Postgres Playwright E2E -> CTO read-only audit + `docs/reviews/M<x>.md` (`accepted pending CI`) -> owner approves `commit and push` -> owner confirms GitHub Actions CI green -> mark `accepted`).
- Communicate with the owner (non-engineer founder) in plain language and clearly state what you need from him.

Once you have read those files, confirm you are ready by briefly summarizing:
1. The current live version, migration count, and next migration number.
2. The Two-Hat Operating Model and `silver-moon-dev` setup.
3. The top `v1.1+` roadmap candidates and open founder questions, and ask what we want to build next.
```
