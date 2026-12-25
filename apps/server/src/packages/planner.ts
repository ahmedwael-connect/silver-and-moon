import { createHash } from "node:crypto";
import { z } from "zod";
import {
  canonicalizeSmappJson,
  compareSemver,
  type DesiredFieldSpec,
  type DesiredModelSpec,
  type LicenseStatus,
  type PackageIssue,
  type PackageModelExtensionPlanSummary,
  type PackageModelPlanSummary,
  type PackagePlanInput,
  type PackagePlanResponse,
  SEMVER_PATTERN,
  type SemverComparison,
  type SmappField,
  SmappLicenseTokenSchema,
  type SmappPackage,
} from "@erp/shared";
import type { TrustedPublicKey } from "../config.js";
import { planModelChange } from "../metadata/rebuild/planner.js";
import { type DbExecutor, getModelWithFields } from "../metadata/repository.js";
import { getTrustedPublicKeys, verifySmappPackageSignature } from "./crypto.js";
import { PackageError } from "./errors.js";
import { evaluateLicenseToken } from "./licenses.js";
import { assertPackageVersionCompatible, migrateSmappPackage } from "./migrator.js";
import { buildExtensionFieldConfig, isOwnedByExtension } from "./model-extensions.js";

const RawPlanEnvelopeSchema = z.object({
  package: z.unknown(),
  allowDowngrade: z.boolean().default(false),
  licenseToken: SmappLicenseTokenSchema.optional(),
});

function isRelationFieldType(type: string): boolean {
  return type === "many_to_one" || type === "one_to_many" || type === "many_to_many";
}

function buildDesiredFieldConfig(
  field: SmappField,
  sequenceNameToId: ReadonlyMap<string, string>,
  resolvedTargetModelId?: string,
  resolvedInverseFieldId?: string,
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
      ...(field.relation.domain !== undefined ? { domain: field.relation.domain } : {}),
    };
  }
  if (field.type === "many_to_many" && field.relation) {
    return {
      ...base,
      ...(resolvedTargetModelId ? { targetModelId: resolvedTargetModelId } : {}),
      ...(field.relation.domain !== undefined ? { domain: field.relation.domain } : {}),
    };
  }
  if (field.type === "one_to_many" && field.relation) {
    return {
      ...base,
      ...(resolvedTargetModelId ? { targetModelId: resolvedTargetModelId } : {}),
      ...(resolvedInverseFieldId ? { inverseFieldId: resolvedInverseFieldId } : {}),
      ...(field.relation.columns ? { columns: field.relation.columns } : {}),
      ...(field.relation.sumColumns ? { sumColumns: field.relation.sumColumns } : {}),
      ...(field.relation.domain !== undefined ? { domain: field.relation.domain } : {}),
      ...(field.relation.allowLinkExisting !== undefined
        ? { allowLinkExisting: field.relation.allowLinkExisting }
        : {}),
      ...(field.relation.allowCreateNew !== undefined
        ? { allowCreateNew: field.relation.allowCreateNew }
        : {}),
      ...(field.relation.allowReassign !== undefined
        ? { allowReassign: field.relation.allowReassign }
        : {}),
    };
  }
  return base;
}

export async function planAppPackage(
  db: DbExecutor,
  rawInput: PackagePlanInput,
  options?: { trustedPublicKeys?: TrustedPublicKey[] },
): Promise<PackagePlanResponse> {
  const envelope = RawPlanEnvelopeSchema.safeParse(rawInput);
  if (!envelope.success) {
    throw new PackageError(
      "PACKAGE_INVALID",
      envelope.error.issues.map((i) => i.message).join("; "),
    );
  }
  const { package: rawPkg, allowDowngrade, licenseToken } = envelope.data;

  assertPackageVersionCompatible(rawPkg);

  const canonical = canonicalizeSmappJson(rawPkg);
  const checksumSha256 = createHash("sha256").update(canonical, "utf8").digest("hex");

  const blockers: PackageIssue[] = [];
  const warnings: PackageIssue[] = [];

  // 0. Verify Ed25519 signature against the RAW incoming package BEFORE manifest migration
  const trustedKeys = getTrustedPublicKeys(options?.trustedPublicKeys);
  const sigResult = verifySmappPackageSignature(rawPkg as SmappPackage, trustedKeys);

  // Run deterministic v1 -> v2 manifest migration (does not mutate user script source)
  const { package: pkg, compatibility } = migrateSmappPackage(rawPkg);

  if (sigResult.status === "invalid" || sigResult.status === "untrusted_key") {
    blockers.push({
      code: sigResult.errorCode ?? "PACKAGE_SIGNATURE_INVALID",
      message: sigResult.message ?? "Package signature verification failed",
      target: pkg.manifest.apiName,
    });
  }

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
  for (const ext of pkg.modelExtensions ?? []) {
    if (ext.targetAppApiName !== pkg.manifest.apiName) {
      let set = requiredDeps.get(ext.targetAppApiName);
      if (!set) {
        set = new Set<string>();
        requiredDeps.set(ext.targetAppApiName, set);
      }
      set.add(ext.targetModelApiName);
    }
    for (const field of ext.fields ?? []) {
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
    .select([
      "id",
      "api_name",
      "label",
      "version",
      "is_locked",
      "publisher_key_id",
      "publisher_name",
      "requires_license",
    ])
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
    if (existingApp.is_locked) {
      if (sigResult.status !== "verified" || sigResult.keyId !== existingApp.publisher_key_id) {
        blockers.push({
          code: "PACKAGE_PUBLISHER_MISMATCH",
          message: `Locked app "${existingApp.api_name}" requires a valid signature from publisher key "${existingApp.publisher_key_id ?? "unknown"}"`,
          target: pkg.manifest.apiName,
        });
      }
    }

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

  // 2b. Offline license verification when required
  const requiresLicense = sigResult.requiresLicense || (existingApp?.requires_license ?? false);
  let licenseStatus: LicenseStatus = "not_required";
  if (requiresLicense) {
    let tokenToCheck = licenseToken;
    if (!tokenToCheck && existingApp) {
      const storedLicense = await db
        .selectFrom("_sys_app_licenses")
        .select(["token_json"])
        .where("app_id", "=", existingApp.id)
        .executeTakeFirst();
      if (storedLicense) {
        const parsedStored = SmappLicenseTokenSchema.safeParse(storedLicense.token_json);
        if (parsedStored.success) {
          tokenToCheck = parsedStored.data;
        } else {
          licenseStatus = "invalid";
        }
      }
    }

    if (!tokenToCheck && licenseStatus !== "invalid") {
      licenseStatus = "missing";
      blockers.push({
        code: "PACKAGE_LICENSE_REQUIRED",
        message: `App "${pkg.manifest.apiName}" requires a valid offline license key`,
        target: pkg.manifest.apiName,
      });
    } else if (tokenToCheck) {
      const evalRes = await evaluateLicenseToken(
        db,
        pkg.manifest.apiName,
        tokenToCheck,
        options?.trustedPublicKeys,
      );
      licenseStatus = evalRes.status;
      if (evalRes.status !== "valid") {
        blockers.push({
          code: evalRes.errorCode ?? "PACKAGE_LICENSE_INVALID",
          message: evalRes.message ?? "Offline license verification failed",
          target: pkg.manifest.apiName,
        });
      }
    } else {
      blockers.push({
        code: "PACKAGE_LICENSE_INVALID",
        message: "Stored offline license token is malformed",
        target: pkg.manifest.apiName,
      });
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
      if (isRelationFieldType(incomingField.type) && incomingField.relation) {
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

      let inverseFieldId: string | undefined;
      if (
        incomingField.type === "one_to_many" &&
        targetModelId &&
        incomingField.relation?.inverseFieldApiName
      ) {
        const inv = await db
          .selectFrom("_sys_fields")
          .select("id")
          .where("model_id", "=", targetModelId)
          .where("api_name", "=", incomingField.relation.inverseFieldApiName)
          .where("status", "=", "active")
          .executeTakeFirst();
        inverseFieldId = inv?.id;
      }

      desiredFields.push({
        id: existingField.id,
        apiName: incomingField.apiName,
        label: incomingField.label,
        type: incomingField.type,
        required: incomingField.required,
        unique: incomingField.unique,
        config: buildDesiredFieldConfig(
          incomingField,
          sequenceNameToId,
          targetModelId,
          inverseFieldId,
        ),
      });
    }

    // Add new fields from incoming package
    for (const incomingField of incomingModel.fields) {
      if (existingByApi.has(incomingField.apiName)) {
        continue;
      }
      newFieldCount += 1;

      if (isRelationFieldType(incomingField.type) && incomingField.relation) {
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
        let inverseFieldId: string | undefined;
        if (incomingField.type === "one_to_many") {
          if (incomingField.relation.inverseFieldApiName) {
            const inv = await db
              .selectFrom("_sys_fields")
              .select("id")
              .where("model_id", "=", target.id)
              .where("api_name", "=", incomingField.relation.inverseFieldApiName)
              .where("status", "=", "active")
              .executeTakeFirst();
            inverseFieldId = inv?.id;
          }
          if (!inverseFieldId) {
            deferredNewRelationSteps.push({
              op: "add_field",
              class: "safe",
              description: `Add one_to_many field "${incomingField.apiName}" -> "${incomingField.relation.targetModelApiName}"`,
            });
            continue;
          }
        }
        desiredFields.push({
          clientKey: `pkg_${incomingField.apiName}`,
          apiName: incomingField.apiName,
          label: incomingField.label,
          type: incomingField.type,
          required: incomingField.required,
          unique: incomingField.unique,
          config: buildDesiredFieldConfig(
            incomingField,
            sequenceNameToId,
            target.id,
            inverseFieldId,
          ),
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

    const m2Plan = await planModelChange(db, currentModel.id, desiredSpec, {
      allowPackageManaged: true,
    });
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

  // 4. Plan cross-app model extensions (additive fields, lock/collision/conflict detection)
  const localModelApiNames = new Set(pkg.models.map((m) => m.apiName));
  const modelExtensionPlans: PackageModelExtensionPlanSummary[] = [];
  for (const ext of pkg.modelExtensions ?? []) {
    const extFields = ext.fields ?? [];
    const targetKey = `${ext.targetAppApiName}.${ext.targetModelApiName}`;
    const targetApp = appByApiName.get(ext.targetAppApiName);
    const targetModelSummary = modelLookupByAppAndName.get(targetKey);

    if (targetApp?.is_locked && ext.targetAppApiName !== pkg.manifest.apiName) {
      blockers.push({
        code: "APP_LOCKED",
        message: `Cannot extend locked target app "${ext.targetAppApiName}"`,
        target: targetKey,
      });
    }

    if (!targetApp || !targetModelSummary) {
      modelExtensionPlans.push({
        targetAppApiName: ext.targetAppApiName,
        targetModelApiName: ext.targetModelApiName,
        newFieldCount: extFields.length,
        existingFieldCount: 0,
        newFieldApiNames: extFields.map((f) => f.apiName),
        scriptCount: ext.scripts?.length ?? 0,
        actionCount: ext.actions?.length ?? 0,
        formLayoutPatchCount: ext.formLayoutPatches?.length ?? 0,
        viewDecorationCount: ext.viewDecorations?.length ?? 0,
        statButtonCount: ext.statButtons?.length ?? 0,
      });
      continue;
    }

    const currentTarget = await getModelWithFields(db, targetModelSummary.id);
    const existingByApi = new Map((currentTarget?.fields ?? []).map((f) => [f.apiName, f]));
    const newFieldApiNames: string[] = [];
    const newFieldsToPlan: SmappField[] = [];
    let existingFieldCount = 0;

    for (const extField of extFields) {
      const existingField = existingByApi.get(extField.apiName);
      if (existingField) {
        existingFieldCount += 1;
        if (existingField.type !== extField.type) {
          blockers.push({
            code: "PACKAGE_INVALID",
            message: `Extension field "${targetKey}.${extField.apiName}" has incompatible type "${extField.type}" (existing field is "${existingField.type}")`,
            target: `${targetKey}.${extField.apiName}`,
          });
        }
      } else {
        newFieldApiNames.push(extField.apiName);
        if (isRelationFieldType(extField.type) && extField.relation) {
          const relTargetKey = `${extField.relation.targetAppApiName}.${extField.relation.targetModelApiName}`;
          const relTarget = modelLookupByAppAndName.get(relTargetKey);
          const isPendingLocalTarget =
            !relTarget &&
            extField.relation.targetAppApiName === pkg.manifest.apiName &&
            localModelApiNames.has(extField.relation.targetModelApiName);
          if (!relTarget && !isPendingLocalTarget) {
            if (extField.relation.targetAppApiName === pkg.manifest.apiName) {
              blockers.push({
                code: "PACKAGE_INVALID",
                message: `Extension relation field "${targetKey}.${extField.apiName}" references unknown target model "${relTargetKey}"`,
                target: `${targetKey}.${extField.apiName}`,
              });
            }
          } else if (relTarget) {
            newFieldsToPlan.push(extField);
          }
        } else {
          newFieldsToPlan.push(extField);
        }
      }
    }

    if (currentTarget && newFieldsToPlan.length > 0) {
      const desiredFields: DesiredFieldSpec[] = currentTarget.fields.map((ef) => ({
        id: ef.id,
        apiName: ef.apiName,
        label: ef.label,
        type: ef.type,
        required: ef.required,
        unique: ef.unique,
        config: ef.config,
      }));
      for (const nf of newFieldsToPlan) {
        let relTargetModelId: string | undefined;
        if (isRelationFieldType(nf.type) && nf.relation) {
          relTargetModelId = modelLookupByAppAndName.get(
            `${nf.relation.targetAppApiName}.${nf.relation.targetModelApiName}`,
          )?.id;
        }
        let relInverseFieldId: string | undefined;
        if (nf.type === "one_to_many" && relTargetModelId && nf.relation?.inverseFieldApiName) {
          const inv = await db
            .selectFrom("_sys_fields")
            .select("id")
            .where("model_id", "=", relTargetModelId)
            .where("api_name", "=", nf.relation.inverseFieldApiName)
            .where("status", "=", "active")
            .executeTakeFirst();
          relInverseFieldId = inv?.id;
        }
        desiredFields.push({
          clientKey: `ext_${nf.apiName}`,
          apiName: nf.apiName,
          label: nf.label,
          type: nf.type,
          required: nf.required,
          unique: nf.unique,
          config: buildExtensionFieldConfig(nf, relTargetModelId, relInverseFieldId),
        });
      }

      const extPlan = await planModelChange(
        db,
        currentTarget.id,
        {
          apiName: currentTarget.apiName,
          label: currentTarget.label,
          fields: desiredFields,
        },
        { allowPackageManaged: true },
      );

      if (extPlan.highestClass === "blocked") {
        const blockedReason =
          extPlan.steps.find((s) => s.class === "blocked")?.blockedReason ??
          `Extension on "${targetKey}" is blocked`;
        blockers.push({
          code: "PLAN_BLOCKED",
          message: blockedReason,
          target: targetKey,
        });
      } else if (
        extPlan.highestClass === "destructive" ||
        extPlan.highestClass === "needs_confirmation" ||
        extPlan.warnings.length > 0
      ) {
        warnings.push({
          code: "MODEL_REBUILD_WARNING",
          message:
            extPlan.warnings[0] ??
            `Extension on "${targetKey}" requires ${extPlan.highestClass} schema changes`,
          target: targetKey,
        });
      }
    }

    for (const sc of ext.scripts ?? []) {
      const existingScript = await db
        .selectFrom("_sys_scripts")
        .select(["id"])
        .where("app_id", "=", targetApp.id)
        .where("name", "=", sc.name)
        .executeTakeFirst();
      if (existingScript && !isOwnedByExtension(existingScript.id, pkg.manifest.apiName)) {
        blockers.push({
          code: "PACKAGE_INVALID",
          message: `Extension script "${ext.targetAppApiName}.${sc.name}" collides with an existing script not owned by "${pkg.manifest.apiName}"`,
          target: `${targetKey}.${sc.name}`,
        });
      }
    }

    for (const a of ext.actions ?? []) {
      const existingAction = await db
        .selectFrom("_sys_actions")
        .select(["id"])
        .where("model_id", "=", targetModelSummary.id)
        .where("name", "=", a.name)
        .executeTakeFirst();
      if (existingAction && !isOwnedByExtension(existingAction.id, pkg.manifest.apiName)) {
        blockers.push({
          code: "PACKAGE_INVALID",
          message: `Extension action "${targetKey}.${a.name}" collides with an existing action not owned by "${pkg.manifest.apiName}"`,
          target: `${targetKey}.${a.name}`,
        });
      }
    }

    modelExtensionPlans.push({
      targetAppApiName: ext.targetAppApiName,
      targetModelApiName: ext.targetModelApiName,
      newFieldCount: newFieldApiNames.length,
      existingFieldCount,
      newFieldApiNames,
      scriptCount: ext.scripts?.length ?? 0,
      actionCount: ext.actions?.length ?? 0,
      formLayoutPatchCount: ext.formLayoutPatches?.length ?? 0,
      viewDecorationCount: ext.viewDecorations?.length ?? 0,
      statButtonCount: ext.statButtons?.length ?? 0,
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
    signatureStatus: sigResult.status,
    locked: sigResult.locked || (existingApp?.is_locked ?? false),
    requiresLicense,
    publisher: sigResult.publisher ?? existingApp?.publisher_name ?? null,
    keyId: sigResult.keyId ?? existingApp?.publisher_key_id ?? null,
    licenseStatus,
    blockers,
    warnings,
    modelPlans,
    ...(modelExtensionPlans.length > 0 ? { modelExtensions: modelExtensionPlans } : {}),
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
    compatibility,
  };
}
