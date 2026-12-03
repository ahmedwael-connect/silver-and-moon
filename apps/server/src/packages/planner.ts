import { createHash } from "node:crypto";
import {
  canonicalizeSmappJson,
  compareSemver,
  type DesiredFieldSpec,
  type DesiredModelSpec,
  type PackageIssue,
  type PackageModelPlanSummary,
  type PackagePlanInput,
  PackagePlanInputSchema,
  type PackagePlanResponse,
  SEMVER_PATTERN,
  type SemverComparison,
  type SmappField,
} from "@erp/shared";
import { planModelChange } from "../metadata/rebuild/planner.js";
import { type DbExecutor, getModelWithFields } from "../metadata/repository.js";
import { PackageError } from "./errors.js";

function buildDesiredFieldConfig(
  field: SmappField,
  sequenceNameToId: ReadonlyMap<string, string>,
  resolvedTargetModelId?: string,
): Record<string, unknown> {
  const base: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(field.config)) {
    if (k === "sequenceName" && typeof v === "string") {
      const seqId = sequenceNameToId.get(v);
      if (seqId) {
        base.sequenceId = seqId;
      }
      continue;
    }
    base[k] = v;
  }
  if (field.type === "many_to_one" && field.relation) {
    return {
      ...base,
      ...(resolvedTargetModelId ? { targetModelId: resolvedTargetModelId } : {}),
      onDelete: field.relation.onDelete,
    };
  }
  return base;
}

export async function planAppPackage(
  db: DbExecutor,
  rawInput: PackagePlanInput,
): Promise<PackagePlanResponse> {
  const parsed = PackagePlanInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new PackageError("PACKAGE_INVALID", parsed.error.issues.map((i) => i.message).join("; "));
  }
  const { package: pkg, allowDowngrade } = parsed.data;

  const canonical = canonicalizeSmappJson(pkg);
  const checksumSha256 = createHash("sha256").update(canonical, "utf8").digest("hex");

  const blockers: PackageIssue[] = [];
  const warnings: PackageIssue[] = [];

  // 1. Collect & verify cross-app dependencies
  const requiredDeps = new Map<string, Set<string>>();
  for (const dep of pkg.manifest.dependencies) {
    let set = requiredDeps.get(dep.appApiName);
    if (!set) {
      set = new Set<string>();
      requiredDeps.set(dep.appApiName, set);
    }
    for (const m of dep.modelApiNames) {
      set.add(m);
    }
  }
  for (const model of pkg.models) {
    for (const field of model.fields) {
      if (field.relation && field.relation.targetAppApiName !== pkg.manifest.apiName) {
        let set = requiredDeps.get(field.relation.targetAppApiName);
        if (!set) {
          set = new Set<string>();
          requiredDeps.set(field.relation.targetAppApiName, set);
        }
        set.add(field.relation.targetModelApiName);
      }
    }
  }

  // Resolve existing apps & models for dependency and relation target lookup
  const allApps = await db
    .selectFrom("_sys_apps")
    .select(["id", "api_name", "label", "version"])
    .execute();
  const appByApiName = new Map(allApps.map((a) => [a.api_name, a]));

  const allActiveModels = await db
    .selectFrom("_sys_models")
    .select(["id", "app_id", "api_name", "scope", "label", "revision"])
    .where("status", "=", "active")
    .execute();

  const modelLookupByAppAndName = new Map<string, (typeof allActiveModels)[number]>();
  const appIdToApiName = new Map(allApps.map((a) => [a.id, a.api_name]));
  for (const m of allActiveModels) {
    const appApi = appIdToApiName.get(m.app_id);
    if (appApi) {
      modelLookupByAppAndName.set(`${appApi}.${m.api_name}`, m);
    }
  }

  for (const [depAppApi, depModels] of requiredDeps.entries()) {
    const depApp = appByApiName.get(depAppApi);
    if (!depApp) {
      blockers.push({
        code: "PACKAGE_MISSING_DEPENDENCY",
        message: `Missing required dependency app "${depAppApi}"`,
        target: depAppApi,
      });
      continue;
    }
    for (const depModelApi of depModels) {
      if (!modelLookupByAppAndName.has(`${depAppApi}.${depModelApi}`)) {
        blockers.push({
          code: "PACKAGE_MISSING_DEPENDENCY",
          message: `Missing required dependency model "${depAppApi}.${depModelApi}"`,
          target: `${depAppApi}.${depModelApi}`,
        });
      }
    }
  }

  // 2. Detect install vs upgrade + semver check
  const existingApp = appByApiName.get(pkg.manifest.apiName);
  const mode: "install" | "upgrade" = existingApp ? "upgrade" : "install";
  let currentVersion: string | null = null;
  let versionComparison: SemverComparison | null = null;

  if (existingApp) {
    const lastInstall = await db
      .selectFrom("_sys_package_installs")
      .select(["package_version"])
      .where("app_id", "=", existingApp.id)
      .orderBy("installed_at", "desc")
      .limit(1)
      .executeTakeFirst();

    if (lastInstall) {
      currentVersion = lastInstall.package_version;
    } else if (SEMVER_PATTERN.test(existingApp.version)) {
      currentVersion = existingApp.version;
    }

    if (currentVersion !== null) {
      versionComparison = compareSemver(pkg.manifest.version, currentVersion);
      if (versionComparison === "same") {
        warnings.push({
          code: "PACKAGE_SAME_VERSION",
          message: `Package version ${pkg.manifest.version} is already installed; re-applying will run an additive sync`,
          target: pkg.manifest.apiName,
        });
      } else if (versionComparison === "downgrade") {
        if (!allowDowngrade) {
          blockers.push({
            code: "PACKAGE_DOWNGRADE_BLOCKED",
            message: `Incoming version ${pkg.manifest.version} is older than installed version ${currentVersion}`,
            target: pkg.manifest.apiName,
          });
        } else {
          warnings.push({
            code: "PACKAGE_DOWNGRADE_ALLOWED",
            message: `Downgrading from ${currentVersion} to ${pkg.manifest.version} (allowed by operator)`,
            target: pkg.manifest.apiName,
          });
        }
      }
    }
  }

  // 3. Plan models (create vs additive M2 planModelChange)
  const existingSequences = existingApp
    ? await db
        .selectFrom("_sys_sequences")
        .select(["id", "name"])
        .where("app_id", "=", existingApp.id)
        .execute()
    : [];
  const sequenceNameToId = new Map(existingSequences.map((s) => [s.name, s.id]));

  const modelPlans: PackageModelPlanSummary[] = [];

  for (const incomingModel of pkg.models) {
    const existingModelSummary = existingApp
      ? modelLookupByAppAndName.get(`${pkg.manifest.apiName}.${incomingModel.apiName}`)
      : undefined;

    if (!existingModelSummary) {
      modelPlans.push({
        modelApiName: incomingModel.apiName,
        action: "create",
        newFieldCount: incomingModel.fields.length,
        existingFieldCount: 0,
        highestClass: "safe",
        stepCount: 1 + incomingModel.fields.length,
        steps: [
          {
            op: "create_model",
            class: "safe",
            description: `Create model "${incomingModel.apiName}" (${incomingModel.fields.length} fields)`,
          },
        ],
        warnings: [],
      });
      continue;
    }

    if (existingModelSummary.scope !== incomingModel.scope) {
      blockers.push({
        code: "PACKAGE_SCOPE_CONFLICT",
        message: `Model "${incomingModel.apiName}" has scope "${existingModelSummary.scope}" in target database, cannot change to "${incomingModel.scope}"`,
        target: incomingModel.apiName,
      });
      modelPlans.push({
        modelApiName: incomingModel.apiName,
        action: "unchanged",
        newFieldCount: 0,
        existingFieldCount: 0,
        highestClass: "blocked",
        stepCount: 0,
        steps: [],
        warnings: [],
      });
      continue;
    }

    const currentModel = await getModelWithFields(db, existingModelSummary.id);
    if (!currentModel) {
      continue;
    }

    const existingByApi = new Map(currentModel.fields.map((f) => [f.apiName, f]));
    const incomingByApi = new Map(incomingModel.fields.map((f) => [f.apiName, f]));

    const desiredFields: DesiredFieldSpec[] = [];
    const deferredNewRelationSteps: Array<{
      op: string;
      class: "safe";
      description: string;
    }> = [];
    let newFieldCount = 0;

    // Keep all existing customer-added fields first (additive-only)
    for (const existingField of currentModel.fields) {
      const incomingField = incomingByApi.get(existingField.apiName);
      if (!incomingField) {
        desiredFields.push({
          id: existingField.id,
          apiName: existingField.apiName,
          label: existingField.label,
          type: existingField.type,
          required: existingField.required,
          unique: existingField.unique,
          config: existingField.config,
        });
        continue;
      }

      let targetModelId: string | undefined;
      if (incomingField.type === "many_to_one" && incomingField.relation) {
        const target = modelLookupByAppAndName.get(
          `${incomingField.relation.targetAppApiName}.${incomingField.relation.targetModelApiName}`,
        );
        targetModelId = target?.id;
        if (!targetModelId && incomingField.relation.targetAppApiName === pkg.manifest.apiName) {
          // Target is a new model in the same package; will be added in pass 2
          desiredFields.push({
            id: existingField.id,
            apiName: existingField.apiName,
            label: existingField.label,
            type: existingField.type,
            required: existingField.required,
            unique: existingField.unique,
            config: existingField.config,
          });
          continue;
        }
      }

      desiredFields.push({
        id: existingField.id,
        apiName: incomingField.apiName,
        label: incomingField.label,
        type: incomingField.type,
        required: incomingField.required,
        unique: incomingField.unique,
        config: buildDesiredFieldConfig(incomingField, sequenceNameToId, targetModelId),
      });
    }

    // Add new fields from incoming package
    for (const incomingField of incomingModel.fields) {
      if (existingByApi.has(incomingField.apiName)) {
        continue;
      }
      newFieldCount += 1;

      if (incomingField.type === "many_to_one" && incomingField.relation) {
        const target = modelLookupByAppAndName.get(
          `${incomingField.relation.targetAppApiName}.${incomingField.relation.targetModelApiName}`,
        );
        if (!target) {
          if (incomingField.relation.targetAppApiName === pkg.manifest.apiName) {
            deferredNewRelationSteps.push({
              op: "add_field",
              class: "safe",
              description: `Add relation field "${incomingField.apiName}" -> "${incomingField.relation.targetModelApiName}"`,
            });
          }
          continue;
        }
        desiredFields.push({
          clientKey: `pkg_${incomingField.apiName}`,
          apiName: incomingField.apiName,
          label: incomingField.label,
          type: incomingField.type,
          required: incomingField.required,
          unique: incomingField.unique,
          config: buildDesiredFieldConfig(incomingField, sequenceNameToId, target.id),
        });
        continue;
      }

      desiredFields.push({
        clientKey: `pkg_${incomingField.apiName}`,
        apiName: incomingField.apiName,
        label: incomingField.label,
        type: incomingField.type,
        required: incomingField.required,
        unique: incomingField.unique,
        config: buildDesiredFieldConfig(incomingField, sequenceNameToId),
      });
    }

    const desiredSpec: DesiredModelSpec = {
      apiName: incomingModel.apiName,
      label: incomingModel.label,
      fields: desiredFields,
    };

    const m2Plan = await planModelChange(db, currentModel.id, desiredSpec);
    if (m2Plan.highestClass === "blocked") {
      const blockedReason =
        m2Plan.steps.find((s) => s.class === "blocked")?.blockedReason ??
        `Model "${incomingModel.apiName}" upgrade plan is blocked`;
      blockers.push({
        code: "PLAN_BLOCKED",
        message: blockedReason,
        target: incomingModel.apiName,
      });
    } else if (m2Plan.highestClass === "destructive" || m2Plan.warnings.length > 0) {
      warnings.push({
        code: "MODEL_REBUILD_WARNING",
        message:
          m2Plan.warnings[0] ??
          `Model "${incomingModel.apiName}" requires ${m2Plan.highestClass} schema changes`,
        target: incomingModel.apiName,
      });
    }

    const combinedSteps = [
      ...m2Plan.steps.map((s) => ({
        op: s.op,
        class: s.class,
        description: s.description,
      })),
      ...deferredNewRelationSteps,
    ];

    modelPlans.push({
      modelApiName: incomingModel.apiName,
      action: combinedSteps.length > 0 ? "update" : "unchanged",
      newFieldCount,
      existingFieldCount: currentModel.fields.length,
      highestClass: combinedSteps.length > 0 ? m2Plan.highestClass : null,
      stepCount: combinedSteps.length,
      steps: combinedSteps,
      warnings: m2Plan.warnings,
    });
  }

  return {
    mode,
    appApiName: pkg.manifest.apiName,
    appLabel: pkg.manifest.label,
    incomingVersion: pkg.manifest.version,
    currentVersion,
    versionComparison,
    checksumSha256,
    blockers,
    warnings,
    modelPlans,
    itemCounts: {
      models: pkg.models.length,
      sequences: pkg.sequences.length,
      workflows: pkg.workflows.length,
      rules: pkg.rules.length,
      scripts: pkg.scripts.length,
      actions: pkg.actions.length,
      wizards: pkg.wizards.length,
      printTemplates: pkg.printTemplates.length,
      dashboards: pkg.dashboards.length,
      schedules: pkg.schedules.length,
      permissions: pkg.permissions?.length ?? 0,
    },
    hasPermissions: (pkg.permissions?.length ?? 0) > 0,
  };
}
