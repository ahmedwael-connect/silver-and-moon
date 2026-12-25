import {
  PRESET_APP_ICONS,
  SmappPackageSchema,
  type AppIconConfig,
  type PresetAppIcon,
  type ScriptTrigger,
  type SmappAction,
  type SmappDependency,
  type SmappField,
  type SmappModel,
  type SmappModelExtension,
  type SmappPackage,
  type SmappPermission,
  type SmappScript,
  type SmappSequence,
} from "@erp/shared";
import { transformSync } from "esbuild";
import type { AppDefinition, AppDependencyInput } from "./app.js";
import type { FieldDefinition, InlineSequenceOption } from "./fields.js";
import type { ActionDefinition, InlineHandler, ScriptDefinition, ScriptSource } from "./logic.js";
import type { ModelDefinition, ModelExtensionDefinition, ModelHooksSpec } from "./model.js";

const HOOK_TRIGGER_MAP: Readonly<Record<string, ScriptTrigger>> = {
  beforeCreate: "before_create",
  afterCreate: "after_create",
  beforeUpdate: "before_update",
  afterUpdate: "after_update",
  beforeDelete: "before_delete",
  afterDelete: "after_delete",
  fieldChange: "field_change",
  onLoad: "on_load",
  before_create: "before_create",
  after_create: "after_create",
  before_update: "before_update",
  after_update: "after_update",
  before_delete: "before_delete",
  after_delete: "after_delete",
  field_change: "field_change",
  on_load: "on_load",
};

const VALID_PRESET_ICONS: ReadonlySet<string> = new Set(PRESET_APP_ICONS);

function titleCase(apiName: string): string {
  return apiName
    .split("_")
    .filter((p) => p.length > 0)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(" ");
}

function clampApiName(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^[^a-z]+/, "")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");
  const base = cleaned.length > 0 ? cleaned : "item";
  return base.slice(0, 40);
}

/**
 * Strips common leading indentation from a multi-line function body so the
 * emitted LunarScript source is clean and readable.
 */
function dedent(text: string): string {
  const lines = text
    .replace(/^\r?\n/, "")
    .replace(/\s+$/, "")
    .split(/\r?\n/);
  if (lines.length === 0) return "";
  let minIndent = Number.POSITIVE_INFINITY;
  for (const line of lines) {
    if (line.trim().length === 0) continue;
    const match = /^(\s*)/.exec(line);
    const len = match ? (match[1]?.length ?? 0) : 0;
    if (len < minIndent) minIndent = len;
  }
  if (!Number.isFinite(minIndent) || minIndent === 0) {
    return lines.join("\n").trim();
  }
  return lines
    .map((line) => line.slice(minIndent))
    .join("\n")
    .trim();
}

/**
 * Finds the matching closing brace/bracket or top-level arrow `=>` respecting
 * strings, template literals, and comments.
 */
function findArrowIndex(fnSource: string): number {
  let parenDepth = 0;
  let braceDepth = 0;
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = 0; i < fnSource.length; i++) {
    const ch = fnSource[i];
    const next = fnSource[i + 1];
    if (inLineComment) {
      if (ch === "\n") inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === "*" && next === "/") {
        inBlockComment = false;
        i++;
      }
      continue;
    }
    if (inSingle) {
      if (ch === "\\") i++;
      else if (ch === "'") inSingle = false;
      continue;
    }
    if (inDouble) {
      if (ch === "\\") i++;
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (inTemplate) {
      if (ch === "\\") i++;
      else if (ch === "`") inTemplate = false;
      continue;
    }
    if (ch === "/" && next === "/") {
      inLineComment = true;
      i++;
      continue;
    }
    if (ch === "/" && next === "*") {
      inBlockComment = true;
      i++;
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      continue;
    }
    if (ch === "`") {
      inTemplate = true;
      continue;
    }
    if (ch === "(") parenDepth++;
    else if (ch === ")") parenDepth = Math.max(0, parenDepth - 1);
    else if (ch === "{") braceDepth++;
    else if (ch === "}") braceDepth = Math.max(0, braceDepth - 1);
    else if (ch === "=" && next === ">" && parenDepth === 0 && braceDepth === 0) {
      return i;
    }
  }
  return -1;
}

/**
 * Extracts the executable source body from an inline JS/TS function handler.
 */
export function extractHandlerBody(fn: InlineHandler): string {
  const raw = fn.toString().trim();
  const arrowIdx = findArrowIndex(raw);
  if (arrowIdx >= 0) {
    const afterArrow = raw.slice(arrowIdx + 2).trim();
    if (afterArrow.startsWith("{") && afterArrow.endsWith("}")) {
      return dedent(afterArrow.slice(1, -1));
    }
    return `return ${afterArrow};`;
  }

  const openBrace = raw.indexOf("{");
  const closeBrace = raw.lastIndexOf("}");
  if (openBrace >= 0 && closeBrace > openBrace) {
    return dedent(raw.slice(openBrace + 1, closeBrace));
  }

  throw new Error(`Unable to extract function body from handler: ${raw.slice(0, 80)}`);
}

/**
 * Validates script syntax with esbuild so broken scripts fail fast at compile time.
 */
export function validateScriptSyntax(source: string, scriptLabel: string, asModule = false): void {
  const trimmed = source.trim();
  if (trimmed.length === 0) return;
  const wrapped = asModule ? trimmed : `async function __sm_validate__() {\n${trimmed}\n}`;
  try {
    transformSync(wrapped, {
      loader: "ts",
      target: "es2022",
      sourcefile: `${scriptLabel}.ts`,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Syntax error in script "${scriptLabel}": ${msg}`, { cause: err });
  }
}

function resolveScriptSource(source: ScriptSource, label: string, asModule = false): string {
  const body = typeof source === "function" ? extractHandlerBody(source) : source;
  validateScriptSyntax(body, label, asModule);
  return body;
}

function parseInlineSequence(
  modelApiName: string,
  fieldApiName: string,
  fieldLabel: string,
  spec: InlineSequenceOption,
): SmappSequence {
  if (typeof spec === "string") {
    const hashMatch = /\{(#+)\}/.exec(spec);
    const padding = hashMatch?.[1]?.length ?? 4;
    const cleanedFormat = spec.replace(/\{#+\}/g, "");
    const name = clampApiName(`${modelApiName}_${fieldApiName}_seq`);
    return {
      name,
      label: `${fieldLabel} Sequence`,
      prefix: cleanedFormat,
      suffix: "",
      padding: Math.min(12, Math.max(1, padding)),
      step: 1,
      startValue: 1,
      resetPeriod: spec.includes("{YYYY}") ? "yearly" : "none",
      enabled: true,
    };
  }

  const fmt = spec.format ?? "";
  const hashMatch = /\{(#+)\}/.exec(fmt);
  const derivedPadding = hashMatch?.[1]?.length ?? 4;
  const derivedPrefix = fmt ? fmt.replace(/\{#+\}/g, "") : "";
  const name = clampApiName(spec.name ?? `${modelApiName}_${fieldApiName}_seq`);
  return {
    name,
    label: spec.label ?? `${fieldLabel} Sequence`,
    prefix: spec.prefix ?? derivedPrefix,
    suffix: spec.suffix ?? "",
    padding: Math.min(12, Math.max(1, spec.padding ?? derivedPadding)),
    step: spec.step ?? 1,
    startValue: spec.startValue ?? 1,
    resetPeriod: spec.resetPeriod ?? (fmt.includes("{YYYY}") ? "yearly" : "none"),
    enabled: spec.enabled ?? true,
  };
}

function compileField(
  fieldApiName: string,
  def: FieldDefinition<unknown>,
  modelApiName: string,
  sequences: SmappSequence[],
  seenSeqNames: Set<string>,
): SmappField {
  const label = def.label ?? titleCase(fieldApiName);
  const config: Record<string, unknown> = { ...def.config };

  if (def.inlineSequence !== undefined) {
    const seq = parseInlineSequence(modelApiName, fieldApiName, label, def.inlineSequence);
    if (!seenSeqNames.has(seq.name)) {
      sequences.push(seq);
      seenSeqNames.add(seq.name);
    }
    config.sequenceName = seq.name;
  }

  return {
    apiName: fieldApiName,
    label,
    type: def.type,
    required: def.required ?? false,
    unique: def.unique ?? false,
    config,
    ...(def.readableRoles !== undefined
      ? { readableRoles: def.readableRoles ? [...def.readableRoles] : null }
      : {}),
    ...(def.writableRoles !== undefined
      ? { writableRoles: def.writableRoles ? [...def.writableRoles] : null }
      : {}),
    ...(def.relation !== undefined ? { relation: { ...def.relation } } : {}),
  };
}

function compileHooks(
  modelApiName: string,
  hooks: ModelHooksSpec,
  targetScripts: SmappScript[],
): void {
  for (const [rawTrigger, source] of Object.entries(hooks)) {
    if (source === undefined) continue;
    const trigger = HOOK_TRIGGER_MAP[rawTrigger];
    if (!trigger) {
      throw new Error(
        `Unknown hook trigger "${rawTrigger}" on model "${modelApiName}". Expected one of: ${Object.keys(HOOK_TRIGGER_MAP).join(", ")}`,
      );
    }
    const scriptName = clampApiName(`${modelApiName}_${trigger}`);
    const sourceTs = resolveScriptSource(source, scriptName);
    targetScripts.push({
      name: scriptName,
      label: `${titleCase(modelApiName)} ${titleCase(trigger)}`,
      trigger,
      modelApiName,
      sourceTs,
      enabled: true,
    });
  }
}

function compileAction(
  def: ActionDefinition,
  fallbackModelApiName: string | undefined,
  fallbackName: string | undefined,
  targetScripts: SmappScript[],
): SmappAction {
  const modelApiName = def.modelApiName ?? fallbackModelApiName;
  if (!modelApiName) {
    throw new Error(`Action "${def.name}" is missing modelApiName`);
  }
  const name = def.name || fallbackName || "action";
  let scriptName = def.scriptName;
  if (def.handler !== undefined) {
    scriptName = scriptName ?? clampApiName(`${modelApiName}_${name}`);
    const sourceTs = resolveScriptSource(def.handler, scriptName);
    targetScripts.push({
      name: scriptName,
      label: def.label,
      trigger: "action",
      modelApiName,
      sourceTs,
      enabled: def.enabled ?? true,
    });
  }
  if (!scriptName) {
    throw new Error(
      `Action "${name}" on model "${modelApiName}" requires either scriptName or handler`,
    );
  }

  return {
    modelApiName,
    scriptName,
    name,
    label: def.label,
    placement: def.placement ?? "form",
    ...(def.formLocation !== undefined ? { formLocation: def.formLocation } : {}),
    variant: def.variant ?? "default",
    requiredPermission: def.requiredPermission ?? "update",
    allowedRoles: def.allowedRoles ? [...def.allowedRoles] : [],
    ...(def.visibilityExpr !== undefined ? { visibilityExpr: def.visibilityExpr } : {}),
    ...(def.confirmTitle !== undefined ? { confirmTitle: def.confirmTitle } : {}),
    ...(def.confirmMessage !== undefined ? { confirmMessage: def.confirmMessage } : {}),
    position: def.position ?? 0,
    enabled: def.enabled ?? true,
  };
}

function compileScriptDef(def: ScriptDefinition): SmappScript {
  const label = def.label ?? titleCase(def.name);
  if (def.sealed) {
    return {
      name: def.name,
      label,
      trigger: def.trigger,
      ...(def.modelApiName !== undefined ? { modelApiName: def.modelApiName } : {}),
      ...(def.watchFields !== undefined
        ? { watchFields: def.watchFields ? [...def.watchFields] : null }
        : {}),
      sealed: true,
      ...(def.compiledJs !== undefined ? { compiledJs: def.compiledJs } : {}),
      ...(def.sdkVersion !== undefined ? { sdkVersion: def.sdkVersion } : {}),
      enabled: def.enabled ?? true,
    };
  }

  const rawSource = def.handler !== undefined ? def.handler : (def.sourceTs ?? "");
  const sourceTs = resolveScriptSource(rawSource, def.name, def.trigger === "library");
  return {
    name: def.name,
    label,
    trigger: def.trigger,
    ...(def.modelApiName !== undefined ? { modelApiName: def.modelApiName } : {}),
    ...(def.watchFields !== undefined
      ? { watchFields: def.watchFields ? [...def.watchFields] : null }
      : {}),
    sourceTs,
    ...(def.sdkVersion !== undefined ? { sdkVersion: def.sdkVersion } : {}),
    enabled: def.enabled ?? true,
  };
}

function compileDependencies(deps: readonly AppDependencyInput[]): SmappDependency[] {
  return deps.map((dep) =>
    typeof dep === "string"
      ? { appApiName: dep, modelApiNames: [] }
      : { appApiName: dep.appApiName, modelApiNames: [...dep.modelApiNames] },
  );
}

function resolveIconConfig(appDef: AppDefinition): AppIconConfig | null | undefined {
  if (appDef.iconConfig !== undefined) return appDef.iconConfig;
  if (appDef.icon && VALID_PRESET_ICONS.has(appDef.icon)) {
    return {
      kind: "preset",
      icon: appDef.icon as PresetAppIcon,
      color: "#ffffff",
      bgColor: appDef.color ?? "#0f172a",
      pinned: true,
    };
  }
  return undefined;
}

function compileModel(
  modelDef: ModelDefinition,
  sequences: SmappSequence[],
  seenSeqNames: Set<string>,
  scripts: SmappScript[],
  actions: SmappAction[],
  permissions: SmappPermission[],
): SmappModel {
  const fields: SmappField[] = Object.entries(modelDef.fields).map(([apiName, fieldDef]) =>
    compileField(apiName, fieldDef, modelDef.apiName, sequences, seenSeqNames),
  );

  compileHooks(modelDef.apiName, modelDef.hooks, scripts);

  for (const [actionKey, actionDef] of Object.entries(modelDef.actions)) {
    actions.push(compileAction(actionDef, modelDef.apiName, actionKey, scripts));
  }

  for (const perm of modelDef.permissions) {
    permissions.push({ ...perm, modelApiName: modelDef.apiName });
  }

  const mergedSettings =
    modelDef.settings || modelDef.formLayout
      ? {
          ...(modelDef.settings ?? {}),
          ...(modelDef.formLayout ? { formLayout: modelDef.formLayout } : {}),
        }
      : undefined;

  return {
    apiName: modelDef.apiName,
    label: modelDef.label,
    scope: modelDef.scope,
    fields,
    ...(mergedSettings ? { settings: mergedSettings } : {}),
    indexes: [...modelDef.indexes],
  };
}

function compileModelExtension(
  ext: ModelExtensionDefinition,
  sequences: SmappSequence[],
  seenSeqNames: Set<string>,
): SmappModelExtension {
  const extScripts: SmappScript[] = [];
  const extActions: SmappAction[] = [];

  const fields: SmappField[] = Object.entries(ext.fields).map(([apiName, fieldDef]) =>
    compileField(apiName, fieldDef, ext.targetModelApiName, sequences, seenSeqNames),
  );

  compileHooks(ext.targetModelApiName, ext.hooks, extScripts);

  for (const s of ext.scripts) {
    extScripts.push(compileScriptDef(s));
  }

  for (const [actionKey, actionDef] of Object.entries(ext.actions)) {
    extActions.push(compileAction(actionDef, ext.targetModelApiName, actionKey, extScripts));
  }

  return {
    targetAppApiName: ext.targetAppApiName,
    targetModelApiName: ext.targetModelApiName,
    ...(fields.length > 0 ? { fields } : {}),
    ...(extScripts.length > 0 ? { scripts: extScripts } : {}),
    ...(extActions.length > 0 ? { actions: extActions } : {}),
    ...(ext.formLayoutPatches.length > 0 ? { formLayoutPatches: [...ext.formLayoutPatches] } : {}),
    ...(ext.viewDecorations.length > 0 ? { viewDecorations: [...ext.viewDecorations] } : {}),
    ...(ext.statButtons.length > 0 ? { statButtons: [...ext.statButtons] } : {}),
  };
}

/**
 * Compiles a TypeScript `AppDefinition` into a validated `SmappPackage`.
 */
export function compileAppDefinition(appDef: AppDefinition): SmappPackage {
  const sequences: SmappSequence[] = [...appDef.sequences];
  const seenSeqNames = new Set(sequences.map((s) => s.name));
  const scripts: SmappScript[] = [];
  const actions: SmappAction[] = [];
  const permissions: SmappPermission[] = [...appDef.permissions];

  const models = appDef.models.map((m) =>
    compileModel(m, sequences, seenSeqNames, scripts, actions, permissions),
  );

  for (const s of appDef.scripts) {
    scripts.push(compileScriptDef(s));
  }

  for (const a of appDef.actions) {
    actions.push(compileAction(a, undefined, undefined, scripts));
  }

  const modelExtensions = appDef.extensions.map((ext) =>
    compileModelExtension(ext, sequences, seenSeqNames),
  );

  const iconConfig = resolveIconConfig(appDef);

  const rawPackage: Record<string, unknown> = {
    formatVersion: appDef.formatVersion,
    manifest: {
      apiName: appDef.apiName,
      label: appDef.label,
      version: appDef.version,
      ...(appDef.sdkVersion !== undefined ? { sdkVersion: appDef.sdkVersion } : {}),
      ...(appDef.minPlatformVersion !== undefined
        ? { minPlatformVersion: appDef.minPlatformVersion }
        : {}),
      ...(appDef.category !== undefined ? { category: appDef.category } : {}),
      ...(appDef.description !== undefined ? { description: appDef.description } : {}),
      ...(appDef.author !== undefined ? { author: appDef.author } : {}),
      ...(iconConfig !== undefined ? { iconConfig } : {}),
      ...(appDef.defaultDashboardName !== undefined
        ? { defaultDashboardName: appDef.defaultDashboardName }
        : {}),
      exportedAt: appDef.exportedAt ?? new Date().toISOString(),
      ...(appDef.depends !== undefined ? { depends: [...appDef.depends] } : {}),
      dependencies: compileDependencies(appDef.dependencies),
    },
    models,
    ...(modelExtensions.length > 0 ? { modelExtensions } : {}),
    sequences,
    workflows: [...appDef.workflows],
    rules: [...appDef.rules],
    ...(appDef.recordRules.length > 0 ? { recordRules: [...appDef.recordRules] } : {}),
    scripts,
    actions,
    ...(appDef.activityTypes.length > 0 ? { activityTypes: [...appDef.activityTypes] } : {}),
    wizards: [...appDef.wizards],
    printTemplates: [...appDef.printTemplates],
    ...(appDef.emailTemplates.length > 0 ? { emailTemplates: [...appDef.emailTemplates] } : {}),
    dashboards: [...appDef.dashboards],
    schedules: [...appDef.schedules],
    ...(permissions.length > 0 ? { permissions } : {}),
    ...(appDef.menus.length > 0 ? { menus: [...appDef.menus] } : {}),
    ...(appDef.settingDefinitions.length > 0
      ? { settingDefinitions: [...appDef.settingDefinitions] }
      : {}),
    ...(appDef.savedViews.length > 0 ? { savedViews: [...appDef.savedViews] } : {}),
    ...(appDef.customViews.length > 0 ? { customViews: [...appDef.customViews] } : {}),
    ...(appDef.docConversions.length > 0 ? { docConversions: [...appDef.docConversions] } : {}),
    ...(appDef.automations.length > 0 ? { automations: [...appDef.automations] } : {}),
  };

  return SmappPackageSchema.parse(rawPackage);
}
