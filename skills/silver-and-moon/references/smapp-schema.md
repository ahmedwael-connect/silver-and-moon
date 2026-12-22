# Silver & Moon `.smapp` Schema Reference (`formatVersion: 1 | 2`)

Verified against `packages/shared/src/packages.ts`, `compat.ts`, `app-menus.ts`, `app-settings.ts`, `metadata.ts`, `rules.ts`, `actions.ts`, `wizards.ts`, `analytics.ts`, `print-templates.ts`, `sequences.ts`, and `starter-apps/*.smapp`.

---

## 1. Naming & Format Rules

- **`ApiNameSchema`:** `/^[a-z][a-z0-9_]{0,39}$/` (lowercase letter followed by `[a-z0-9_]`, max 40 chars).
- **Reserved field names:** `id`, `created_at`, `updated_at`, `created_by`, `updated_by` (plus `company_id` on `company`-scoped models).
- **Canonical JSON:** `canonicalizeSmappJson` sorts all object keys alphabetically.

Top-level object (`SmappPackageSchema`):

```json
{
  "formatVersion": 2,
  "manifest": { ... },
  "models": [],
  "sequences": [],
  "workflows": [],
  "rules": [],
  "scripts": [],
  "actions": [],
  "activityTypes": [],
  "wizards": [],
  "printTemplates": [],
  "dashboards": [],
  "schedules": [],
  "permissions": [],
  "menus": [],
  "settingDefinitions": []
}
```

- `formatVersion`: `1` (legacy, auto-migrated on import) or `2` (`v2.0.0` canonical export format).
- `signature`: optional Ed25519 signature added by `package:sign`.

---

## 2. `manifest` (`SmappManifestSchema`)

```json
{
  "apiName": "pos",
  "label": "Point of Sale",
  "version": "2.0.0",
  "sdkVersion": "2.0",
  "minPlatformVersion": "2.0.0",
  "category": "Retail",
  "description": "Retail POS register and receipts",
  "author": "Silver & Moon",
  "exportedAt": "2026-12-14T00:00:00.000Z",
  "iconConfig": {
    "kind": "preset",
    "icon": "ShoppingCart",
    "color": "#ffffff",
    "bgColor": "#0f172a"
  },
  "depends": ["contacts"],
  "dependencies": [{ "appApiName": "contacts", "modelApiNames": ["contact"] }]
}
```

- `version` / `minPlatformVersion`: strict semver `/^\d+\.\d+\.\d+$/`.
- `sdkVersion`: `"1.0" | "1.5" | "2.0"` (optional; defaults to `"2.0"` for `formatVersion: 2`, `"1.5"` for `formatVersion: 1`).
- `category`: optional string (max 80 chars) used by the App Gallery (`/builder/gallery`).
- `depends`: optional `string[]` shorthand of app `apiName`s (used by App Gallery & exploded folders).
- `iconConfig` (nullable/optional):
  - **Preset:** `{ "kind": "preset", "icon": "<PresetAppIcon>", "color": "#rrggbb", "bgColor": "#rrggbb" }` (e.g. `AppWindow`, `Box`, `Calculator`, `Coins`, `CreditCard`, `Package`, `Receipt`, `ShoppingBag`, `ShoppingCart`, `Store`, `Users`, `Warehouse`, `Wrench`).
  - **Upload:** `{ "kind": "upload", "mimeType": "image/png" | "image/webp" | "image/jpeg", "dataBase64": "...", "bgColor"?: "#rrggbb" }` (max 256 KiB raw).
- `dependencies`: `{ appApiName, modelApiNames: string[] }[]`.

---

## 3. `models` (`SmappModelSchema`)

```json
{
  "apiName": "pos_order",
  "label": "POS Order",
  "scope": "company",
  "fields": [ ... ],
  "settings": {
    "displayFieldApiName": "order_number",
    "defaultColumnApiNames": ["order_number", "customer", "total", "status"],
    "softDelete": true,
    "formLayout": {
      "headerFields": ["order_number", "status"],
      "sections": [
        { "id": "main", "title": "Order Details", "collapsed": false, "fields": ["customer", "order_date"] }
      ],
      "tabs": [
        { "id": "lines_tab", "title": "Lines", "fields": ["lines"] }
      ]
    }
  },
  "indexes": [
    { "name": "idx_order_date", "fieldApiNames": ["order_date"], "isUnique": false }
  ]
}
```

- `scope`: `"company"` (isolated via `company_id` + `FORCE ROW LEVEL SECURITY`) or `"shared"` (global).
- `settings.defaultColumnApiNames`: `1..12` field `apiName`s.
- `settings.formLayout`: `headerFields` (max 20), `sections` (max 30, each up to 100 `fields`), `tabs` (max 20, each up to 100 `fields`). Note: `.smapp` uses `headerFields` and `fields` (API names), whereas runtime `ModelSettings` uses `headerFieldIds` / `fieldIds`.
- `indexes`: max 6 `fieldApiNames` per index.

### The 10 Field Types (`FIELD_TYPES`) & `config`

| `type`         | Wire Value                   | Allowed `config.widget`                                          | Notes & `config` / `relation`                                                                                                                                                                                                                                                                                    |
| -------------- | ---------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `text`         | `string`                     | `text`, `textarea`, `richtext`, `email`, `url`, `phone`, `color` | `{ defaultValue?, widget?, style? }`                                                                                                                                                                                                                                                                             |
| `number`       | `number` (safe int)          | `number`, `progress`                                             | Stored as `BIGINT`. `{ defaultValue?, widget?, style? }`                                                                                                                                                                                                                                                         |
| `decimal`      | `string` (never float)       | `decimal`, `currency`, `progress`                                | `{ precision?: 18, scale?: 4, defaultValue?, widget?, style? }`                                                                                                                                                                                                                                                  |
| `boolean`      | `boolean`                    | `checkbox`, `switch`                                             | `{ defaultValue?, widget?, style? }`                                                                                                                                                                                                                                                                             |
| `date`         | `string` (`YYYY-MM-DD`)      | `date`                                                           | Calendar date string. `{ defaultValue?, widget?, style? }`                                                                                                                                                                                                                                                       |
| `datetime`     | `string` (ISO 8601 UTC)      | `datetime`                                                       | Stored as `TIMESTAMPTZ`. `{ defaultValue?, widget?, style? }`                                                                                                                                                                                                                                                    |
| `select`       | `string`                     | `select`, `radio`, `pills`, `badge`                              | `{ options: [{ value, label }], defaultValue?, widget?, style? }`                                                                                                                                                                                                                                                |
| `many_to_one`  | `string` (UUID)              | `many_to_one`                                                    | Requires `relation: { targetAppApiName, targetModelApiName, onDelete: "restrict" \| "set_null" \| "cascade", kind?: "many_to_one", domain?: FilterNode \| null }`                                                                                                                                                |
| `one_to_many`  | virtual array on nested save | `table`, `cards`                                                 | Requires `relation: { targetAppApiName, targetModelApiName, kind: "one_to_many", inverseFieldApiName, onDelete: "cascade" \| "restrict" \| "set_null", columns?: string[], sumColumns?: string[], domain?: FilterNode \| null, allowLinkExisting?: boolean, allowCreateNew?: boolean, allowReassign?: boolean }` |
| `many_to_many` | `string[]` (UUIDs)           | `tags`, `checkboxes`                                             | Requires `relation: { targetAppApiName, targetModelApiName, kind: "many_to_many", onDelete: "cascade" \| "restrict" \| "set_null", domain?: FilterNode \| null }`                                                                                                                                                |

`config.style` (`FieldDisplayStyleSchema`):
`{ width?: "half" | "full", height?: "compact" | "normal" | "tall", fontSize?: "normal" | "large" | "hero" }` (strict object).

---

## 4. `sequences`, `workflows`, `rules`

### `sequences` (`SmappSequenceSchema`)

`{ name, label, prefix?, suffix?, padding? (1..12, default 4), step? (1..1000, default 1), startValue? (default 1), resetPeriod?: "none" | "yearly" | "monthly", enabled? }`
Tokens in `prefix`/`suffix`: `{YYYY}`, `{YY}`, `{MM}`.

### `workflows` (`SmappWorkflowSchema`)

`{ modelApiName, fieldApiName, initialState, lockedStates: string[], transitions: [...], enabled? }`
Each transition: `{ name, label, fromStates: string[], toState, variant?: "default" | "secondary" | "destructive", allowedRoles?: string[], guardExpr?: string | null, confirmTitle?: string | null, confirmMessage?: string | null, scriptName?: string | null }`.

### `rules` (`SmappRuleSchema`)

`{ modelApiName, name, label, kind: "default" | "computed" | "on_change" | "validation" | "ui_condition", targetField?, watchField?, expression, conditionExpr?, message?, uiEffect?: "hidden" | "readonly", enabled? }`

Expression AST (`MAX_EXPRESSION_LENGTH = 2000`, `MAX_EXPRESSION_AST_DEPTH = 20`):

- Operators: `!`, `-`, `+`, `*`, `/`, `<`, `<=`, `>`, `>=`, `==`, `!=`, `&&`, `||`, `cond ? a : b`
- Functions: `round(val, scale?)`, `abs(val)`, `min(...)`, `max(...)`, `coalesce(...)`, `isEmpty(val)`, `concat(...)`, `lower(s)`, `upper(s)`, `len(s)`

---

## 5. `scripts`, `actions`, `wizards`

### `scripts` (`SmappScriptSchema`)

`{ name, label, trigger, modelApiName?: string | null, watchFields?: string[] | null, sealed?: boolean, sourceTs?: string, compiledJs?: string, sdkVersion?: "1.0" | "1.5" | "2.0", enabled?: boolean }`
Non-sealed scripts must provide `sourceTs`.

### `actions` (`SmappActionSchema`)

`{ modelApiName, scriptName, name, label, placement?: "form" | "list" | "both", formLocation?: "bar" | "menu" | "both", variant?: "default" | "secondary" | "destructive", requiredPermission?: "read" | "create" | "update" | "delete", allowedRoles?: string[], visibilityExpr?: string | null, confirmTitle?: string | null, confirmMessage?: string | null, position?: number, enabled?: boolean }`
(`formLocation: "menu"` places the action inside the record form's `...` dropdown menu; `"bar"` places it in the primary button bar; `"both"` shows it in both.)

### `wizards` (`SmappWizardSchema`)

`{ scriptName, name, title, description?: string | null, submitLabel?: string | null, fields: [{ apiName, label, type, required?, config? }], allowedRoles?: string[], enabled?: boolean }`

---

## 6. `printTemplates`, `dashboards`, `schedules`, `permissions`

### `printTemplates` (`SmappPrintTemplateSchema`)

`{ modelApiName, name, label, htmlTemplate, css?: string | null, paperSize?: "A4" | "Letter", orientation?: "portrait" | "landscape", direction?: "auto" | "ltr" | "rtl", enabled?: boolean }`
Mustache syntax: `{{record.field}}`, `{{#if ...}}...{{else}}...{{/if}}`, `{{#each items}}...{{/each}}`.

### `dashboards` (`SmappDashboardSchema`)

`{ name, label, description?: string | null, widgets: [...], allowedRoles?: string[], enabled?: boolean }`
Widget (`DashboardWidgetSchema`, max 24):
`{ id, type: "kpi" | "bar" | "donut" | "table", title, appApiName, modelApiName, groupBy?, dateBucket?: "day" | "month" | "year", metric: { fn: "count" | "sum" | "avg" | "min" | "max", field?, alias }, metrics?, limit? }`

### `schedules` (`SmappScheduleSchema`)

`{ scriptName, name, label, cronExpr: "<5-field UTC cron>", payload?: {}, maxAttempts?: 1..20 (default 3), enabled?: boolean }`

### `permissions` (`SmappPermissionSchema[]`, optional)

`[{ role, modelApiName, canRead, canCreate, canUpdate, canDelete }]`

---

## 7. `menus`, `settingDefinitions`, `activityTypes` (`v2.0.0`)

### `menus` (`SmappMenuNodeSchema[]`, optional, M21)

`[{ key, parentKey?: string | null, kind: "group" | "model" | "dashboard" | "url", label, labelAr?: string | null, icon?: string | null, modelApiName?: string | null, dashboardName?: string | null, targetUrl?: string | null, sequence?: number }]`

### `settingDefinitions` (`SmappSettingDefinitionSchema[]`, optional, M21)

`[{ modelApiName?: string | null, key, label, labelAr?: string | null, description?: string | null, fieldType: "text" | "number" | "decimal" | "boolean" | "select", options?: [{ value, label }], defaultValue?: unknown, groupName?: string | null, sequence?: number }]`

### `activityTypes` (`SmappActivityTypeSchema[]`, optional, M20)

`[{ modelApiName, name, label, icon?: string, color?: string, defaultDueDays?: number, scriptName?: string | null, isDefault?: boolean, enabled?: boolean, position?: number }]`

---

## 8. Exploded App Folders (M25 App Gallery)

Instead of a single `.smapp` JSON file, apps can be authored as an exploded folder for version control:

```text
my_app/
├── manifest.json       # Flat ({ apiName, label, version, sdkVersion: "2.0", depends, models, ... }) OR full .smapp object
└── scripts/
    ├── lib_helpers.ts  # Optional header: // @trigger library
    └── on_order.ts     # Headers: // @trigger before_create  and  // @model pos_order
```

- Supported script headers: `// @trigger <trigger>` (defaults to `library` if filename starts with `lib_`, otherwise `action`) and `// @model <modelApiName>`.
- Validate exploded folders directly with `pnpm smapp:validate path/to/my_app/`.

---

## `v2.2.0` Lunar Workbench Additions (`M32`–`M39`)

### Composite `displayTemplate` & Smart `statButtons` (`model.settings`)

```json
{
  "settings": {
    "displayFieldApiName": "name",
    "displayTemplate": "{code} — {name}",
    "statButtons": [
      {
        "appApiName": "contacts",
        "modelApiName": "contact",
        "filterFieldApiName": "account_id",
        "label": "Contacts",
        "icon": "users",
        "position": 1
      }
    ]
  }
}
```

### First-Class `image` / `file` Fields & Modern Widgets

- `type: "image"` with optional `config.shape: "square" | "circle"`, `maxSizeBytes`, `allowedMimeTypes`.
- `type: "file"` with optional `maxSizeBytes`, `allowedMimeTypes`.
- `decimal` widgets: `"decimal" | "currency" | "progress" | "percentage" | "rating"` (use `currencyCode: "EGP"` with `"currency"`).
- `number` widgets: `"number" | "progress" | "percentage" | "rating"`.
- `select` widgets: `"select" | "radio" | "pills" | "badge"` with per-option `color`: `"default" | "success" | "warning" | "info" | "destructive" | "secondary"`.
- `boolean` widgets: `"checkbox" | "switch"`.
- `displayStyle` (Visual Form Studio): `{ width: "half" | "full", height: "compact" | "normal" | "tall", fontSize: "normal" | "large" | "hero" }`.

### Packaged Shared `savedViews` (`formatVersion: 2`)

Exported from `_sys_saved_views` where `scope === "company"` (personal and role views are excluded) and upserted idempotently on install/upgrade without touching user personal views:

```json
{
  "savedViews": [
    {
      "modelApiName": "sales_order",
      "name": "orders_pipeline",
      "label": "Orders Pipeline",
      "isDefault": true,
      "config": {
        "viewMode": "kanban",
        "groupBy": "status",
        "sort": [{ "field": "order_date", "direction": "desc" }]
      }
    }
  ]
}
```

### Runtime Highlights Referenced by Packages

- **Row-Level Record Rules (`recordRules`) & Field-Level Permissions (`readableRoles` / `writableRoles`)** (`M32`).
- **1-Hop Dot-Path Filters & Print Template Expressions** (`{{customer_id.full_name}}`) (`M35`).
- **Group-By Subtotals, 2D Pivot & Split Preview** (`M35`).
- **Kanban / Calendar Overhaul & Spreadsheet Edit Grid** (`M36`).
- **Visual Form Studio & Visual Workflow Pipeline Editor** (`M37`).
- **Native Excel (`.xlsx`) Import/Export** with column mapping wizard & upsert-by-key (`M38`).
