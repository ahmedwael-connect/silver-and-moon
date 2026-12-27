import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  ApiNameSchema,
  type AppIconConfig,
  type GalleryScanErrorDto,
  type GallerySourceKind,
  type SdkVersion,
  ScriptTriggerSchema,
  type SmappPackage,
  type SmappScript,
} from "@erp/shared";
import { z } from "zod";
import { PackageError } from "../packages/errors.js";
import { assertPackageVersionCompatible, migrateSmappPackage } from "../packages/migrator.js";
import { tryResolveStarterAppsDir } from "../packages/starter-apps.js";

const SilvermoonConfigFileSchema = z.object({
  appsPaths: z.array(z.string().trim().min(1)).default([]),
});

export interface GalleryScannerOptions {
  appsPaths?: readonly string[];
  configFile?: string;
  includeBundledStarters?: boolean;
}

export interface DiscoveredGalleryPackage {
  apiName: string;
  label: string;
  description: string | null;
  category: string | null;
  author: string | null;
  version: string;
  sourceKind: Exclude<GallerySourceKind, "manual">;
  sourceHash: string;
  depends: string[];
  modelCount: number;
  sdkVersion: SdkVersion | null;
  minPlatformVersion: string | null;
  compatible: boolean;
  compatibilityReason: string | null;
  iconConfig: AppIconConfig | null;
  rawPackage: unknown;
  migratedPackage: SmappPackage | null;
}

export interface GalleryScanResult {
  scannedRoots: string[];
  packages: Map<string, DiscoveredGalleryPackage>;
  errors: GalleryScanErrorDto[];
}

function isWithinRoot(rootReal: string, candidateReal: string): boolean {
  return candidateReal === rootReal || candidateReal.startsWith(`${rootReal}${path.sep}`);
}

export function resolveConfiguredAppsPaths(options?: GalleryScannerOptions): string[] {
  const rawPaths: string[] = [...(options?.appsPaths ?? [])];

  if (options?.configFile && fs.existsSync(options.configFile)) {
    try {
      const configDir = path.dirname(path.resolve(options.configFile));
      const rawJson: unknown = JSON.parse(fs.readFileSync(options.configFile, "utf8"));
      const parsed = SilvermoonConfigFileSchema.safeParse(rawJson);
      if (parsed.success) {
        for (const p of parsed.data.appsPaths) {
          rawPaths.push(path.isAbsolute(p) ? p : path.resolve(configDir, p));
        }
      }
    } catch {
      // Malformed config file is handled gracefully by leaving its entries out;
      // callers can inspect scan errors if needed.
    }
  }

  // Append bundled starter-apps directory after user-configured APPS_PATHS so
  // user overrides win on apiName collision.
  if (options?.includeBundledStarters !== false) {
    const starterDir = tryResolveStarterAppsDir();
    if (starterDir) {
      rawPaths.push(starterDir);
    }
  }

  const seen = new Set<string>();
  const resolved: string[] = [];
  for (const p of rawPaths) {
    const abs = path.resolve(p);
    if (!seen.has(abs)) {
      seen.add(abs);
      resolved.push(abs);
    }
  }
  return resolved;
}

function extractDepends(pkg: SmappPackage): string[] {
  const deps = new Set<string>();
  for (const dep of pkg.manifest.depends ?? []) {
    if (dep !== pkg.manifest.apiName) {
      deps.add(dep);
    }
  }
  for (const dep of pkg.manifest.dependencies) {
    if (dep.appApiName !== pkg.manifest.apiName) {
      deps.add(dep.appApiName);
    }
  }
  return [...deps];
}

function parseFolderScriptMetadata(
  fileName: string,
  source: string,
): {
  name: string;
  trigger: SmappScript["trigger"];
  modelApiName: string | null;
  watchFields: string[] | null;
} {
  const baseName = fileName.replace(/\.ts$/, "");
  const triggerMatch = /^\/\/\s*@trigger\s+([a-z_]+)/m.exec(source);
  const modelMatch = /^\/\/\s*@model\s+([a-z_][a-z0-9_]*)/m.exec(source);
  const watchMatch = /^\/\/\s*@watchFields\s+(.+)$/m.exec(source);

  let trigger: SmappScript["trigger"] = baseName.startsWith("lib_") ? "library" : "action";
  if (triggerMatch?.[1]) {
    const parsedTrigger = ScriptTriggerSchema.safeParse(triggerMatch[1]);
    if (parsedTrigger.success) {
      trigger = parsedTrigger.data;
    }
  }

  let modelApiName: string | null = null;
  if (modelMatch?.[1]) {
    const parsedModel = ApiNameSchema.safeParse(modelMatch[1]);
    if (parsedModel.success) {
      modelApiName = parsedModel.data;
    }
  }

  let watchFields: string[] | null = null;
  if (watchMatch?.[1]) {
    const parsed = watchMatch[1]
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && ApiNameSchema.safeParse(s).success);
    if (parsed.length > 0) {
      watchFields = parsed;
    }
  }

  return { name: baseName, trigger, modelApiName, watchFields };
}

function normalizeFolderManifestToRawPackage(
  rawJson: unknown,
  folderScripts: SmappScript[],
): unknown {
  if (typeof rawJson !== "object" || rawJson === null) {
    return rawJson;
  }
  const obj = rawJson as Record<string, unknown>;
  // Full .smapp-style structure inside manifest.json
  if ("manifest" in obj && typeof obj.manifest === "object" && obj.manifest !== null) {
    const existingScripts = Array.isArray(obj.scripts) ? (obj.scripts as SmappScript[]) : [];
    const byName = new Map<string, SmappScript>(existingScripts.map((s) => [s.name, s]));
    for (const fsScript of folderScripts) {
      byName.set(fsScript.name, fsScript);
    }
    return {
      ...obj,
      scripts: [...byName.values()],
    };
  }

  // Flat manifest.json structure ({ apiName, label, version, depends?, models?, ... })
  const dependsList = Array.isArray(obj.depends)
    ? obj.depends.filter((d): d is string => typeof d === "string")
    : [];
  const dependencies = Array.isArray(obj.dependencies)
    ? obj.dependencies
    : dependsList.map((appApiName) => ({ appApiName, modelApiNames: [] }));

  const inlineScripts = Array.isArray(obj.scripts) ? (obj.scripts as SmappScript[]) : [];
  const scriptByName = new Map<string, SmappScript>(inlineScripts.map((s) => [s.name, s]));
  for (const fsScript of folderScripts) {
    scriptByName.set(fsScript.name, fsScript);
  }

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
    ...(Array.isArray(obj.recordRules) ? { recordRules: obj.recordRules } : {}),
    actions: Array.isArray(obj.actions) ? obj.actions : [],
    scripts: [...scriptByName.values()],
    sequences: Array.isArray(obj.sequences) ? obj.sequences : [],
    wizards: Array.isArray(obj.wizards) ? obj.wizards : [],
    workflows: Array.isArray(obj.workflows) ? obj.workflows : [],
    printTemplates: Array.isArray(obj.printTemplates) ? obj.printTemplates : [],
    dashboards: Array.isArray(obj.dashboards) ? obj.dashboards : [],
    schedules: Array.isArray(obj.schedules) ? obj.schedules : [],
    ...(Array.isArray(obj.permissions) ? { permissions: obj.permissions } : {}),
    menus: Array.isArray(obj.menus) ? obj.menus : [],
    settingDefinitions: Array.isArray(obj.settingDefinitions) ? obj.settingDefinitions : [],
    activityTypes: Array.isArray(obj.activityTypes) ? obj.activityTypes : [],
    ...(Array.isArray(obj.savedViews) ? { savedViews: obj.savedViews } : {}),
  };
}

function buildDiscoveredPackage(
  rawPackage: unknown,
  sourceKind: Exclude<GallerySourceKind, "manual">,
  sourceHash: string,
): DiscoveredGalleryPackage {
  try {
    assertPackageVersionCompatible(rawPackage);
  } catch (err) {
    if (
      err instanceof PackageError &&
      (err.code === "PLATFORM_VERSION_TOO_OLD" || err.code === "UNSUPPORTED_FORMAT_VERSION")
    ) {
      const rawObj = (typeof rawPackage === "object" && rawPackage !== null ? rawPackage : {}) as {
        manifest?: {
          apiName?: unknown;
          label?: unknown;
          version?: unknown;
          description?: unknown;
          category?: unknown;
          author?: unknown;
          sdkVersion?: unknown;
          minPlatformVersion?: unknown;
          depends?: unknown;
          dependencies?: unknown;
          iconConfig?: unknown;
        };
        models?: unknown[];
      };
      const manifest = rawObj.manifest ?? {};
      const apiName = typeof manifest.apiName === "string" ? manifest.apiName : "unknown_app";
      const label = typeof manifest.label === "string" ? manifest.label : apiName;
      const version = typeof manifest.version === "string" ? manifest.version : "0.0.0";
      const depends = Array.isArray(manifest.depends)
        ? manifest.depends.filter((d): d is string => typeof d === "string")
        : [];
      return {
        apiName,
        label,
        description: typeof manifest.description === "string" ? manifest.description : null,
        category: typeof manifest.category === "string" ? manifest.category : null,
        author: typeof manifest.author === "string" ? manifest.author : null,
        version,
        sourceKind,
        sourceHash,
        depends,
        modelCount: Array.isArray(rawObj.models) ? rawObj.models.length : 0,
        sdkVersion:
          manifest.sdkVersion === "1.0" ||
          manifest.sdkVersion === "1.5" ||
          manifest.sdkVersion === "2.0"
            ? manifest.sdkVersion
            : null,
        minPlatformVersion:
          typeof manifest.minPlatformVersion === "string" ? manifest.minPlatformVersion : null,
        compatible: false,
        compatibilityReason: err.message,
        iconConfig: null,
        rawPackage,
        migratedPackage: null,
      };
    }
    throw err;
  }

  const { package: migrated, compatibility } = migrateSmappPackage(rawPackage);
  return {
    apiName: migrated.manifest.apiName,
    label: migrated.manifest.label,
    description: migrated.manifest.description ?? null,
    category: migrated.manifest.category ?? null,
    author: migrated.manifest.author ?? null,
    version: migrated.manifest.version,
    sourceKind,
    sourceHash,
    depends: extractDepends(migrated),
    modelCount: migrated.models.length,
    sdkVersion: compatibility.effectiveSdkVersion,
    minPlatformVersion: migrated.manifest.minPlatformVersion ?? null,
    compatible: true,
    compatibilityReason: null,
    iconConfig: migrated.manifest.iconConfig ?? null,
    rawPackage,
    migratedPackage: migrated,
  };
}

export function scanGallerySources(options?: GalleryScannerOptions): GalleryScanResult {
  const roots = resolveConfiguredAppsPaths(options);
  const scannedRoots: string[] = [];
  const packages = new Map<string, DiscoveredGalleryPackage>();
  const errors: GalleryScanErrorDto[] = [];

  for (const rootDir of roots) {
    if (!fs.existsSync(rootDir)) {
      continue;
    }
    let rootStat: fs.Stats;
    try {
      rootStat = fs.statSync(rootDir);
    } catch {
      continue;
    }
    if (!rootStat.isDirectory()) {
      continue;
    }

    const rootReal = fs.realpathSync(rootDir);
    scannedRoots.push(rootReal);

    const entries = fs
      .readdirSync(rootReal, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      const entryPath = path.join(rootReal, entry.name);
      let entryReal: string;
      let entryStat: fs.Stats;
      try {
        entryReal = fs.realpathSync(entryPath);
        entryStat = fs.statSync(entryReal);
      } catch (err) {
        errors.push({
          path: entry.name,
          message: err instanceof Error ? err.message : "Failed to inspect entry",
        });
        continue;
      }

      if (!isWithinRoot(rootReal, entryReal)) {
        errors.push({
          path: entry.name,
          message: "Symlink escapes configured APPS_PATHS root",
        });
        continue;
      }

      if (entryStat.isFile() && entry.name.endsWith(".smapp")) {
        try {
          const content = fs.readFileSync(entryReal, "utf8");
          const sourceHash = createHash("sha256").update(content, "utf8").digest("hex");
          const rawPkg: unknown = JSON.parse(content);
          const discovered = buildDiscoveredPackage(rawPkg, "smapp_file", sourceHash);
          if (!packages.has(discovered.apiName)) {
            packages.set(discovered.apiName, discovered);
          }
        } catch (err) {
          errors.push({
            path: entry.name,
            message: err instanceof Error ? err.message : "Invalid .smapp file",
          });
        }
      } else if (entryStat.isDirectory()) {
        const manifestPath = path.join(entryReal, "manifest.json");
        if (!fs.existsSync(manifestPath)) {
          continue;
        }
        try {
          const manifestReal = fs.realpathSync(manifestPath);
          if (!isWithinRoot(entryReal, manifestReal)) {
            errors.push({
              path: path.join(entry.name, "manifest.json"),
              message: "Symlink escapes app folder root",
            });
            continue;
          }

          const hasher = createHash("sha256");
          const manifestContent = fs.readFileSync(manifestReal, "utf8");
          hasher.update("manifest.json\0");
          hasher.update(manifestContent, "utf8");

          const folderScripts: SmappScript[] = [];
          const scriptsDir = path.join(entryReal, "scripts");
          if (fs.existsSync(scriptsDir)) {
            const scriptsDirReal = fs.realpathSync(scriptsDir);
            if (!isWithinRoot(entryReal, scriptsDirReal)) {
              errors.push({
                path: path.join(entry.name, "scripts"),
                message: "Symlink escapes app folder root",
              });
              continue;
            }
            if (fs.statSync(scriptsDirReal).isDirectory()) {
              const scriptFiles = fs
                .readdirSync(scriptsDirReal, { withFileTypes: true })
                .filter((f) => f.name.endsWith(".ts"))
                .sort((a, b) => a.name.localeCompare(b.name));

              for (const sf of scriptFiles) {
                const sfPath = path.join(scriptsDirReal, sf.name);
                const sfReal = fs.realpathSync(sfPath);
                if (!isWithinRoot(entryReal, sfReal)) {
                  errors.push({
                    path: path.join(entry.name, "scripts", sf.name),
                    message: "Symlink escapes app folder root",
                  });
                  continue;
                }
                if (!fs.statSync(sfReal).isFile()) continue;
                const scriptSource = fs.readFileSync(sfReal, "utf8");
                hasher.update(`\0scripts/${sf.name}\0`);
                hasher.update(scriptSource, "utf8");

                const meta = parseFolderScriptMetadata(sf.name, scriptSource);
                folderScripts.push({
                  name: meta.name,
                  label: meta.name,
                  modelApiName: meta.modelApiName,
                  trigger: meta.trigger,
                  ...(meta.watchFields ? { watchFields: meta.watchFields } : {}),
                  sourceTs: scriptSource,
                  enabled: true,
                });
              }
            }
          }

          const rawJson: unknown = JSON.parse(manifestContent);
          const rawPkg = normalizeFolderManifestToRawPackage(rawJson, folderScripts);
          const discovered = buildDiscoveredPackage(rawPkg, "folder", hasher.digest("hex"));
          if (!packages.has(discovered.apiName)) {
            packages.set(discovered.apiName, discovered);
          }
        } catch (err) {
          errors.push({
            path: entry.name,
            message: err instanceof Error ? err.message : "Invalid app folder",
          });
        }
      }
    }
  }

  return { scannedRoots, packages, errors };
}
