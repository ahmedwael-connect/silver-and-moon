---
id: dynamic-ui-and-libraries
title: Dynamic UI & Libraries
sidebar_position: 4
---

# Dynamic UI Overrides & Reusable Libraries

## Reusable Same-App Libraries (`lib:<name>`)

In Scripting v2 (`M16`), you can extract shared business logic into a script with `trigger: "library"` and import it from any other script in the **same app**:

```ts
// Script name: "pricing_lib", trigger: "library"
export function computeLineTotal(qty: number, unitPrice: string, discountPct: string): string {
  const gross = new Decimal(unitPrice).mul(qty);
  const discount = gross.mul(discountPct).div(100, 4, "HALF_UP");
  return gross.sub(discount).toFixed(2);
}
```

Consume it in a `before_create`, `before_update`, `field_change`, or `action` script:

```ts
import { computeLineTotal } from "lib:pricing_lib";

const total = computeLineTotal(2, "499.00", "10");
```

- **Limits:** Target library must have `enabled: true` in the same app. Max transitive import depth is `5` (`MAX_LIBRARY_IMPORT_DEPTH`), and circular imports are rejected at compile time.

## Dynamic Form Overrides (`on_load` & `field_change`)

Both `on_load` (`POST /data/:app/:model/on-load`) and `field_change` can dynamically adjust form fields without modifying metadata:

```ts
ui.setOptions("payment_terms", [
  { value: "net_15", label: "Net 15 Days" },
  { value: "net_30", label: "Net 30 Days" },
]);

ui.setDomain("warehouse_id", { op: "eq", field: "is_active", value: true });

ui.setFieldProps("credit_limit", {
  hidden: false,
  readOnly: true,
  required: true,
  label: "Approved Credit Limit",
});
```

## Action UI Effects (`action` Scripts)

Record actions and wizard submissions can emit up to `20` UI effects:

- `ui.toast(message, variant?)` (`"info" | "success" | "warning" | "error"`)
- `ui.navigate(path)` (safe relative path starting with `/`)
- `ui.refresh()`
- `ui.highlightField(field, message?)`
- `ui.confirm(title, message)`
- `ui.openWizard(wizardName, initialValues?)`

Actions can be placed in the primary form bar (`formLocation: "bar"`), inside the `...` More Menu (`formLocation: "menu"`), or `"both"` (`M20`), and can read company-scoped configuration via `settings.get(key, modelSlug?)` (`M21`).
