import {
  compareSemver,
  LATEST_SDK_VERSION,
  type ManifestMigrationStep,
  type PackageCompatibilitySummary,
  PLATFORM_VERSION,
  SMAPP_LATEST_FORMAT_VERSION,
  SmappManifestSchema,
  type SmappPackage,
  SmappPackageSchema,
} from "@erp/shared";
import { PackageError } from "./errors.js";

export interface PackageMigrationResult {
  package: SmappPackage;
  compatibility: PackageCompatibilitySummary;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Validates the raw package's `formatVersion`, `manifest`, and `minPlatformVersion`
 * before signature verification or manifest migration.
 *
 * Preserves 400 PACKAGE_INVALID for malformed manifests (e.g., M8a B14) while
 * returning 422 UNSUPPORTED_FORMAT_VERSION / 422 PLATFORM_VERSION_TOO_OLD for
 * valid-manifest packages targeting newer platform versions.
 */
export function assertPackageVersionCompatible(rawPkg: unknown): void {
  if (!isPlainRecord(rawPkg)) {
    throw new PackageError("PACKAGE_INVALID", "Package payload must be a JSON object");
  }

  const formatVersion = rawPkg.formatVersion;
  const manifestRes = SmappManifestSchema.safeParse(rawPkg.manifest);

  if (typeof formatVersion === "number" && Number.isInteger(formatVersion)) {
    if (formatVersion > SMAPP_LATEST_FORMAT_VERSION && manifestRes.success) {
      throw new PackageError(
        "UNSUPPORTED_FORMAT_VERSION",
        `Package formatVersion ${formatVersion} is not supported by platform ${PLATFORM_VERSION} (max supported: ${SMAPP_LATEST_FORMAT_VERSION})`,
      );
    }
    if (formatVersion < 1 || formatVersion > SMAPP_LATEST_FORMAT_VERSION) {
      throw new PackageError(
        "PACKAGE_INVALID",
        `Invalid package formatVersion: ${String(formatVersion)}`,
      );
    }
  } else {
    throw new PackageError("PACKAGE_INVALID", "Package formatVersion must be an integer (1 or 2)");
  }

  if (!manifestRes.success) {
    throw new PackageError(
      "PACKAGE_INVALID",
      manifestRes.error.issues.map((i) => i.message).join("; "),
    );
  }

  const minPlatformVersion = manifestRes.data.minPlatformVersion;
  if (minPlatformVersion && compareSemver(minPlatformVersion, PLATFORM_VERSION) === "upgrade") {
    throw new PackageError(
      "PLATFORM_VERSION_TOO_OLD",
      `Package requires platform version >= ${minPlatformVersion}, but running platform is ${PLATFORM_VERSION}`,
    );
  }
}

/**
 * Deterministic chained manifest migrator (`v1 -> v2`).
 * Never mutates user script source code (`sourceTs` / `compiledJs`).
 */
export function migrateSmappPackage(rawPkg: unknown): PackageMigrationResult {
  assertPackageVersionCompatible(rawPkg);

  const cloned = JSON.parse(JSON.stringify(rawPkg)) as Record<string, unknown>;
  const sourceFormatVersion = cloned.formatVersion as number;
  const appliedMigrations: ManifestMigrationStep[] = [];

  if (sourceFormatVersion === 1) {
    cloned.formatVersion = SMAPP_LATEST_FORMAT_VERSION;
    appliedMigrations.push({
      id: "v1_to_v2_format_version",
      fromVersion: 1,
      toVersion: 2,
      description: "Upgraded package formatVersion from 1 to 2",
      affectedPath: "formatVersion",
    });

    if (isPlainRecord(cloned.manifest) && cloned.manifest.sdkVersion === undefined) {
      cloned.manifest.sdkVersion = "1.5";
      appliedMigrations.push({
        id: "v1_to_v2_default_sdk_version",
        fromVersion: 1,
        toVersion: 2,
        description: 'Assigned default sdkVersion "1.5" for formatVersion 1 package',
        affectedPath: "manifest.sdkVersion",
      });
    }

    if (Array.isArray(cloned.models)) {
      for (const model of cloned.models) {
        if (!isPlainRecord(model) || !Array.isArray(model.fields)) continue;
        const modelApiName = typeof model.apiName === "string" ? model.apiName : "unknown";
        for (const field of model.fields) {
          if (!isPlainRecord(field)) continue;
          if (field.type === "relation") {
            field.type = "many_to_one";
            const fieldApiName = typeof field.apiName === "string" ? field.apiName : "unknown";
            appliedMigrations.push({
              id: "v1_to_v2_relation_field_alias",
              fromVersion: 1,
              toVersion: 2,
              description: `Normalized legacy field type "relation" to "many_to_one" on ${modelApiName}.${fieldApiName}`,
              affectedPath: `models.${modelApiName}.fields.${fieldApiName}.type`,
            });
          }
        }
      }
    }

    if (Array.isArray(cloned.actions)) {
      for (const action of cloned.actions) {
        if (!isPlainRecord(action)) continue;
        if (action.formLocation === undefined) {
          action.formLocation = "bar";
          const actionName = typeof action.name === "string" ? action.name : "unknown";
          appliedMigrations.push({
            id: "v1_to_v2_action_form_location",
            fromVersion: 1,
            toVersion: 2,
            description: `Defaulted missing formLocation to "bar" on action ${actionName}`,
            affectedPath: `actions.${actionName}.formLocation`,
          });
        }
      }
    }

    const defaultedCollections: string[] = [];
    if (cloned.menus === undefined) {
      cloned.menus = [];
      defaultedCollections.push("menus");
    }
    if (cloned.settingDefinitions === undefined) {
      cloned.settingDefinitions = [];
      defaultedCollections.push("settingDefinitions");
    }
    if (cloned.activityTypes === undefined) {
      cloned.activityTypes = [];
      defaultedCollections.push("activityTypes");
    }
    if (defaultedCollections.length > 0) {
      appliedMigrations.push({
        id: "v1_to_v2_default_collections",
        fromVersion: 1,
        toVersion: 2,
        description: `Initialized missing v2 collections: ${defaultedCollections.join(", ")}`,
        affectedPath: defaultedCollections.join(","),
      });
    }
  }

  const parsed = SmappPackageSchema.safeParse(cloned);
  if (!parsed.success) {
    throw new PackageError("PACKAGE_INVALID", parsed.error.issues.map((i) => i.message).join("; "));
  }

  const effectiveSdkVersion = parsed.data.manifest.sdkVersion ?? LATEST_SDK_VERSION;

  return {
    package: parsed.data,
    compatibility: {
      sourceFormatVersion,
      targetFormatVersion: SMAPP_LATEST_FORMAT_VERSION,
      effectiveSdkVersion,
      minPlatformVersion: parsed.data.manifest.minPlatformVersion ?? null,
      migrated: appliedMigrations.length > 0,
      appliedMigrations,
    },
  };
}
