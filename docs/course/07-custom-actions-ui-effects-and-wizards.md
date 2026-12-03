# Lesson 07: Custom Actions, UI Effects & Wizards

## Learning Objectives

- Emit server-driven UI effects (`ui.toast`, `ui.navigate`, `ui.refresh`, `ui.openWizard`).
- Build two transient wizards (`dispatch_wizard`, `discount_wizard`) and wire them to form actions (`assign_technician`, `apply_service_discount`).
- Build a one-click `duplicate_ticket` action that creates a copy and navigates to it.

---

## Concept Explanation

Scripts run on the server, never in the browser, yet they can drive the UI cleanly via the **UI Effect Protocol**:

- `ui.toast(message, variant)` — show a notification banner
- `ui.openWizard(wizardName, initialValues)` — open a transient modal form
- `ui.refresh()` — invalidate and refetch the current record
- `ui.navigate(path)` — navigate to a safe relative app path

**Wizards** (`_sys_wizards`) are transient modals whose fields are validated on the server (`ctx.wizard`) before invoking the handler script with `ctx.recordId`.

---

## Hands-On Lab: Wizards & Actions on `service_ticket`

### 1. Create `dispatch_wizard` & `assign_technician`

1. Create script `submit_dispatch_wizard` (`trigger: "action"`, `model: null`):
   ```ts
   const recordId = ctx.recordId as string | null;
   if (!recordId) abort("MISSING_RECORD", "Ticket ID is required");
   const wiz = (ctx.wizard || {}) as Record<string, unknown>;
   const techId = wiz.technician_id as string;
   const tech = db.get("service_desk", "technician", techId);
   if (!tech) {
     abort("RECORD_NOT_FOUND", "Selected technician was not found", [
       { field: "technician_id", message: "Technician not found" },
     ]);
   }
   const ticket = db.get("service_desk", "service_ticket", recordId);
   if (!ticket) abort("RECORD_NOT_FOUND", "Service ticket not found");
   const updated = db.update("service_desk", "service_ticket", recordId, {
     technician_id: techId,
     hourly_rate: tech.hourly_rate,
     due_date: wiz.due_date || ticket.due_date,
   });
   ui.toast("Technician assigned successfully", "success");
   ui.refresh();
   return { ticket: updated };
   ```
2. In **Builder → Wizards**, create `dispatch_wizard` (`scriptName: "submit_dispatch_wizard"`) with fields:
   - `technician_id` (`many_to_one`, `required: true`, `config: { targetAppApiName: "service_desk", targetModelApiName: "technician" }`)
   - `due_date` (`date`, `required: false`)
3. Create script `open_dispatch_wizard` (`trigger: "action"`, `model: "service_ticket"`):
   ```ts
   const rec = ctx.record as Record<string, unknown>;
   ui.openWizard("dispatch_wizard", {
     technician_id: rec.technician_id || null,
     due_date: rec.due_date || null,
   });
   return { opened: true };
   ```
4. Create Action `assign_technician` (`visibilityExpr: "status != 'closed' && status != 'cancelled'"`, `scriptName: "open_dispatch_wizard"`).

### 2. Create `discount_wizard` & `apply_service_discount`

- Create `submit_discount_wizard` (validates `0 <= discount_pct <= 50`, updates `discount_pct` and `discount_reason`, calls `ui.toast` + `ui.refresh`).
- Create wizard `discount_wizard` with `discount_pct` (`decimal`, `required: true`) and `reason` (`text`, `required: true`).
- Create `open_discount_wizard` + action `apply_service_discount` (`visibilityExpr: "status != 'closed' && status != 'cancelled'"`).

### 3. Create `duplicate_ticket` Action

Create script `duplicate_ticket_script` (`trigger: "action"`, `model: "service_ticket"`):

```ts
const rec = ctx.record as Record<string, unknown>;
const copy = db.create("service_desk", "service_ticket", {
  title: `${String(rec.title || "Ticket")} (Copy)`,
  description: rec.description || null,
  asset_id: rec.asset_id,
  priority: rec.priority || "medium",
  status: "new",
  labor_hours: rec.labor_hours || "1.00",
  hourly_rate: rec.hourly_rate || "0.00",
  parts_cost: rec.parts_cost || "0.00",
  discount_pct: "0.00",
});
ui.toast(`Created duplicate ticket ${String(copy.ticket_number)}`, "success");
ui.navigate(`/apps/service_desk/models/service_ticket/records/${String(copy.id)}`);
return { duplicatedId: copy.id, ticketNumber: copy.ticket_number };
```

Wire it to action `duplicate_ticket` (`requiredPermission: "create"`, `visibilityExpr: null`).

---

## Check Your Work

- Click **Assign Technician** on an open ticket, pick a technician, and submit: `hourly_rate` and `total_amount` recalculate automatically.
- Click **Apply Service Discount** with `10.00` and `"VIP maintenance contract"`: `subtotal`, `vat_amount`, and `total_amount` update.
- Click **Duplicate Ticket**: a new ticket `TKT-2026-0002` is created and the UI navigates to it.

---

## Common Pitfalls

- **External URLs in `ui.navigate`:** Only relative paths starting with `/` are allowed (never `https://...` or `//...`).
- **Open-redirect / workflow state in `db.update`:** `submit_dispatch_wizard` updates `technician_id`, `hourly_rate`, and `due_date`, leaving `status` transitions to the workflow buttons.
