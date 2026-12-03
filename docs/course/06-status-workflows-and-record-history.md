# Lesson 06: Status Workflows & Record History

## Learning Objectives

- Configure a 5-state workflow (`new → assigned → in_progress → resolved → closed` + `cancelled`) on `service_ticket.status`.
- Enforce `guardExpr`, confirmation dialogs, and `lockedStates` (`closed`, `cancelled`).
- Inspect field-level audit diffs in **Record History**.

---

## Concept Explanation

Once a model has an active workflow on a `select` field (`status`), Silver & Moon protects that field (`409 WORKFLOW_STATE_PROTECTED`): neither `PATCH` nor `db.update` can arbitrarily overwrite `status`. Transitions must go through `POST /data/:app/:model/:id/transitions/:transitionName`, which:

1. Locks the row (`SELECT ... FOR UPDATE`) and checks `If-Match` concurrency.
2. Verifies `fromStates` and evaluates `guardExpr` using the Expression AST.
3. Enforces `allowedRoles` and confirmation prompts (`confirmTitle` / `confirmMessage`).
4. Records the change in `_sys_record_history` with logical `apiName` diffs.
5. Once a record enters a state in `lockedStates`, all future `PATCH` / `DELETE` requests are rejected with `409 RECORD_STATE_LOCKED`.

---

## Hands-On Lab: `service_ticket` Workflow

Open **Builder → `service_desk` → `service_ticket` → Workflow**:

- **Field:** `status`
- **Initial State:** `new`
- **Locked States:** `["closed", "cancelled"]`

Add these 5 transitions:

| `name`       | `label`    | `fromStates`          | `toState`     | `guardExpr`                  | Confirm Dialog                                                                    |
| ------------ | ---------- | --------------------- | ------------- | ---------------------------- | --------------------------------------------------------------------------------- |
| `assign`     | Assign     | `["new"]`             | `assigned`    | —                            | —                                                                                 |
| `start_work` | Start Work | `["assigned"]`        | `in_progress` | `technician_id != null`      | —                                                                                 |
| `resolve`    | Resolve    | `["in_progress"]`     | `resolved`    | `!isEmpty(resolution_notes)` | —                                                                                 |
| `close`      | Close      | `["resolved"]`        | `closed`      | —                            | `"Close Ticket"` / `"Closing this ticket locks it from further edits. Continue?"` |
| `cancel`     | Cancel     | `["new", "assigned"]` | `cancelled`   | —                            | `"Cancel Ticket"` / `"Are you sure you want to cancel this ticket?"`              |

---

## Check Your Work

- On a `new` ticket, click **Assign** → **Start Work** (fails if `technician_id` is empty) → **Resolve** (fails if `resolution_notes` is empty) → **Close** (shows confirmation dialog).
- After closing, try editing `title` — the server rejects it with `409 RECORD_STATE_LOCKED`.
- Open the **History** tab on the ticket to see every field diff by logical `apiName`.

---

## Common Pitfalls

- **Updating `status` via `db.update`:** Scripts on workflow-enabled models must not include `status` in `db.update(...)`; use workflow transitions instead.
- **Forgetting `confirmed: true`:** Transitions with `confirmTitle` require `{ confirmed: true }` when called via API.
