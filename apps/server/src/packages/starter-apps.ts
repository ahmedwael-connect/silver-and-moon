import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ApiNameSchema,
  type SmappPackage,
  SmappPackageSchema,
  type StarterAppSummary,
} from "@erp/shared";
import type { DbClient } from "../db/client.js";
import { PackageError } from "./errors.js";

export function tryResolveStarterAppsDir(): string | null {
  const candidates: string[] = [];
  const cwd = process.cwd();
  candidates.push(path.resolve(cwd, "starter-apps"));
  candidates.push(path.resolve(cwd, "..", "starter-apps"));
  candidates.push(path.resolve(cwd, "..", "..", "starter-apps"));

  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  let dir = currentDir;
  for (let i = 0; i < 6; i += 1) {
    candidates.push(path.join(dir, "starter-apps"));
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }

  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) {
      return candidate;
    }
  }

  return null;
}

function resolveStarterAppsDir(): string {
  const dir = tryResolveStarterAppsDir();
  if (!dir) {
    throw new PackageError("PACKAGE_NOT_FOUND", "Starter apps directory could not be located");
  }
  return dir;
}

function loadBundledStarterPackages(): SmappPackage[] {
  const dir = resolveStarterAppsDir();
  const entries = fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".smapp"))
    .sort((a, b) => a.name.localeCompare(b.name));

  const packages: SmappPackage[] = [];
  for (const entry of entries) {
    const filePath = path.join(dir, entry.name);
    const raw: unknown = JSON.parse(fs.readFileSync(filePath, "utf8"));
    const parsed = SmappPackageSchema.safeParse(raw);
    if (!parsed.success) {
      throw new PackageError(
        "PACKAGE_INVALID",
        `Invalid bundled starter package "${entry.name}": ${parsed.error.issues.map((i) => i.message).join("; ")}`,
      );
    }
    packages.push(parsed.data);
  }
  return packages;
}

function sortPackagesTopologically(packages: SmappPackage[]): SmappPackage[] {
  const byName = new Map<string, SmappPackage>();
  for (const pkg of packages) {
    byName.set(pkg.manifest.apiName, pkg);
  }

  const inDegree = new Map<string, number>();
  const dependents = new Map<string, string[]>();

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

  const ordered: SmappPackage[] = [];
  const visited = new Set<string>();

  while (ready.length > 0) {
    const current = ready.shift();
    if (!current) break;
    visited.add(current);
    const pkg = byName.get(current);
    if (pkg) ordered.push(pkg);

    for (const depName of dependents.get(current) ?? []) {
      const nextDeg = (inDegree.get(depName) ?? 0) - 1;
      inDegree.set(depName, nextDeg);
      if (nextDeg === 0) {
        ready.push(depName);
        ready.sort((a, b) => a.localeCompare(b));
      }
    }
  }

  if (ordered.length < packages.length) {
    const remaining = packages
      .filter((p) => !visited.has(p.manifest.apiName))
      .sort((a, b) => a.manifest.apiName.localeCompare(b.manifest.apiName));
    ordered.push(...remaining);
  }

  return ordered;
}

export async function listStarterApps(db: DbClient): Promise<StarterAppSummary[]> {
  const packages = loadBundledStarterPackages();
  const installedRows = await db
    .selectFrom("_sys_apps")
    .select(["api_name", "version", "is_locked"])
    .execute();

  const installedByApiName = new Map(
    installedRows.map((row) => [
      row.api_name,
      { version: row.version, isLocked: Boolean(row.is_locked) },
    ]),
  );

  // Order dependencies before dependents topologically (contacts -> sales -> inventory -> accounting)
  const ordered = sortPackagesTopologically(packages);

  return ordered.map((pkg) => {
    const installed = installedByApiName.get(pkg.manifest.apiName);
    return {
      apiName: pkg.manifest.apiName,
      label: pkg.manifest.label,
      version: pkg.manifest.version,
      description: pkg.manifest.description ?? null,
      dependencies: pkg.manifest.dependencies,
      modelCount: pkg.models.length,
      installedVersion: installed?.version ?? null,
      isLocked: installed?.isLocked ?? false,
    };
  });
}

export function getStarterAppPackage(apiName: string): SmappPackage {
  const parsedName = ApiNameSchema.safeParse(apiName);
  if (!parsedName.success) {
    throw new PackageError("PACKAGE_NOT_FOUND", `Starter app "${apiName}" was not found`);
  }
  const packages = loadBundledStarterPackages();
  const found = packages.find((pkg) => pkg.manifest.apiName === parsedName.data);
  if (!found) {
    throw new PackageError("PACKAGE_NOT_FOUND", `Starter app "${parsedName.data}" was not found`);
  }
  return found;
}
