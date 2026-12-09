# Silver & Moon — Project Memory

> **Context recovery:** Read in order at the start of every session or after compaction:
> `docs/handover/README.md` → `AGENTS.md` → `docs/PROJECT_MEMORY.md` → `docs/PROJECT_STATE.md` → `docs/decisions.md` → `docs/deferred.md` → last 3 entries of `docs/progress.md` → active brief in `docs/briefs/`. (Historical M0–M4.5a handover: `docs/HANDOVER.md`.)

---

## 1. Identity, Roles & Live Status

- **Product:** **Silver & Moon** — open-source, self-hosted, blank-canvas metadata-driven business application platform (ERP as flagship use). No hard-coded ERP modules in the engine; apps are built in the builder on real PostgreSQL tables.
- **Repository:** Private GitHub repo `silver-and-moon` (`main` branch).
- **Roles:**
  - **Owner / Manager:** Human founder (based in Egypt, non-engineer). Decides product direction, business model, licence, priorities, confirms GitHub Actions CI, and runs hands-on walkthroughs. Always explain plainly and state what is needed from him.
  - **CTO / Technical PM & Orchestrator:** Antigravity (took over CTO/PM from Claude on 2026-11-26; see `docs/HANDOVER.md`), operating with a dedicated **Developer Subagent** for implementation tasks and retaining CTO/Reviewer responsibility for briefs, evidence-based reviews (`docs/reviews/`), and `pnpm verify:gate` audits.
- **Current milestone:** `M20` (Developer Mode, Clean `...` Action Menu & Right-Edge Collapsible Chatter + Activities) implemented, pending CTO audit & CI confirmation. `M19` closed.
- **Next DB migration number:** `030` (migrations `001`–`029` in `apps/server/src/db/migrations/`).
- **CI status:** All milestones through `M15` (`1c825e5`) confirmed green.

---

## 2. Fixed Product Rules & Settled Decisions

1. Single tenant per deployment (one Postgres database per customer).
2. Multiple companies per deployment (`M3.6`); company passed via URL `/c/:companyCode/...` and `X-Company-Id` header, never stored in session.
3. v1 scripting is a restricted TypeScript subset with an English-like SDK (QuickJS WASM sandbox in worker thread), plus declarative rules for the common 80%. No custom language in v1.
4. Customers customize through apps and scripts, never by editing engine code.
5. Paid pre-built apps are signed, locked packages; customers can still build their own from zero.
6. Product name is **Silver & Moon**. Internal identifiers (`@erp/*`, `erp_session`, `erp:` prefix, Docker names, `.erpapp`) stay unchanged until decided in `M4.6` / `M8`.
7. **Arabic & RTL in v1 (decided 2026-11-26):** Arabic translations and RTL visual QA are in scope for v1 (targeted before public launch in `M4.6`; all new UI screens from `M4.5b` onward built RTL-ready).
8. **Licence direction (decided 2026-11-26):** **AGPL-3.0** for the open-source core + **commercial licence** for paid, signed, locked apps (to be confirmed with legal counsel before first public push in `M4.6`).

### Open Owner Questions (revisit before relevant milestones)

- **Name & trademark check** for "Silver & Moon" (before `M4.6` public push).
- **Egyptian Tax Authority e-invoicing / e-receipt** requirements (before `M9` Accounting/Sales).
- **Paid app distribution, pricing, and Ed25519 signing key custody** (before `M8`).
- **Extension apps for locked apps** — whether customers can attach fields/logic to locked apps (before `M8`).
- **Opt-in telemetry & support policy** (before `M10`).
- **First pilot users / real customers** to validate roadmap against real workflows.
- **Hands-on "Contacts" walkthrough** by the owner (before finalizing `docs/briefs/M4.5b.md`).

---

## 3. Stack & Architectural Invariants

- **Stack:** TypeScript (`strict`, `noUncheckedIndexedAccess`, zero `any`), Node 22 LTS, `pnpm` workspaces (`apps/server`, `apps/web`, `packages/shared`), Fastify, Zod, Kysely, PostgreSQL 17, React 19, Vite, React Router v7, TanStack Query & Table, shadcn/ui (Radix), Tailwind CSS v4, i18next, react-hook-form, Vitest + Testcontainers (`TZ=Pacific/Auckland`), Playwright + `@axe-core/playwright`.
- **The 11 Non-Negotiable Invariants:**
  1. User input never becomes SQL text; values are bound parameters; names resolve through the catalog.
  2. Physical names (`a_`, `m_`, `f_`, `fk_`, `uq_`, `ix_` + 16 hex chars) derive from immutable IDs; renames are metadata-only.
  3. Schema changes happen only through plan, acknowledge, apply; a rebuild never deletes user data (archives as `z_`/`zm_`).
  4. All record access goes through the data engine (`applyCompanyScope` choke point); cross-company records return `404`, not `403`.
  5. Clients never see raw Postgres errors, SQL, or physical names on any non-admin surface; in the admin builder they appear only inside a collapsed `"Technical details"` section.
  6. Secrets never appear in logs, events, responses, browser storage, URLs, or git.
  7. Dev auth (`DEV_API_TOKEN`, `DEV_USERS`) can never run in production and is off by default.
  8. One named test per scenario ID; tests are never skipped, weakened, or deleted to get green.
  9. Every decision is logged in `docs/decisions.md` in the task that makes it.
  10. Decimals (`decimal`) and calendar dates (`date`) are always strings; never convert to floats or `Date` objects; never call `pg.types.setTypeParser` globally.
  11. Browser route prefixes never equal `API_PREFIXES` (`/auth`, `/data`, `/catalog`, `/meta`, `/admin`, `/health`, `/me`).

---

## 4. Scenario ID Prefix Registry (Never Reuse an ID)

| Prefix | Meaning                                                                                                                                                                            | Range so far                    |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| `S`    | Rebuild engine (M2, M11, M12)                                                                                                                                                      | `S01`–`S40`                     |
| `D`    | Data API (M3, M7.5a–M7.5c, M7.5f–M7.5h, M7.5j–M7.5k, M12, M15, M20)                                                                                                                | `D01`–`D128` (next: **`D129`**) |
| `A`    | Authentication (M3.5)                                                                                                                                                              | `A01`–`A30`                     |
| `C`    | Multi-company (M3.6, M11)                                                                                                                                                          | `C01`–`C48`                     |
| `H`    | Auth hardening (M3.6)                                                                                                                                                              | `H01`–`H05`                     |
| `K`    | Runtime catalog (M4.1)                                                                                                                                                             | `K01`–`K11`                     |
| `W`    | Web unit (M4.1)                                                                                                                                                                    | `W01`–`W10`                     |
| `E`    | End-to-end (M4.1)                                                                                                                                                                  | `E01`–`E13`                     |
| `X`    | Guards & regressions                                                                                                                                                               | `X01`–`X03`                     |
| `V`    | Pure web logic (continuous)                                                                                                                                                        | `V01`–`V154` (next: **`V155`**) |
| `I`    | Arabic & RTL E2E (M4.5c)                                                                                                                                                           | `I01`–`I08`                     |
| `L`    | List views E2E (M4.2, M15)                                                                                                                                                         | `L01`–`L21` (next: **`L22`**)   |
| `R`    | `If-Match` concurrency (M4.3)                                                                                                                                                      | `R01`–`R06`                     |
| `F`    | Forms E2E (M4.3, M13)                                                                                                                                                              | `F01`–`F25` (next: **`F26`**)   |
| `B`    | Builder backend (M4.4a, M8a, M8b, M9a, M9b, M13, M14)                                                                                                                              | `B01`–`B48` (next: **`B49`**)   |
| `G`    | Builder E2E (M4.4a)                                                                                                                                                                | `G01`–`G20`                     |
| `P`    | Security defaults (M4.4b)                                                                                                                                                          | `P01`–`P07`                     |
| `N`    | Plan contracts (M4.4b)                                                                                                                                                             | `N01`–`N04`                     |
| `J`    | Evolving models E2E (M4.4b)                                                                                                                                                        | `J01`–`J18`                     |
| `Y`    | Model settings server (M4.4c)                                                                                                                                                      | `Y01`–`Y08`                     |
| `Q`    | Model settings E2E (M4.4c)                                                                                                                                                         | `Q01`–`Q10`                     |
| `U`    | Admin server (M4.5a–M4.5b, M7.5l)                                                                                                                                                  | `U01`–`U20`                     |
| `Z`    | Admin E2E (M4.5a–M4.5b)                                                                                                                                                            | `Z01`–`Z28`                     |
| `O`    | Operations & self-hosting (`M4.6`, `M10`, `M11`)                                                                                                                                   | `O01`–`O14`                     |
| `T`    | Scripting runtime, SDK, hooks, rules, editor, jobs & notifications (`M5a`–`M5c`, `M7a`, `M7.5d`–`M7.5e`, `M16`)                                                                    | `T01`–`T79`                     |
| `M`    | UI Effects, Actions, Wizards, Automation Builder, Packaging, Launcher & Chatter (`M6a`–`M6b`, `M7b`, `M7.5a`–`M7.5l`, `M8a`–`M8b`, `M9a`–`M9b`, `M10`, `M12`, `M14`, `M16`, `M20`) | `M01`–`M116`                    |

**Unused letters:** none.

---

## 5. Process Loop & Pointers

- **Milestone loop:** Read reports/docs → run `pnpm verify:gate` + full gate → write `docs/reviews/M<x>.md` → verdict (`accepted` / `accepted pending CI` / `rejected`) → update `docs/PROJECT_STATE.md` & `docs/PROJECT_MEMORY.md` → write `docs/briefs/M<next>.md` → report to owner in plain language (requesting CI screenshot, decisions, or walkthrough).
- **Full gate command:**
  `pnpm typecheck && pnpm lint && pnpm format:check && pnpm verify:gate && pnpm test && pnpm --filter web build && pnpm test:e2e`
- **Key files:** `docs/handover/README.md` (CTO & PM Handover Pack), `docs/HANDOVER.md` (historical M0–M4.5a handover), `docs/PROJECT_STATE.md`, `docs/decisions.md`, `docs/deferred.md`, `docs/progress.md`, `docs/briefs/`, `docs/reviews/`.
