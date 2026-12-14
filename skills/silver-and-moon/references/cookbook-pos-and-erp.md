# Silver & Moon Cookbook: POS & Multi-App ERP Suites (`v2.0.0`)

End-to-end architectural patterns for designing, linking, and packaging multi-app `.smapp` (`formatVersion: 2`) and exploded-folder ERP solutions on Silver & Moon `v2.0.0`.

---

## 1. Multi-App Dependency Topology

Keep each domain in its own `.smapp` package and declare dependencies in `manifest.dependencies`:

```
contacts (no deps)
  ├── sales (depends on: contacts)
  ├── inventory (depends on: contacts)
  └── accounting (depends on: contacts, sales)
```

In `sales-2.0.0.smapp` (`formatVersion: 2`, `sdkVersion: "2.0"`):

```json
"depends": ["contacts"],
"dependencies": [
  { "appApiName": "contacts", "modelApiNames": ["contact"] }
]
```

Always validate the full suite together so topological order is verified:

```bash
pnpm smapp:validate contacts.smapp sales.smapp inventory.smapp accounting.smapp
```

---

## 2. Order-to-Cash / POS Header + `one_to_many` Lines

Model a `pos_order` header (`scope: "company"`) with an inline `one_to_many` `lines` field pointing to `pos_order_line`:

1. **Child model (`pos_order_line`):**
   - `order` (`many_to_one` -> `pos.pos_order`, `required: true`, `onDelete: "cascade"`)
   - `product` (`many_to_one` -> `inventory.product`, `required: true`, `onDelete: "restrict"`)
   - `quantity` (`decimal`, `required: true`, `config: { precision: 18, scale: 4, defaultValue: "1" }`)
   - `unit_price` (`decimal`, `required: true`, `config: { precision: 18, scale: 4, widget: "currency" }`)
   - `line_total` (`decimal`, `config: { precision: 18, scale: 4, widget: "currency" }`)
   - Add a `computed` rule on `pos_order_line`:
     `expression: "round(quantity * unit_price, 2)"`, `targetField: "line_total"`.

2. **Parent model (`pos_order`):**
   - `order_number` (`text`, `unique: true`) — populated via `seq.next("pos_order_seq")` in `before_create`.
   - `status` (`select`: `draft`, `paid`, `voided`) with `config.widget: "badge"`.
   - `lines` (`one_to_many`, `config: { widget: "table" }`, `relation: { targetAppApiName: "pos", targetModelApiName: "pos_order_line", kind: "one_to_many", inverseFieldApiName: "order", onDelete: "cascade", columns: ["product", "quantity", "unit_price", "line_total"], sumColumns: ["line_total"] }`).
   - `tags` (`many_to_many`, `config: { widget: "tags" }`, `relation: { targetAppApiName: "pos", targetModelApiName: "pos_tag", kind: "many_to_many", onDelete: "cascade" }`).
   - `settings.formLayout`: put `order_number`, `status`, `total` in `headerFields`; customer & date in a `main` section; `lines` in a `lines_tab` tab.

3. **Server-side total rollup & Fluent ORM (`env.*` + `settings.get()`):**
   - Use `env.current.pos_order_line.where({ order: orderId }).all()` and `Decimal.sum(...)` (or `env.current.pos_order_line.where({ order: orderId }).sum("line_total")`) to recompute header `total` accurately inside the transaction.
   - Read company-level configuration via `settings.get("default_tax_rate")` (declared in `settingDefinitions`), filter active customers on `customer` with `relation.domain`, place secondary actions in `"formLocation": "menu"`, and post audit notes with `env.current.pos_order.logNote(orderId, "...")`.
   - Organize navigation with `menus` and Chatter task types with `activityTypes`.

---

## 3. Approval & State Machine Workflows

Use `workflows` instead of manual status updates so transitions are guarded and locked states are enforced at the data engine level:

```json
{
  "modelApiName": "pos_order",
  "fieldApiName": "status",
  "initialState": "draft",
  "lockedStates": ["paid", "voided"],
  "transitions": [
    {
      "name": "complete_sale",
      "label": "Complete & Pay",
      "fromStates": ["draft"],
      "toState": "paid",
      "variant": "default",
      "allowedRoles": ["cashier", "manager", "admin"],
      "guardExpr": "total > 0",
      "scriptName": "on_pos_order_paid"
    },
    {
      "name": "void_order",
      "label": "Void Order",
      "fromStates": ["paid"],
      "toState": "voided",
      "variant": "destructive",
      "allowedRoles": ["manager", "admin"],
      "confirmTitle": "Void Paid Order?",
      "confirmMessage": "This will reverse inventory and mark the receipt void.",
      "scriptName": "on_pos_order_voided"
    }
  ]
}
```

- Because `paid` and `voided` are in `lockedStates`, regular `PATCH /data/...`, `db.update`, or `env.*.update` cannot edit records in those states.
- `on_pos_order_paid` runs in the same transaction when transitioning `draft -> paid` (e.g. deduct stock via `env.inventory.stock_move.create(...)`, log a Chatter note with `env.current.pos_order.logNote(...)`, and post an accounting journal entry).

---

## 4. RBAC Role Matrix (`permissions`)

Always include explicit `permissions` for every model and role:

```json
"permissions": [
  { "role": "admin", "modelApiName": "pos_order", "canRead": true, "canCreate": true, "canUpdate": true, "canDelete": true },
  { "role": "manager", "modelApiName": "pos_order", "canRead": true, "canCreate": true, "canUpdate": true, "canDelete": false },
  { "role": "cashier", "modelApiName": "pos_order", "canRead": true, "canCreate": true, "canUpdate": true, "canDelete": false },
  { "role": "auditor", "modelApiName": "pos_order", "canRead": true, "canCreate": false, "canUpdate": false, "canDelete": false }
]
```

Also set `allowedRoles` on sensitive `actions`, `wizards`, `workflows[].transitions`, and `dashboards`.

---

## 5. Pre-Upload & Packaging Checklist

1. **Canonicalize & Validate:**
   ```bash
   pnpm smapp:validate path/to/your-app.smapp
   ```
   Confirm exit code `0` and zero script compile or schema errors.
2. **Verify `Decimal` & `date.*` discipline:**
   - Every `decimal` field default/computation uses strings and `Decimal`, never JS floats.
   - Every `date` field uses `"YYYY-MM-DD"` and `date.*` helpers.
3. **Verify `scope` safety:**
   - Transactional models use `scope: "company"`.
   - `shared` models never have `many_to_one` relations pointing to `company` models.
4. **Optional Ed25519 Signing (Commercial / Locked Apps):**
   ```bash
   pnpm --filter @erp/server package:keygen -- --out-dir ./keys
   pnpm --filter @erp/server package:sign -- \
     --in your-app-1.0.0.smapp \
     --out your-app-1.0.0.signed.smapp \
     --key-id pub_xxxxxxxxxxxx \
     --publisher "Your Company" \
     --private-key ./keys/pub_xxxxxxxxxxxx.priv.pem \
     --locked --seal-scripts --requires-license
   ```
5. **Upload in Builder UI:**
   - Navigate to **Builder -> Packages -> Import `.smapp`**, review the dry-run plan (and warnings if any), and apply in topological dependency order.
