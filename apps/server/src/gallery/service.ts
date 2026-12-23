import {
  ApiNameSchema,
  compareSemver,
  type GalleryAppCardDto,
  type GalleryAppStatus,
  type GalleryInstallRequestDto,
  GalleryInstallRequestDtoSchema,
  type GalleryInstallResponseDto,
  type GalleryPlanRequestDto,
  GalleryPlanRequestDtoSchema,
  type GalleryPlanResponseDto,
  type GalleryPlanStepDto,
  type GalleryScanResponseDto,
  type GalleryUninstallInputDto,
  GalleryUninstallInputDtoSchema,
  type GalleryUninstallResponseDto,
  type PackageApplyInput,
  type PackagePlanInput,
} from "@erp/shared";
import { sql } from "kysely";
import type { TrustedPublicKey } from "../config.js";
import type { ModelRuntimeCache } from "../data/runtime.js";
import type { DbClient } from "../db/client.js";
import { purgeAppAndSchema } from "../metadata/repository.js";
import { applyAppPackage } from "../packages/applier.js";
import { planAppPackage } from "../packages/planner.js";
import { GalleryError } from "./errors.js";
import {
  type DiscoveredGalleryPackage,
  type GalleryScannerOptions,
  scanGallerySources,
} from "./scanner.js";

export interface GalleryServiceOptions extends GalleryScannerOptions {
  trustedPublicKeys?: TrustedPublicKey[];
}

interface DbAppRow {
  id: string;
  api_name: string;
  label: string;
  version: string;
  icon_config: GalleryAppCardDto["iconConfig"];
  sdk_version: GalleryAppCardDto["sdkVersion"];
  installed_state: "installed" | "uninstalled";
  source_kind: "manual" | "smapp_file" | "folder";
  source_hash: string | null;
  depends_json: string[];
  uninstalled_at: Date | null;
}

function toStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is string => typeof item === "string");
}

function buildDependentsMap(dbApps: readonly DbAppRow[]): Map<string, string[]> {
  const dependents = new Map<string, string[]>();
  for (const app of dbApps) {
    if (app.installed_state !== "installed") continue;
    for (const dep of toStringArray(app.depends_json)) {
      const list = dependents.get(dep) ?? [];
      list.push(app.api_name);
      dependents.set(dep, list);
    }
  }
  return dependents;
}

function computeAppStatus(
  diskPkg: DiscoveredGalleryPackage | undefined,
  dbApp: DbAppRow | undefined,
): GalleryAppStatus {
  if (!dbApp) {
    return "available";
  }
  if (dbApp.installed_state === "uninstalled") {
    return "uninstalled";
  }
  if (diskPkg && diskPkg.compatible) {
    const cmp = compareSemver(diskPkg.version, dbApp.version);
    if (cmp === "upgrade") {
      return "upgrade_available";
    }
    if (cmp === "same" && dbApp.source_hash !== null && diskPkg.sourceHash !== dbApp.source_hash) {
      return "upgrade_available";
    }
  }
  return "installed";
}

export async function scanAndListGalleryApps(
  db: DbClient,
  options?: GalleryServiceOptions,
): Promise<GalleryScanResponseDto> {
  const scan = scanGallerySources(options);

  const dbApps = await db
    .selectFrom("_sys_apps")
    .select([
      "id",
      "api_name",
      "label",
      "version",
      "icon_config",
      "sdk_version",
      "installed_state",
      "source_kind",
      "source_hash",
      "depends_json",
      "uninstalled_at",
    ])
    .execute();

  const modelCountRows = await db
    .selectFrom("_sys_models")
    .select(["app_id", sql<number>`count(*)::int`.as("cnt")])
    .groupBy("app_id")
    .execute();

  const modelCountsByAppId = new Map<string, number>(
    modelCountRows.map((row) => [row.app_id, Number(row.cnt)]),
  );

  const dbByApiName = new Map<string, DbAppRow>(
    dbApps.map((row) => [
      row.api_name,
      {
        ...row,
        depends_json: toStringArray(row.depends_json),
      },
    ]),
  );

  const dependentsMap = buildDependentsMap([...dbByApiName.values()]);
  const allApiNames = new Set<string>([...scan.packages.keys(), ...dbByApiName.keys()]);

  const apps: GalleryAppCardDto[] = [];
  for (const apiName of [...allApiNames].sort((a, b) => a.localeCompare(b))) {
    const diskPkg = scan.packages.get(apiName);
    const dbApp = dbByApiName.get(apiName);
    const status = computeAppStatus(diskPkg, dbApp);

    const depends = diskPkg ? diskPkg.depends : (dbApp?.depends_json ?? []);
    const dependents = (dependentsMap.get(apiName) ?? []).sort((a, b) => a.localeCompare(b));

    apps.push({
      apiName,
      label: diskPkg?.label ?? dbApp?.label ?? apiName,
      description: diskPkg?.description ?? null,
      category: diskPkg?.category ?? null,
      author: diskPkg?.author ?? null,
      availableVersion: diskPkg?.version ?? null,
      installedVersion: dbApp?.version ?? null,
      status,
      sourceKind: diskPkg?.sourceKind ?? dbApp?.source_kind ?? "manual",
      sourceHash: diskPkg?.sourceHash ?? dbApp?.source_hash ?? null,
      depends,
      dependents,
      modelCount: diskPkg?.modelCount ?? (dbApp ? (modelCountsByAppId.get(dbApp.id) ?? 0) : 0),
      sdkVersion: diskPkg?.sdkVersion ?? dbApp?.sdk_version ?? null,
      minPlatformVersion: diskPkg?.minPlatformVersion ?? null,
      compatible: diskPkg ? diskPkg.compatible : true,
      compatibilityReason: diskPkg?.compatibilityReason ?? null,
      uninstalledAt: dbApp?.uninstalled_at ? dbApp.uninstalled_at.toISOString() : null,
      iconConfig: diskPkg?.iconConfig ?? dbApp?.icon_config ?? null,
    });
  }

  return {
    scannedRoots: scan.scannedRoots,
    apps,
    errors: scan.errors,
  };
}

export async function planGalleryInstall(
  db: DbClient,
  rawAppApiName: string,
  rawInput: GalleryPlanRequestDto | unknown = {},
  options?: GalleryServiceOptions,
): Promise<GalleryPlanResponseDto> {
  const parsedName = ApiNameSchema.safeParse(rawAppApiName);
  if (!parsedName.success) {
    throw new GalleryError("GALLERY_APP_NOT_FOUND", `App "${rawAppApiName}" not found`, 404);
  }
  const appApiName = parsedName.data;

  const parsedInput = GalleryPlanRequestDtoSchema.safeParse(rawInput ?? {});
  if (!parsedInput.success) {
    throw new GalleryError(
      "GALLERY_INVALID_INPUT",
      parsedInput.error.issues.map((i) => i.message).join("; "),
      400,
    );
  }
  const { allowDowngrade } = parsedInput.data;

  const scan = scanGallerySources(options);
  const dbApps = await db
    .selectFrom("_sys_apps")
    .select([
      "id",
      "api_name",
      "label",
      "version",
      "icon_config",
      "sdk_version",
      "installed_state",
      "source_kind",
      "source_hash",
      "depends_json",
      "uninstalled_at",
    ])
    .execute();

  const dbByApiName = new Map<string, DbAppRow>(
    dbApps.map((row) => [row.api_name, { ...row, depends_json: toStringArray(row.depends_json) }]),
  );

  if (!scan.packages.has(appApiName) && !dbByApiName.has(appApiName)) {
    throw new GalleryError("GALLERY_APP_NOT_FOUND", `App "${appApiName}" not found`, 404);
  }

  const installOrder: string[] = [];
  const visiting = new Set<string>();
  const visited = new Set<string>();

  function visit(name: string, requiredBy: string | null): void {
    if (visited.has(name)) {
      return;
    }
    if (visiting.has(name)) {
      throw new GalleryError(
        "GALLERY_DEPENDENCY_MISSING",
        `Circular dependency detected involving "${name}"`,
        422,
      );
    }

    const diskPkg = scan.packages.get(name);
    const dbApp = dbByApiName.get(name);

    if (!diskPkg && !dbApp) {
      throw new GalleryError(
        "GALLERY_DEPENDENCY_MISSING",
        requiredBy
          ? `Missing dependency "${name}" required by "${requiredBy}"`
          : `App "${name}" not found`,
        requiredBy ? 422 : 404,
      );
    }

    if (diskPkg && !diskPkg.compatible) {
      throw new GalleryError(
        "GALLERY_DEPENDENCY_MISSING",
        diskPkg.compatibilityReason ?? `App "${name}" is incompatible with this platform version`,
        422,
      );
    }

    visiting.add(name);
    const deps = diskPkg ? diskPkg.depends : (dbApp?.depends_json ?? []);
    for (const dep of deps) {
      visit(dep, name);
    }
    visiting.delete(name);
    visited.add(name);
    installOrder.push(name);
  }

  visit(appApiName, null);

  const steps: GalleryPlanStepDto[] = [];
  const blockers: string[] = [];
  const scheduledApps = new Set<string>();

  for (const name of installOrder) {
    const diskPkg = scan.packages.get(name);
    const dbApp = dbByApiName.get(name);
    const status = computeAppStatus(diskPkg, dbApp);
    const isTarget = name === appApiName;

    if (status === "installed" && !isTarget) {
      steps.push({
        appApiName: name,
        label: diskPkg?.label ?? dbApp?.label ?? name,
        action: "already_installed",
        fromVersion: dbApp?.version ?? null,
        toVersion: diskPkg?.version ?? dbApp?.version ?? null,
        packagePlan: null,
      });
      scheduledApps.add(name);
      continue;
    }

    let action: GalleryPlanStepDto["action"] = "install";
    if (dbApp?.installed_state === "uninstalled") {
      action = "reinstall";
    } else if (dbApp?.installed_state === "installed") {
      action = "upgrade";
    }

    if (diskPkg) {
      const packagePlan = await planAppPackage(
        db,
        {
          package: diskPkg.rawPackage as PackagePlanInput["package"],
          allowDowngrade,
        },
        options?.trustedPublicKeys ? { trustedPublicKeys: options.trustedPublicKeys } : undefined,
      );

      // Ignore missing-dependency blockers for dependencies that are scheduled earlier in installOrder
      const remainingBlockers = packagePlan.blockers.filter((issue) => {
        if (issue.code !== "PACKAGE_MISSING_DEPENDENCY") {
          return true;
        }
        const targetApp = issue.target?.split(".")[0];
        return targetApp ? !scheduledApps.has(targetApp) : true;
      });

      for (const issue of remainingBlockers) {
        blockers.push(`${name}: ${issue.message}`);
      }

      steps.push({
        appApiName: name,
        label: diskPkg.label,
        action,
        fromVersion: dbApp?.version ?? null,
        toVersion: diskPkg.version,
        packagePlan,
      });
    } else if (dbApp) {
      steps.push({
        appApiName: name,
        label: dbApp.label,
        action,
        fromVersion: dbApp.version,
        toVersion: dbApp.version,
        packagePlan: null,
      });
    }

    scheduledApps.add(name);
  }

  return {
    targetAppApiName: appApiName,
    installOrder,
    steps,
    blockers,
  };
}

export async function installGalleryApp(
  db: DbClient,
  runtimeCache: ModelRuntimeCache,
  rawAppApiName: string,
  rawInput: GalleryInstallRequestDto | unknown = {},
  actorId: string,
  options?: GalleryServiceOptions,
): Promise<GalleryInstallResponseDto> {
  const parsedInput = GalleryInstallRequestDtoSchema.safeParse(rawInput ?? {});
  if (!parsedInput.success) {
    throw new GalleryError(
      "GALLERY_INVALID_INPUT",
      parsedInput.error.issues.map((i) => i.message).join("; "),
      400,
    );
  }
  const { allowDowngrade, confirmDestructive } = parsedInput.data;

  const plan = await planGalleryInstall(db, rawAppApiName, { allowDowngrade }, options);
  if (plan.blockers.length > 0) {
    throw new GalleryError("GALLERY_DEPENDENCY_MISSING", plan.blockers.join("; "), 422);
  }

  const scan = scanGallerySources(options);
  const existingApps = await db
    .selectFrom("_sys_apps")
    .select(["api_name", "source_hash"])
    .execute();
  const hashByApiName = new Map(existingApps.map((a) => [a.api_name, a.source_hash]));
  const installedApps: string[] = [];

  for (const step of plan.steps) {
    if (step.action === "already_installed") {
      continue;
    }

    const diskPkg = scan.packages.get(step.appApiName);
    const existingHash = hashByApiName.get(step.appApiName);

    if (step.action === "reinstall" && (!diskPkg || existingHash === diskPkg.sourceHash)) {
      // Instant reinstall: schema & data were preserved by Safe Uninstall
      await db
        .updateTable("_sys_apps")
        .set({
          installed_state: "installed",
          uninstalled_at: null,
        })
        .where("api_name", "=", step.appApiName)
        .execute();
    } else if (diskPkg) {
      await applyAppPackage(
        db,
        {
          package: diskPkg.rawPackage as PackageApplyInput["package"],
          allowDowngrade,
          confirmWarnings: confirmDestructive || step.action === "reinstall",
        },
        {
          actorId,
          ...(options?.trustedPublicKeys ? { trustedPublicKeys: options.trustedPublicKeys } : {}),
        },
      );

      await db
        .updateTable("_sys_apps")
        .set({
          installed_state: "installed",
          uninstalled_at: null,
          source_kind: diskPkg.sourceKind,
          source_hash: diskPkg.sourceHash,
          depends_json: sql`${JSON.stringify(diskPkg.depends)}::jsonb`,
        })
        .where("api_name", "=", step.appApiName)
        .execute();
    } else {
      // Re-activate an existing uninstalled DB app with no disk package
      await db
        .updateTable("_sys_apps")
        .set({
          installed_state: "installed",
          uninstalled_at: null,
        })
        .where("api_name", "=", step.appApiName)
        .execute();
    }

    installedApps.push(step.appApiName);
  }

  runtimeCache.clear();
  const listResult = await scanAndListGalleryApps(db, options);

  return {
    installedApps,
    apps: listResult.apps,
  };
}

export async function uninstallGalleryApp(
  db: DbClient,
  runtimeCache: ModelRuntimeCache,
  rawAppApiName: string,
  rawInput: GalleryUninstallInputDto | unknown,
): Promise<GalleryUninstallResponseDto> {
  const parsedName = ApiNameSchema.safeParse(rawAppApiName);
  if (!parsedName.success) {
    throw new GalleryError("GALLERY_APP_NOT_FOUND", `App "${rawAppApiName}" not found`, 404);
  }
  const appApiName = parsedName.data;

  const parsedInput = GalleryUninstallInputDtoSchema.safeParse(rawInput);
  if (!parsedInput.success) {
    throw new GalleryError(
      "GALLERY_INVALID_INPUT",
      parsedInput.error.issues.map((i) => i.message).join("; "),
      400,
    );
  }
  const { mode, confirmAppName } = parsedInput.data;

  const allApps = await db
    .selectFrom("_sys_apps")
    .select(["id", "api_name", "installed_state", "depends_json"])
    .execute();

  const target = allApps.find((a) => a.api_name === appApiName);
  if (!target) {
    throw new GalleryError("GALLERY_APP_NOT_FOUND", `App "${appApiName}" not found`, 404);
  }

  const dependentSet = new Set(
    allApps
      .filter(
        (a) =>
          a.api_name !== appApiName &&
          a.installed_state === "installed" &&
          toStringArray(a.depends_json).includes(appApiName),
      )
      .map((a) => a.api_name),
  );

  // Also check _sys_relations for active cross-app FK references pointing into this app
  let fkRefQuery = db
    .selectFrom("_sys_relations as r")
    .innerJoin("_sys_models as tm", "tm.id", "r.target_model_id")
    .innerJoin("_sys_fields as sf", "sf.id", "r.field_id")
    .innerJoin("_sys_models as sm", "sm.id", "sf.model_id")
    .innerJoin("_sys_apps as sa", "sa.id", "sm.app_id")
    .select(["sa.api_name as source_app_api_name"])
    .where("tm.app_id", "=", target.id)
    .where("sm.app_id", "!=", target.id)
    .where("sm.status", "=", "active")
    .where("sf.status", "=", "active");
  if (mode === "safe") {
    fkRefQuery = fkRefQuery.where("sa.installed_state", "=", "installed");
  }
  const fkRefRows = await fkRefQuery.distinct().execute();

  for (const row of fkRefRows) {
    dependentSet.add(row.source_app_api_name);
  }

  const dependents = [...dependentSet].sort((a, b) => a.localeCompare(b));

  if (dependents.length > 0) {
    throw new GalleryError(
      "GALLERY_HAS_DEPENDENTS",
      `Cannot uninstall "${appApiName}" because installed app(s) depend on it: ${dependents.join(", ")}`,
      409,
    );
  }

  if (mode === "safe") {
    const now = new Date();
    await db
      .updateTable("_sys_apps")
      .set({
        installed_state: "uninstalled",
        uninstalled_at: now,
      })
      .where("id", "=", target.id)
      .execute();

    runtimeCache.clear();

    return {
      appApiName,
      mode: "safe",
      uninstalledAt: now.toISOString(),
      schemaDropped: false,
    };
  }

  // Purge mode: require exact appApiName confirmation
  if (confirmAppName !== appApiName) {
    throw new GalleryError(
      "GALLERY_PURGE_CONFIRMATION_MISMATCH",
      `Purge confirmation must exactly match "${appApiName}"`,
      400,
    );
  }

  await purgeAppAndSchema(db, target.id);

  runtimeCache.clear();

  return {
    appApiName,
    mode: "purge",
    uninstalledAt: null,
    schemaDropped: true,
  };
}
