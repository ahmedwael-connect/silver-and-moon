# Lesson 08: Background Jobs, Schedules & Notifications

## Learning Objectives

- Enqueue asynchronous background jobs with `jobs.enqueue`.
- Create a UTC cron scheduled script (`sla_overdue_check`) that scans open tickets and sends in-app notifications via `notify.send`.
- Understand transactional outbox delivery for `notify.email`.

---

## Concept Explanation

Long-running or periodic work belongs outside the HTTP request cycle:

1. **Transactional Outbox (`_sys_jobs`):** Calling `jobs.enqueue(...)` or `notify.email(...)` writes to `_sys_jobs` inside the **same database transaction**. If the transaction rolls back, the job/email is never dispatched.
2. **Scheduled Scripts (`_sys_scheduled_jobs`):** Run on a 5-field UTC cron expression (e.g. `0 8 * * *` = 08:00 UTC daily) via `JobWorker`.
3. **In-App Notifications (`_sys_notifications`):** `notify.send({ userId?, role?, title, body, variant?, linkPath? })` delivers real-time inbox notifications visible in `NotificationBell`.

---

## Hands-On Lab: `sla_overdue_check` Schedule

### 1. Create the Scheduled Script

In **Builder → Scripts**, create `sla_overdue_check` (`trigger: "scheduled"`, `model: null`):

```ts
const today = ctx.now().slice(0, 10);
if (ctx.companyId) {
  const res = db.query("service_desk", "service_ticket", {
    filter: { op: "in", field: "status", value: ["new", "assigned", "in_progress"] },
    limit: 100,
  });
  const overdue = res.data.filter((t) => typeof t.due_date === "string" && t.due_date < today);
  if (overdue.length > 0) {
    notify.send({
      role: "admin",
      title: "Overdue Service Tickets",
      body: `${overdue.length} service ticket(s) are past their due date (${today}).`,
      variant: "warning",
    });
  }
  log.info("SLA check complete", { checked: res.data.length, overdue: overdue.length });
  return { checked: res.data.length, overdue: overdue.length };
}
notify.send({
  role: "admin",
  title: "Overdue Service Tickets",
  body: `Global SLA check ran on ${today}.`,
  variant: "info",
});
return { checked: 0, overdue: 0 };
```

### 2. Register the Cron Schedule

In **Builder → Schedules**, create `sla_overdue_check`:

- **Script:** `sla_overdue_check`
- **Cron Expression (UTC):** `0 8 * * *`
- **Max Attempts:** `3`

Click **Run Now** to enqueue an immediate job and watch **Notification Bell** in the top bar.

---

## Check Your Work

- **Settings / Admin → Jobs** shows the completed `scheduled_script` job.
- The **Notification Bell** displays `"Overdue Service Tickets"`.

---

## Common Pitfalls

- **Dry-run restriction:** `jobs.enqueue`, `notify.send`, and `notify.email` throw `403 SCRIPT_READ_ONLY` during a dry-run.
- **Company context in global crons:** A global schedule without a `company_id` has `ctx.companyId === null`. Guard `db.query` on `company`-scoped models with `if (ctx.companyId)`.
