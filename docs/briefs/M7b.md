# Milestone Brief — M7b: Builder UI for Declarative Rules, Custom Actions & Transient Wizards

**Status:** In Progress  
**Depends on:** `M7a` (Script Editor, `6a39b57`), `M6b` (Wizards & `field_change`), `M6a` (Actions & UI Effects), `M5c` (Declarative Rules)  
**Scenario IDs:** `V57`–`V60` (pure web logic), `M25`–`M30` (E2E builder & runtime verification)  
**Zero new dependencies, zero DB migrations.**

---

## 1. Scope & Architecture

### 1.1 Placement

- **Model-scoped Rules & Actions:** Rendered as cards (`ModelRulesCard`, `ModelActionsCard`) on Model Detail (`/builder/apps/:app/models/:model`) alongside `ModelScriptsCard`.
- **App-scoped Wizards:** Top-level **"Wizards"** `NavLink` in `BuilderShell` (`/builder/wizards` list + `/builder/wizards/:wizardId` editor), matching the `/builder/scripts` pattern from `M7a`.

### 1.2 Shared Contracts (`packages/shared`)

- Export `RuleListResponseSchema` (`packages/shared/src/rules.ts`), `ActionListResponseSchema` (`packages/shared/src/actions.ts`), and `WizardListResponseSchema` (`packages/shared/src/wizards.ts`), matching the `{ data, page: { limit, offset, hasMore, total? } }` pagination shape returned by `/meta/rules`, `/meta/actions`, and `/meta/wizards`.

### 1.3 `ExpressionInput`

- Reusable monospace `dir="ltr"` input component (`apps/web/src/features/builder/automation/ExpressionInput.tsx`).
- Instant live syntax validation badge using `parseExpression` from `@erp/shared` (`validateExpressionLive`).
- Clickable model-field chips inserting field API names at the cursor (or appending cleanly).
- Collapsible syntax cheatsheet covering operators, functions, and literal syntax.

### 1.4 Declarative Rules Builder (`ModelRulesCard` & `RuleEditorDialog`)

- Lists rules bound to `modelId` with `kind` badge, `targetField` (or `watchField`), enable/disable toggle (`PATCH` with `baseRevision`), Edit, and Delete (confirmation dialog).
- Create/Edit dialog dynamically displays fields for `default`, `computed`, `on_change`, `validation`, `ui_condition`, uses `ExpressionInput` for `expression` and optional `conditionExpr`, and clears `catalogEtagCache` + invalidates `["catalog"]` on mutation.

### 1.5 Custom Actions Builder (`ModelActionsCard` & `ActionEditorDialog`)

- Lists actions bound to `modelId` with placement/variant badges, link to `/builder/scripts/:scriptId`, enable/disable toggle, Edit, and Delete.
- Create/Edit dialog selects an `action`-trigger script (filtered to `appId`), placement (`form`/`list`/`both`), variant (`default`/`secondary`/`destructive`), required permission (`read`/`create`/`update`/`delete`), allowed roles, optional `visibilityExpr` (`ExpressionInput`), optional confirm title/message, position, and clears `catalogEtagCache` + invalidates `["catalog"]` on mutation.

### 1.6 Transient Wizards Builder & Live Modal Preview

- `/builder/wizards` (`builder-wizards.tsx`): filter by App & Enabled, enable/disable toggle, Delete, "New Wizard" dialog (`CreateWizardDialog`) navigating to `/builder/wizards/:wizardId`.
- `/builder/wizards/:wizardId` (`builder-wizard-editor.tsx`): Title, Description, Submit Label, Linked `action` Script selector, Allowed Roles, Enabled toggle, Save with `baseRevision` conflict handling + `UnsavedChangesContext` guard, Delete, Transient Fields table reusing `FieldEditorDialog` (`FIELD_CONFIG_EDITORS`, all 8 field types) with keyboard Move up / Move down buttons, and "Preview Wizard" button opening `WizardPreviewModal`.
- `WizardPreviewModal.tsx`: renders a non-submitting live modal preview using the real `FIELD_WIDGETS` / `buildFormSchema` rendering for all configured `WizardField`s; for `many_to_one` fields, renders a clean disabled/placeholder relation input in preview mode so it works inside `/builder` without `/c/:companyCode`.

---

## 2. Scenario Matrix

| ID    | Surface  | Description                                                                                                                                |
| ----- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `V57` | Web Unit | `validateExpressionLive` validates valid/invalid/empty expressions via `@erp/shared` `parseExpression`                                     |
| `V58` | Web Unit | `validateRuleForm` & `buildRulePayload` enforce `RuleKind`-specific requirements                                                           |
| `V59` | Web Unit | `parseRolesInput` & `buildActionPayload` normalize roles, optional expressions, and confirmation fields                                    |
| `V60` | Web Unit | `draftFieldToWizardField`, `wizardFieldToDraftField`, and `reorderWizardFields` bridge `FieldEditorDialog` with `WizardField[]`            |
| `M25` | E2E      | Model Detail: Create, edit, toggle, and delete a declarative `computed` rule via `ExpressionInput` and verify runtime calculation          |
| `M26` | E2E      | Model Detail: Create, edit, toggle, and delete a custom `form` action linked to an `action` script and verify runtime execution            |
| `M27` | E2E      | Wizards Builder: Create wizard, add transient fields via `FieldEditorDialog`, reorder with Move up/down, save, and open Live Modal Preview |
| `M28` | E2E      | Non-admin user receives `403` on `/builder/wizards`                                                                                        |
| `M29` | E2E      | English (LTR) `@axe-core/playwright` WCAG AA audit on Model Detail (rules/actions) & Wizard Editor + Preview                               |
| `M30` | E2E      | Arabic (RTL) `@axe-core/playwright` WCAG AA audit on Model Detail & Wizard Editor with `dir="ltr"` `ExpressionInput`                       |
