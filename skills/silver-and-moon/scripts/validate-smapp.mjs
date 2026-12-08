#!/usr/bin/env node
import console from "node:console";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";
import { compileScriptSource } from "../../../apps/server/dist/scripting/compiler.js";
import { SmappPackageSchema } from "../../../packages/shared/dist/index.js";

/**
 * Formats a Zod issue list into concise, actionable path-prefixed messages.
 */
function formatZodIssues(issues) {
  return issues.map((issue) => {
    const loc = issue.path.length > 0 ? issue.path.join(".") : "(root)";
    return `${loc}: ${issue.message}`;
  });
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
      pkg.manifest.dependencies
        .map((d) => d.appApiName)
        .filter((dep) => dep !== name && byName.has(dep)),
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
 * Validates one or more `.smapp` files for schema conformance, embedded script
 * compilation (including `lib:<name>` bundling), and cross-app dependency order.
 */
export async function validateSmappFiles(filePaths) {
  const results = [];
  const parsedEntries = [];
  const globalErrors = [];

  if (!Array.isArray(filePaths) || filePaths.length === 0) {
    globalErrors.push("No .smapp file paths provided.");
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
      const text = fs.readFileSync(resolvedPath, "utf8");
      rawJson = JSON.parse(text);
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
        for (const dep of pkg.manifest.dependencies) {
          if (!providedApps.has(dep.appApiName)) {
            const targetResult = results.find((r) => r.appApiName === pkg.manifest.apiName);
            if (targetResult) {
              targetResult.warnings.push(
                `Dependency "${dep.appApiName}" is not in the validated file set (must already be installed on target server)`,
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
      "Usage: node skills/silver-and-moon/scripts/validate-smapp.mjs <file1.smapp> [file2.smapp ...]",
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
