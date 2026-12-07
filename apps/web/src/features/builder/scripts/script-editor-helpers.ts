import { ApiNameSchema, type ScriptDto, type ScriptTrigger } from "@erp/shared";

export const SCRIPT_STARTER_TEMPLATES: Record<ScriptTrigger, string> = {
  before_create: [
    "// Runs before a new record is inserted (inside the transaction).",
    "// Return an object of field overrides, or call abort() to cancel.",
    'log.info("before_create", ctx.record);',
    "return {};",
  ].join("\n"),
  after_create: [
    "// Runs after a new record is inserted (inside the transaction).",
    'log.info("after_create", ctx.record.id);',
  ].join("\n"),
  before_update: [
    "// Runs before an existing record is updated (inside the transaction).",
    "// Compare ctx.record and ctx.previous, and return field overrides.",
    'log.info("before_update", ctx.record.id);',
    "return {};",
  ].join("\n"),
  after_update: [
    "// Runs after a record is updated (inside the transaction).",
    'log.info("after_update", ctx.record.id);',
  ].join("\n"),
  before_delete: [
    "// Runs before a record is deleted (inside the transaction).",
    '// Call abort("CANNOT_DELETE", "Reason") to prevent deletion.',
    'log.info("before_delete", ctx.record.id);',
  ].join("\n"),
  after_delete: [
    "// Runs after a record is deleted (inside the transaction).",
    'log.info("after_delete", ctx.record.id);',
  ].join("\n"),
  field_change: [
    "// Runs in read-only mode when a watched field changes in the form.",
    "// Return field values to update in the UI, and optionally call ui.toast/highlightField.",
    'log.info("field_change", ctx.changedField);',
    "return {};",
  ].join("\n"),
  action: [
    "// Runs when a custom action button or wizard is submitted.",
    "// Use db.* for data writes and ui.* for toast/navigate/refresh/openWizard.",
    'ui.toast("Action completed", "success");',
    "return { ok: true };",
  ].join("\n"),
  scheduled: [
    "// Runs asynchronously in a background job or on a UTC cron schedule.",
    "// Access ctx.payload for job input and use db.* / seq.next() / jobs.enqueue().",
    'log.info("Scheduled/background script running", ctx.payload);',
    "return { ok: true };",
  ].join("\n"),
  library: [
    "// Reusable same-app library module.",
    '// Import from other scripts in this app via: import { helper } from "lib:<name>";',
    "export function formatCode(prefix: string, id: string): string {",
    "  return `${prefix}-${id}`;",
    "}",
  ].join("\n"),
  on_load: [
    "// Runs in read-only mode when a record form opens.",
    "// Use ui.setOptions(), ui.setDomain(), ui.setFieldProps() and return initial field values.",
    'log.info("on_load", ctx.record);',
    "return {};",
  ].join("\n"),
};

export type ParseSampleJsonResult =
  | { ok: true; value: Record<string, unknown> }
  | { ok: false; errorKey: "invalidJson" | "mustBeObject" };

export function parseSampleJsonObject(raw: string): ParseSampleJsonResult {
  const trimmed = raw.trim();
  if (trimmed === "") {
    return { ok: true, value: {} };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { ok: false, errorKey: "invalidJson" };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { ok: false, errorKey: "mustBeObject" };
  }
  return { ok: true, value: parsed as Record<string, unknown> };
}

export type ParseWatchFieldsResult =
  { ok: true; value: string[] | null } | { ok: false; invalidField: string };

export function parseWatchFieldsInput(raw: string): ParseWatchFieldsResult {
  const parts = raw
    .split(",")
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
  if (parts.length === 0) {
    return { ok: true, value: null };
  }
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const part of parts) {
    const check = ApiNameSchema.safeParse(part);
    if (!check.success) {
      return { ok: false, invalidField: part };
    }
    if (!seen.has(part)) {
      seen.add(part);
      unique.push(part);
    }
  }
  return { ok: true, value: unique };
}

export interface ScriptEditorDraft {
  label: string;
  sourceTs: string;
  enabled: boolean;
  watchFields: string[] | null;
}

export function isScriptDirty(saved: ScriptDto, draft: ScriptEditorDraft): boolean {
  if (saved.label !== draft.label) return true;
  if (saved.sourceTs !== draft.sourceTs) return true;
  if (saved.enabled !== draft.enabled) return true;
  const savedWatch = saved.watchFields ?? null;
  const draftWatch = draft.watchFields ?? null;
  if (savedWatch === null && draftWatch === null) return false;
  if (savedWatch === null || draftWatch === null) return true;
  if (savedWatch.length !== draftWatch.length) return true;
  return savedWatch.some((item, idx) => item !== draftWatch[idx]);
}

export const MONACO_TS_DIAGNOSTICS_OPTIONS = {
  noSemanticValidation: false,
  noSyntaxValidation: false,
  // 1108: "A 'return' statement can only be used within a function body."
  // Scripts are wrapped inside __sm_script_entry(...) at compile time.
  diagnosticCodesToIgnore: [1108],
} as const;
