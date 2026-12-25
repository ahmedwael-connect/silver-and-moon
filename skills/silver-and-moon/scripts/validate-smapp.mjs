#!/usr/bin/env node
import console from "node:console";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";
import { compileScriptSource } from "../../../apps/server/dist/scripting/compiler.js";
import {
  extractDisplayTemplatePlaceholders,
  FieldUiConditionsSchema,
  SmappPackageSchema,
  validateModelFormulas,
  WIDGETS_BY_FIELD_TYPE,
} from "../../../packages/shared/dist/index.js";

/**
 * Formats a Zod issue list into concise, actionable path-prefixed messages.
 */
function formatZodIssues(issues) {
  return issues.map((issue) => {
    const loc = issue.path.length > 0 ? issue.path.join(".") : "(root)";
    return `${loc}: ${issue.message}`;
  });
}

function collectDependencyNames(manifest) {
  const names = new Set();
  for (const dep of manifest.depends ?? []) {
    if (typeof dep === "string" && dep.length > 0) {
      names.add(dep);
    }
  }
  for (const dep of manifest.dependencies ?? []) {
    if (dep && typeof dep.appApiName === "string" && dep.appApiName.length > 0) {
      names.add(dep.appApiName);
    }
  }
  return [...names];
}

/**
 * Computes topological install order for a set of parsed `.smapp` packages
 * and detects dependency cycles.
 */
function computeTopologicalOrder(packages) {
  const byName = new Map();
  for (const pkg of packages) {
    byName.set(pkg.manifest.apiName, pkg);
  }

  const inDegree = new Map();
  const dependents = new Map();

  for (const pkg of packages) {
    const name = pkg.manifest.apiName;
    const uniqueDeps = new Set(
      collectDependencyNames(pkg.manifest).filter((dep) => dep !== name && byName.has(dep)),
    );
    inDegree.set(name, uniqueDeps.size);
    for (const dep of uniqueDeps) {
      const list = dependents.get(dep) ?? [];
      list.push(name);
      dependents.set(dep, list);
    }
  }

  const ready = [...inDegree.entries()]
    .filter(([, deg]) => deg === 0)
    .map(([name]) => name)
    .sort((a, b) => a.localeCompare(b));

  const order = [];
  while (ready.length > 0) {
    const current = ready.shift();
    if (!current) break;
    order.push(current);

    for (const depName of dependents.get(current) ?? []) {
      const nextDeg = (inDegree.get(depName) ?? 0) - 1;
      inDegree.set(depName, nextDeg);
      if (nextDeg === 0) {
        ready.push(depName);
        ready.sort((a, b) => a.localeCompare(b));
      }
    }
  }

  const cycleApps = [...inDegree.entries()]
    .filter(([, deg]) => deg > 0)
    .map(([name]) => name)
    .sort((a, b) => a.localeCompare(b));

  return { order, cycleApps };
}

/**
 * Parses `// @trigger <trigger>` and `// @model <modelApiName>` headers from
 * an exploded app folder script file (`scripts/<name>.ts`).
 */
function parseFolderScriptMetadata(fileName, source) {
  const baseName = fileName.replace(/\.ts$/, "");
  const triggerMatch = /^\/\/\s*@trigger\s+([a-z_]+)/m.exec(source);
  const modelMatch = /^\/\/\s*@model\s+([a-z_][a-z0-9_]*)/m.exec(source);
  const trigger = triggerMatch?.[1] ?? (baseName.startsWith("lib_") ? "library" : "action");
  const modelApiName = modelMatch?.[1] ?? null;
  return { name: baseName, trigger, modelApiName };
}

/**
 * Normalizes an exploded app folder (`manifest.json` + `scripts/*.ts`) into a
 * raw `.smapp` object ready for `SmappPackageSchema.safeParse`.
 */
function loadExplodedAppFolder(folderPath) {
  const manifestPath = path.join(folderPath, "manifest.json");
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Missing manifest.json in app folder: ${folderPath}`);
  }
  const rawJson = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  if (typeof rawJson !== "object" || rawJson === null) {
    throw new Error(`Invalid manifest.json in app folder: ${folderPath}`);
  }

  const scriptsDir = path.join(folderPath, "scripts");
  const folderScripts = [];
  if (fs.existsSync(scriptsDir) && fs.statSync(scriptsDir).isDirectory()) {
    const files = fs
      .readdirSync(scriptsDir)
      .filter((f) => f.endsWith(".ts"))
      .sort((a, b) => a.localeCompare(b));
    for (const file of files) {
      const sourceTs = fs.readFileSync(path.join(scriptsDir, file), "utf8");
      const meta = parseFolderScriptMetadata(file, sourceTs);
      folderScripts.push({
        name: meta.name,
        label: meta.name,
        trigger: meta.trigger,
        modelApiName: meta.modelApiName,
        sourceTs,
        enabled: true,
      });
    }
  }

  const obj = rawJson;
  if ("manifest" in obj && typeof obj.manifest === "object" && obj.manifest !== null) {
    const existingScripts = Array.isArray(obj.scripts) ? obj.scripts : [];
    const byName = new Map(existingScripts.map((s) => [s.name, s]));
    for (const fsScript of folderScripts) {
      byName.set(fsScript.name, fsScript);
    }
    return {
      ...obj,
      scripts: [...byName.values()],
    };
  }

  const dependsList = Array.isArray(obj.depends)
    ? obj.depends.filter((d) => typeof d === "string")
    : [];
  const dependencies = Array.isArray(obj.dependencies)
    ? obj.dependencies
    : dependsList.map((appApiName) => ({ appApiName, modelApiNames: [] }));

  return {
    formatVersion: typeof obj.formatVersion === "number" ? obj.formatVersion : 2,
    manifest: {
      apiName: obj.apiName,
      label: obj.label,
      version: obj.version,
      ...(obj.sdkVersion !== undefined ? { sdkVersion: obj.sdkVersion } : {}),
      ...(obj.minPlatformVersion !== undefined
        ? { minPlatformVersion: obj.minPlatformVersion }
        : {}),
      ...(obj.category !== undefined ? { category: obj.category } : {}),
      ...(obj.description !== undefined ? { description: obj.description } : {}),
      ...(obj.author !== undefined ? { author: obj.author } : {}),
      ...(obj.iconConfig !== undefined ? { iconConfig: obj.iconConfig } : {}),
      exportedAt: typeof obj.exportedAt === "string" ? obj.exportedAt : new Date(0).toISOString(),
      ...(dependsList.length > 0 ? { depends: dependsList } : {}),
      dependencies,
    },
    models: Array.isArray(obj.models) ? obj.models : [],
    rules: Array.isArray(obj.rules) ? obj.rules : [],
    actions: Array.isArray(obj.actions) ? obj.actions : [],
    scripts: folderScripts,
    sequences: Array.isArray(obj.sequences) ? obj.sequences : [],
    wizards: Array.isArray(obj.wizards) ? obj.wizards : [],
    workflows: Array.isArray(obj.workflows) ? obj.workflows : [],
    printTemplates: Array.isArray(obj.printTemplates) ? obj.printTemplates : [],
    dashboards: Array.isArray(obj.dashboards) ? obj.dashboards : [],
    schedules: Array.isArray(obj.schedules) ? obj.schedules : [],
    permissions: Array.isArray(obj.permissions) ? obj.permissions : undefined,
    menus: Array.isArray(obj.menus) ? obj.menus : [],
    settingDefinitions: Array.isArray(obj.settingDefinitions) ? obj.settingDefinitions : [],
    activityTypes: Array.isArray(obj.activityTypes) ? obj.activityTypes : [],
    ...(Array.isArray(obj.savedViews) ? { savedViews: obj.savedViews } : {}),
    ...(Array.isArray(obj.customViews) ? { customViews: obj.customViews } : {}),
    ...(Array.isArray(obj.modelExtensions) ? { modelExtensions: obj.modelExtensions } : {}),
  };
}

/**
 * Validates one or more `.smapp` files or exploded app folders (`manifest.json` +
 * `scripts/*.ts`) for schema conformance, embedded script compilation (including
 * `lib:<name>` bundling), and cross-app dependency order.
 */
export async function validateSmappFiles(filePaths) {
  const results = [];
  const parsedEntries = [];
  const globalErrors = [];

  if (!Array.isArray(filePaths) || filePaths.length === 0) {
    globalErrors.push("No .smapp file or app folder paths provided.");
    return { ok: false, results, installOrder: [], globalErrors };
  }

  for (const rawPath of filePaths) {
    const resolvedPath = path.resolve(rawPath);
    const entryResult = {
      filePath: rawPath,
      appApiName: null,
      version: null,
      scriptCount: 0,
      errors: [],
      warnings: [],
    };

    if (!fs.existsSync(resolvedPath)) {
      entryResult.errors.push(`File not found: ${rawPath}`);
      results.push(entryResult);
      continue;
    }

    let rawJson;
    try {
      const stat = fs.statSync(resolvedPath);
      if (stat.isDirectory()) {
        rawJson = loadExplodedAppFolder(resolvedPath);
      } else {
        const text = fs.readFileSync(resolvedPath, "utf8");
        rawJson = JSON.parse(text);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      entryResult.errors.push(`Invalid JSON: ${msg}`);
      results.push(entryResult);
      continue;
    }

    const parsed = SmappPackageSchema.safeParse(rawJson);
    if (!parsed.success) {
      for (const issueMsg of formatZodIssues(parsed.error.issues)) {
        entryResult.errors.push(`Schema validation failed — ${issueMsg}`);
      }
      results.push(entryResult);
      continue;
    }

    const pkg = parsed.data;
    entryResult.appApiName = pkg.manifest.apiName;
    entryResult.version = pkg.manifest.version;
    entryResult.scriptCount = pkg.scripts.length;

    // Validate iconConfig.pinned (v2.3.0)
    if (
      pkg.manifest.iconConfig &&
      "pinned" in pkg.manifest.iconConfig &&
      pkg.manifest.iconConfig.pinned !== undefined &&
      typeof pkg.manifest.iconConfig.pinned !== "boolean"
    ) {
      entryResult.errors.push(`Invalid manifest.iconConfig.pinned (must be boolean)`);
    }

    // Build declared sequence names set for field config validation
    const declaredSequences = new Set();
    for (const seq of pkg.sequences ?? []) {
      if (typeof seq?.name === "string" && seq.name.length > 0) {
        declaredSequences.add(seq.name);
      }
    }

    // Check duplicate model apiNames
    const seenModels = new Set();
    for (const model of pkg.models) {
      if (seenModels.has(model.apiName)) {
        entryResult.errors.push(`Duplicate model apiName "${model.apiName}"`);
      }
      seenModels.add(model.apiName);

      const seenFields = new Set();
      for (const field of model.fields) {
        if (seenFields.has(field.apiName)) {
          entryResult.errors.push(
            `Duplicate field apiName "${field.apiName}" in model "${model.apiName}"`,
          );
        }
        seenFields.add(field.apiName);

        // Reject deprecated/invalid "sequenceCode" and verify "sequenceName" exists in pkg.sequences
        if (field.config && "sequenceCode" in field.config) {
          entryResult.errors.push(
            `Field "${model.apiName}.${field.apiName}" uses invalid config key "sequenceCode" (must use "sequenceName")`,
          );
        }
        if (field.config?.sequenceName !== undefined) {
          if (
            typeof field.config.sequenceName !== "string" ||
            !declaredSequences.has(field.config.sequenceName)
          ) {
            entryResult.errors.push(
              `Field "${model.apiName}.${field.apiName}" references unknown sequenceName "${String(field.config.sequenceName)}" (not declared in sequences[])`,
            );
          }
        }

        // Validate modern widget compatibility (v2.2.0)
        const rawWidget = field.config?.widget;
        if (typeof rawWidget === "string") {
          const allowedWidgets = WIDGETS_BY_FIELD_TYPE[field.type] ?? [];
          if (!allowedWidgets.includes(rawWidget)) {
            entryResult.errors.push(
              `Invalid widget "${rawWidget}" for field "${model.apiName}.${field.apiName}" of type "${field.type}" (allowed: ${allowedWidgets.join(", ")})`,
            );
          }
        }

        // Validate image/file field config sanity (v2.2.0)
        if (field.type === "image" && field.config?.shape !== undefined) {
          if (field.config.shape !== "square" && field.config.shape !== "circle") {
            entryResult.errors.push(
              `Invalid image shape "${String(field.config.shape)}" on "${model.apiName}.${field.apiName}" (allowed: square, circle)`,
            );
          }
        }

        // Validate conditional UI rules (v2.3.0)
        if (field.config?.uiConditions !== undefined) {
          const condParsed = FieldUiConditionsSchema.safeParse(field.config.uiConditions);
          if (!condParsed.success) {
            for (const issueMsg of formatZodIssues(condParsed.error.issues)) {
              entryResult.errors.push(
                `Invalid uiConditions on "${model.apiName}.${field.apiName}" — ${issueMsg}`,
              );
            }
          }
        }
      }

      // Validate no-code formula fields (v2.3.0)
      const formulaCheck = validateModelFormulas(model.fields);
      if (!formulaCheck.valid) {
        for (const issue of formulaCheck.issues) {
          entryResult.errors.push(
            `Formula error on "${model.apiName}.${issue.fieldApiName}": ${issue.message}`,
          );
        }
      }

      // Validate composite displayTemplate placeholders (v2.2.0)
      if (model.settings?.displayTemplate) {
        const placeholders = extractDisplayTemplatePlaceholders(model.settings.displayTemplate);
        for (const token of placeholders) {
          if (!seenFields.has(token)) {
            entryResult.errors.push(
              `displayTemplate on model "${model.apiName}" references unknown field "${token}"`,
            );
          }
        }
      }

      // Validate statButtons override entries (v2.2.0 / v2.4.0 rich metrics)
      if (model.settings?.statButtons) {
        const seenStatKeys = new Set();
        for (const sb of model.settings.statButtons) {
          const sbKey = `${sb.appApiName}.${sb.modelApiName}.${sb.filterFieldApiName}`;
          if (seenStatKeys.has(sbKey)) {
            entryResult.errors.push(
              `Duplicate statButton override "${sbKey}" on model "${model.apiName}"`,
            );
          }
          seenStatKeys.add(sbKey);

          if (sb.metric && ["sum", "avg", "min", "max"].includes(sb.metric) && !sb.metricField) {
            entryResult.errors.push(
              `statButton "${sbKey}" on model "${model.apiName}" uses metric "${sb.metric}" without required metricField`,
            );
          }
        }
      }
    }

    // Validate manifest.defaultDashboardName (v2.4.0)
    if (pkg.manifest.defaultDashboardName) {
      const dashboardNames = new Set((pkg.dashboards ?? []).map((d) => d.name));
      if (!dashboardNames.has(pkg.manifest.defaultDashboardName)) {
        entryResult.errors.push(
          `manifest.defaultDashboardName "${pkg.manifest.defaultDashboardName}" not found in dashboards[]`,
        );
      }
    }

    // Validate multi-track workflows (v2.4.0)
    if (Array.isArray(pkg.workflows)) {
      const seenWorkflows = new Set();
      for (const wf of pkg.workflows) {
        if (!seenModels.has(wf.modelApiName)) {
          entryResult.errors.push(
            `workflow on field "${wf.fieldApiName}" references unknown model "${wf.modelApiName}"`,
          );
        }
        const wfKey = `${wf.modelApiName}::${wf.fieldApiName}`;
        if (seenWorkflows.has(wfKey)) {
          entryResult.errors.push(`Duplicate workflow for "${wf.modelApiName}.${wf.fieldApiName}"`);
        }
        seenWorkflows.add(wfKey);
        if (wf.showInForm !== undefined && typeof wf.showInForm !== "boolean") {
          entryResult.errors.push(
            `Invalid showInForm on workflow "${wf.modelApiName}.${wf.fieldApiName}" (must be boolean)`,
          );
        }
      }
    }

    // Validate customViews (v2.4.0 / M67 v2 mount modes)
    if (Array.isArray(pkg.customViews)) {
      const seenCustomViews = new Set();
      const seenOverrides = new Set();
      for (const cv of pkg.customViews) {
        if (seenCustomViews.has(cv.apiName)) {
          entryResult.errors.push(`Duplicate customView apiName "${cv.apiName}"`);
        }
        seenCustomViews.add(cv.apiName);

        const mountMode = cv.mountMode ?? "page";
        if (mountMode !== "page" && !cv.targetModelApiName) {
          entryResult.errors.push(
            `customView "${cv.apiName}" with mountMode "${mountMode}" requires targetModelApiName`,
          );
        }
        if (mountMode === "view_override" && !cv.targetViewType) {
          entryResult.errors.push(
            `customView "${cv.apiName}" with mountMode "view_override" requires targetViewType`,
          );
        }
        if (
          cv.enabled !== false &&
          mountMode === "view_override" &&
          cv.targetModelApiName &&
          cv.targetViewType
        ) {
          const overrideKey = `${cv.targetModelApiName}::${cv.targetViewType}`;
          if (seenOverrides.has(overrideKey)) {
            entryResult.errors.push(
              `Conflicting enabled view_override customView "${cv.apiName}" for "${cv.targetModelApiName}" (${cv.targetViewType})`,
            );
          }
          seenOverrides.add(overrideKey);
        }
      }
    }

    // Validate modelExtensions (M66 cross-app extensions)
    if (Array.isArray(pkg.modelExtensions)) {
      const seenExtensions = new Set();
      for (const ext of pkg.modelExtensions) {
        const extKey = `${ext.targetAppApiName}.${ext.targetModelApiName}`;
        if (seenExtensions.has(extKey)) {
          entryResult.errors.push(`Duplicate modelExtension target "${extKey}"`);
        }
        seenExtensions.add(extKey);
      }
    }

    // Validate packaged shared savedViews (v2.2.0)
    if (Array.isArray(pkg.savedViews)) {
      const seenSavedViews = new Set();
      for (const sv of pkg.savedViews) {
        if (!seenModels.has(sv.modelApiName)) {
          entryResult.errors.push(
            `savedView "${sv.name}" references unknown model "${sv.modelApiName}"`,
          );
        }
        const svKey = `${sv.modelApiName}::${sv.name}`;
        if (seenSavedViews.has(svKey)) {
          entryResult.errors.push(`Duplicate savedView "${sv.name}" on model "${sv.modelApiName}"`);
        }
        seenSavedViews.add(svKey);
      }
    }

    // Build same-app library map and compile every non-sealed script
    const libraryMap = new Map();
    const seenScripts = new Set();
    for (const script of pkg.scripts) {
      if (seenScripts.has(script.name)) {
        entryResult.errors.push(`Duplicate script name "${script.name}"`);
      }
      seenScripts.add(script.name);

      if (
        script.trigger === "library" &&
        script.enabled !== false &&
        script.sourceTs !== undefined
      ) {
        libraryMap.set(script.name, { name: script.name, sourceTs: script.sourceTs });
      }
    }

    const resolveLibrary = async (name) => libraryMap.get(name) ?? null;

    for (const script of pkg.scripts) {
      if (script.sealed) {
        continue;
      }
      if (script.sourceTs === undefined) {
        entryResult.errors.push(`Script "${script.name}" is missing sourceTs`);
        continue;
      }
      try {
        await compileScriptSource(script.sourceTs, {
          trigger: script.trigger,
          selfLibraryName: script.trigger === "library" ? script.name : undefined,
          resolveLibrary,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        entryResult.errors.push(
          `Script "${script.name}" (${script.trigger}) compile error: ${msg}`,
        );
      }
    }

    results.push(entryResult);
    if (entryResult.errors.length === 0) {
      parsedEntries.push({ filePath: rawPath, pkg });
    }
  }

  // Cross-app dependency & topological order checks
  let installOrder = [];
  if (parsedEntries.length > 0) {
    const seenApps = new Map();
    for (const { filePath, pkg } of parsedEntries) {
      const apiName = pkg.manifest.apiName;
      if (seenApps.has(apiName)) {
        globalErrors.push(
          `Duplicate app apiName "${apiName}" in "${seenApps.get(apiName)}" and "${filePath}"`,
        );
      } else {
        seenApps.set(apiName, filePath);
      }
    }

    const pkgs = parsedEntries.map((e) => e.pkg);
    const { order, cycleApps } = computeTopologicalOrder(pkgs);
    installOrder = order;

    if (cycleApps.length > 0) {
      globalErrors.push(`Circular app dependency detected among: ${cycleApps.join(", ")}`);
    }

    if (parsedEntries.length > 1) {
      const providedApps = new Set(pkgs.map((p) => p.manifest.apiName));
      for (const { pkg } of parsedEntries) {
        for (const depName of collectDependencyNames(pkg.manifest)) {
          if (!providedApps.has(depName)) {
            const targetResult = results.find((r) => r.appApiName === pkg.manifest.apiName);
            if (targetResult) {
              targetResult.warnings.push(
                `Dependency "${depName}" is not in the validated file set (must already be installed on target server)`,
              );
            }
          }
        }
      }
    }
  }

  const ok = globalErrors.length === 0 && results.every((r) => r.errors.length === 0);

  return { ok, results, installOrder, globalErrors };
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 0 || args.includes("--help") || args.includes("-h")) {
    console.error(
      "Usage: node skills/silver-and-moon/scripts/validate-smapp.mjs <file1.smapp|app-folder> [file2.smapp|app-folder ...]",
    );
    process.exit(1);
  }

  const report = await validateSmappFiles(args);

  for (const res of report.results) {
    const label = res.appApiName
      ? `${res.appApiName}@${res.version} (${res.scriptCount} scripts)`
      : res.filePath;
    if (res.errors.length === 0) {
      console.log(`OK   ${res.filePath} — ${label}`);
    } else {
      console.error(`FAIL ${res.filePath} — ${label}`);
      for (const err of res.errors) {
        console.error(`  - ${err}`);
      }
    }
    for (const warn of res.warnings) {
      console.warn(`  ! ${warn}`);
    }
  }

  for (const err of report.globalErrors) {
    console.error(`FAIL ${err}`);
  }

  if (report.installOrder.length > 1) {
    console.log(`Topological install order: ${report.installOrder.join(" -> ")}`);
  }

  process.exit(report.ok ? 0 : 1);
}

const isDirectCli =
  typeof process.argv[1] === "string" &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectCli) {
  void main();
}
