import { z } from "zod";
import {
  type DesiredFieldSpec,
  type DesiredModelSpec,
  extractExpressionFieldRefs,
  extractFormulaLineRefs,
  getFieldFormula,
  getNextCronRun,
  type ModelSettings,
  type PackageApplyInput,
  type PackageApplyResponse,
  type PackageInstallRecord,
  parseExpression,
  type SettingOption,
  type SmappField,
  SmappLicenseTokenSchema,
  type SmappMenuNode,
  type SmappPackage,
  validateUuid,
} from "@erp/shared";
import { sql } from "kysely";
import type { TrustedPublicKey } from "../config.js";
import type { ModelRuntimeCache } from "../data/runtime.js";
import type { DbClient } from "../db/client.js";
import { validateAppIconConfig } from "../metadata/app-icon.js";
import { type DdlFieldPlanInput, planCreateAppSchema, planCreateModel } from "../metadata/ddl.js";
import { validateFieldDefinition } from "../metadata/field-types.js";
import { generateId } from "../metadata/ids.js";
import { createIndexInTrx } from "../metadata/indexes.js";
import { applyModelChangeInTrx } from "../metadata/rebuild/executor.js";
import { planModelChange } from "../metadata/rebuild/planner.js";
import {
  type DbExecutor,
  getModelWithFields,
  insertApp,
  insertChangeLog,
  insertFields,
  insertModel,
} from "../metadata/repository.js";
import { compileScriptSource } from "../scripting/compiler.js";
import { compileCustomViewTs } from "../custom-views/compiler.js";
import { PACKAGE_ERROR_HTTP_STATUS, PackageError, type PackageErrorCode } from "./errors.js";
import { upsertAppLicense } from "./licenses.js";
import { SEALED_SOURCE_PLACEHOLDER } from "./locks.js";
import { migrateSmappPackage } from "./migrator.js";
import { applyModelExtensionsInTrx } from "./model-extensions.js";
import { planAppPackage } from "./planner.js";

const RawApplyEnvelopeSchema = z.object({
  package: z.unknown(),
  allowDowngrade: z.boolean().default(false),
  confirmWarnings: z.boolean().default(false),
  applyPermissions: z.boolean().default(false),
  licenseToken: SmappLicenseTokenSchema.optional(),
});

const DDL_ADVISORY_LOCK_KEY = 7357001;

export interface ApplyPackageOptions {
  actorId?: string | null;
  runtimeCache?: ModelRuntimeCache;
  trustedPublicKeys?: TrustedPublicKey[];
  onBeforeCommit?: (trx: DbExecutor) => Promise<void>;
}

function isRelationFieldType(type: string): boolean {
  return type === "many_to_one" || type === "one_to_many" || type === "many_to_many";
}

function formulaReferencesAny(
  field: SmappField,
  targetFieldApiNames: ReadonlySet<string>,
  deferAllRollups = false,
): boolean {
  const formula = getFieldFormula(field);
  if (!formula) return false;
  if (!deferAllRollups && targetFieldApiNames.size === 0) return false;
  try {
    const ast = parseExpression(formula);
    const lineRefs = extractFormulaLineRefs(ast);
    if (lineRefs.length > 0) {
      if (deferAllRollups) return true;
      if (lineRefs.some((r) => targetFieldApiNames.has(r.o2mField))) return true;
    }
    const refs = extractExpressionFieldRefs(ast);
    return refs.some((ref) => targetFieldApiNames.has(ref));
  } catch {
    // Leave invalid formula syntax intact so Pass 2 validation reports the real error.
    return false;
  }
}

function buildDesiredFieldConfig(
  field: SmappField,
  sequenceNameToId: ReadonlyMap<string, string>,
  resolvedTargetModelId?: string,
  resolvedInverseFieldId?: string,
  omitFormula = false,
): Record<string, unknown> {
  const base: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(field.config)) {
    if (k === "formula" && omitFormula) {
      continue;
    }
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

export async function applyAppPackage(
  db: DbClient,
  rawInput: PackageApplyInput,
  options?: ApplyPackageOptions,
): Promise<PackageApplyResponse> {
  const envelope = RawApplyEnvelopeSchema.safeParse(rawInput);
  if (!envelope.success) {
    throw new PackageError(
      "PACKAGE_INVALID",
      envelope.error.issues.map((i) => i.message).join("; "),
    );
  }
  const {
    package: rawPkg,
    allowDowngrade,
    confirmWarnings,
    applyPermissions,
    licenseToken,
  } = envelope.data;
  const actorId = options?.actorId ?? null;

  const result = await db.transaction().execute(async (trx) => {
    await sql`SELECT pg_advisory_xact_lock(${DDL_ADVISORY_LOCK_KEY})`.execute(trx);

    // Re-plan inside transaction to prevent TOCTOU drift (verifies raw signature + migrates)
    const plan = await planAppPackage(
      trx,
      {
        package: rawPkg as SmappPackage,
        allowDowngrade,
        ...(licenseToken ? { licenseToken } : {}),
      },
      { ...(options?.trustedPublicKeys ? { trustedPublicKeys: options.trustedPublicKeys } : {}) },
    );

    const { package: pkg, compatibility } = migrateSmappPackage(rawPkg);

    if (plan.blockers.length > 0) {
      const first = plan.blockers[0];
      if (first && first.code in PACKAGE_ERROR_HTTP_STATUS) {
        throw new PackageError(first.code as PackageErrorCode, first.message);
      }
      throw new PackageError("PACKAGE_INVALID", first?.message ?? "Package plan is blocked");
    }

    if (plan.warnings.length > 0 && !confirmWarnings) {
      throw new PackageError(
        "PACKAGE_CONFIRMATION_REQUIRED",
        `Package apply has ${plan.warnings.length} warning(s); set confirmWarnings: true to proceed`,
      );
    }

    // 1. App create or update
    const markManaged = plan.locked;
    const validatedIconConfig =
      pkg.manifest.iconConfig !== undefined ? validateAppIconConfig(pkg.manifest.iconConfig) : null;
    let appId: string;
    if (plan.mode === "install") {
      appId = generateId();
      await insertApp(trx, {
        id: appId,
        apiName: pkg.manifest.apiName,
        label: pkg.manifest.label,
        iconConfig: validatedIconConfig,
      });
      await trx
        .updateTable("_sys_apps")
        .set({
          version: pkg.manifest.version,
          is_locked: plan.locked,
          publisher_key_id: plan.keyId,
          publisher_name: plan.publisher,
          requires_license: plan.requiresLicense,
          sdk_version: compatibility.effectiveSdkVersion,
          source_format_version: compatibility.sourceFormatVersion,
          compat_migrations_json: sql`${JSON.stringify(compatibility.appliedMigrations)}::jsonb`,
        })
        .where("id", "=", appId)
        .execute();

      const ddl = planCreateAppSchema(appId);
      for (const stmt of ddl) {
        await sql.raw(stmt.sql).execute(trx);
      }
    } else {
      const existingApp = await trx
        .selectFrom("_sys_apps")
        .select(["id"])
        .where("api_name", "=", pkg.manifest.apiName)
        .executeTakeFirstOrThrow();
      appId = existingApp.id;
      await trx
        .updateTable("_sys_apps")
        .set({
          label: pkg.manifest.label,
          version: pkg.manifest.version,
          ...(pkg.manifest.iconConfig !== undefined ? { icon_config: validatedIconConfig } : {}),
          is_locked: plan.locked,
          publisher_key_id: plan.keyId,
          publisher_name: plan.publisher,
          requires_license: plan.requiresLicense,
          sdk_version: compatibility.effectiveSdkVersion,
          source_format_version: compatibility.sourceFormatVersion,
          compat_migrations_json: sql`${JSON.stringify(compatibility.appliedMigrations)}::jsonb`,
        })
        .where("id", "=", appId)
        .execute();
    }

    if (licenseToken) {
      await upsertAppLicense(trx, appId, { licenseToken }, actorId, options?.trustedPublicKeys);
    }

    // 2. Sequences (before models in case fields reference sequenceId)
    const sequenceNameToId = new Map<string, string>();
    for (const seq of pkg.sequences) {
      const existingSeq = await trx
        .selectFrom("_sys_sequences")
        .select(["id", "revision"])
        .where("app_id", "=", appId)
        .where("name", "=", seq.name)
        .executeTakeFirst();

      if (existingSeq) {
        await trx
          .updateTable("_sys_sequences")
          .set({
            label: seq.label,
            prefix: seq.prefix,
            suffix: seq.suffix,
            padding: seq.padding,
            step: seq.step,
            start_value: seq.startValue,
            reset_period: seq.resetPeriod,
            package_managed: markManaged,
            enabled: seq.enabled,
            revision: existingSeq.revision + 1,
            updated_by: actorId,
            updated_at: new Date(),
          })
          .where("id", "=", existingSeq.id)
          .execute();
        sequenceNameToId.set(seq.name, existingSeq.id);
      } else {
        const seqId = generateId();
        await trx
          .insertInto("_sys_sequences")
          .values({
            id: seqId,
            app_id: appId,
            name: seq.name,
            label: seq.label,
            prefix: seq.prefix,
            suffix: seq.suffix,
            padding: seq.padding,
            step: seq.step,
            start_value: seq.startValue,
            reset_period: seq.resetPeriod,
            package_managed: markManaged,
            enabled: seq.enabled,
            revision: 1,
            created_by: actorId,
            updated_by: actorId,
          })
          .execute();
        sequenceNameToId.set(seq.name, seqId);
      }
    }

    // Load current active models in this app
    const existingAppModels = await trx
      .selectFrom("_sys_models")
      .select(["id", "api_name", "scope", "revision", "settings"])
      .where("app_id", "=", appId)
      .where("status", "=", "active")
      .execute();
    const appModelByApi = new Map(existingAppModels.map((m) => [m.api_name, m]));

    // Pass 1: Create all NEW models without many_to_one fields (to support intra-package & circular relations)
    const newlyCreatedModelIds = new Set<string>();
    const newModelsWithRelations: Array<{
      modelId: string;
      incomingModel: (typeof pkg.models)[number];
    }> = [];

    for (const incomingModel of pkg.models) {
      if (appModelByApi.has(incomingModel.apiName)) {
        continue;
      }

      const modelId = generateId();
      newlyCreatedModelIds.add(modelId);
      const nonRelationFields = incomingModel.fields.filter((f) => !isRelationFieldType(f.type));
      const relationFieldApiNames = new Set(
        incomingModel.fields.filter((f) => isRelationFieldType(f.type)).map((f) => f.apiName),
      );
      const hasRelations = relationFieldApiNames.size > 0;

      const fieldRowsToInsert = nonRelationFields.map((f, idx) => {
        // Defer formulas referencing relations/rollups until Pass 2 adds those relation fields.
        const omitFormula = formulaReferencesAny(f, relationFieldApiNames, true);
        const validated = validateFieldDefinition({
          apiName: f.apiName,
          label: f.label,
          type: f.type,
          required: f.required,
          unique: f.unique,
          config: buildDesiredFieldConfig(f, sequenceNameToId, undefined, undefined, omitFormula),
        });
        const fieldId = generateId();
        return {
          id: fieldId,
          modelId,
          apiName: f.apiName,
          label: f.label,
          type: f.type,
          required: f.required,
          isUnique: f.unique,
          config: validated.config,
          position: idx + 1,
          readableRoles: f.readableRoles ?? null,
          writableRoles: f.writableRoles ?? null,
          sqlType: validated.sqlType,
        };
      });

      const ddlInputs: DdlFieldPlanInput[] = fieldRowsToInsert.map((f) => ({
        id: f.id,
        sqlType: f.sqlType,
        required: f.required,
        unique: f.isUnique,
      }));

      await insertModel(trx, {
        id: modelId,
        appId,
        apiName: incomingModel.apiName,
        label: incomingModel.label,
        scope: incomingModel.scope,
      });

      if (fieldRowsToInsert.length > 0) {
        await insertFields(
          trx,
          fieldRowsToInsert.map((f) => ({
            id: f.id,
            modelId: f.modelId,
            apiName: f.apiName,
            label: f.label,
            type: f.type,
            required: f.required,
            isUnique: f.isUnique,
            config: f.config,
            position: f.position,
            readableRoles: f.readableRoles,
            writableRoles: f.writableRoles,
          })),
        );
      }

      const ddlStatements = planCreateModel({
        appId,
        modelId,
        scope: incomingModel.scope,
        fields: ddlInputs,
      });
      for (const stmt of ddlStatements) {
        await sql.raw(stmt.sql).execute(trx);
      }

      await insertChangeLog(trx, {
        id: generateId(),
        appId,
        modelId,
        revisionFrom: 0,
        revisionTo: 1,
        planHash: "package_install",
        highestClass: "safe_additive",
        steps: [
          {
            id: "s1",
            op: "create_model",
            class: "safe_additive",
            description: `Created model "${incomingModel.apiName}" via package ${pkg.manifest.apiName}@${pkg.manifest.version}`,
            sql: [],
          },
        ],
        appliedBy: actorId,
      });

      appModelByApi.set(incomingModel.apiName, {
        id: modelId,
        api_name: incomingModel.apiName,
        scope: incomingModel.scope,
        revision: 1,
        settings: {},
      });

      if (hasRelations) {
        newModelsWithRelations.push({ modelId, incomingModel });
      }
    }

    // Refresh global active model lookup (now includes all newly created models!)
    const allApps = await trx.selectFrom("_sys_apps").select(["id", "api_name"]).execute();
    const appIdToApi = new Map(allApps.map((a) => [a.id, a.api_name]));
    const allActiveModels = await trx
      .selectFrom("_sys_models")
      .select(["id", "app_id", "api_name"])
      .where("status", "=", "active")
      .execute();
    const targetModelLookup = new Map<string, string>();
    for (const m of allActiveModels) {
      const aApi = appIdToApi.get(m.app_id);
      if (aApi) {
        targetModelLookup.set(`${aApi}.${m.api_name}`, m.id);
      }
    }

    // Pass 2a: Add non-o2m relation fields (many_to_one, many_to_many) + scalar upgrades
    // Pass 2b: Add one_to_many fields (after child many_to_one fields exist)
    for (const pass of ["2a", "2b"] as const) {
      for (const incomingModel of pkg.models) {
        const modelRow = appModelByApi.get(incomingModel.apiName);
        if (!modelRow) continue;

        if (pass === "2a") {
          const isNewlyCreatedWithoutRels =
            newlyCreatedModelIds.has(modelRow.id) &&
            incomingModel.fields.every((f) => !isRelationFieldType(f.type));
          if (isNewlyCreatedWithoutRels) continue;
        } else {
          const hasO2m = incomingModel.fields.some((f) => f.type === "one_to_many");
          if (!hasO2m) continue;
        }

        const currentModel = await getModelWithFields(trx, modelRow.id);
        if (!currentModel) continue;

        const existingByApi = new Map(currentModel.fields.map((f) => [f.apiName, f]));
        const incomingByApi = new Map(incomingModel.fields.map((f) => [f.apiName, f]));
        // In Pass 2a, one_to_many fields not yet on the model are deferred until Pass 2b;
        // omit any formula referencing them so assertValidModelFormulas passes in 2a and
        // validates the complete model once Pass 2b restores the formula alongside the o2m field.
        const pendingO2mApiNames =
          pass === "2a"
            ? new Set(
                incomingModel.fields
                  .filter((f) => f.type === "one_to_many" && !existingByApi.has(f.apiName))
                  .map((f) => f.apiName),
              )
            : new Set<string>();

        const desiredFields: DesiredFieldSpec[] = [];

        // Preserve all existing customer fields first
        for (const existingField of currentModel.fields) {
          const incomingField = incomingByApi.get(existingField.apiName);
          if (!incomingField || (pass === "2a" && incomingField.type === "one_to_many")) {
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
            targetModelId = targetModelLookup.get(
              `${incomingField.relation.targetAppApiName}.${incomingField.relation.targetModelApiName}`,
            );
          }
          let inverseFieldId: string | undefined;
          if (
            incomingField.type === "one_to_many" &&
            targetModelId &&
            incomingField.relation?.inverseFieldApiName
          ) {
            const inv = await trx
              .selectFrom("_sys_fields")
              .select("id")
              .where("model_id", "=", targetModelId)
              .where("api_name", "=", incomingField.relation.inverseFieldApiName)
              .where("status", "=", "active")
              .executeTakeFirst();
            inverseFieldId = inv?.id;
          }

          const omitFormula =
            pass === "2a" && formulaReferencesAny(incomingField, pendingO2mApiNames);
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
              omitFormula,
            ),
            ...(incomingField.readableRoles !== undefined
              ? { readableRoles: incomingField.readableRoles }
              : {}),
            ...(incomingField.writableRoles !== undefined
              ? { writableRoles: incomingField.writableRoles }
              : {}),
          });
        }

        // Append incoming new fields
        for (const incomingField of incomingModel.fields) {
          if (existingByApi.has(incomingField.apiName)) continue;
          if (pass === "2a" && incomingField.type === "one_to_many") continue;
          if (pass === "2b" && incomingField.type !== "one_to_many") continue;

          let targetModelId: string | undefined;
          if (isRelationFieldType(incomingField.type) && incomingField.relation) {
            targetModelId = targetModelLookup.get(
              `${incomingField.relation.targetAppApiName}.${incomingField.relation.targetModelApiName}`,
            );
          }
          let inverseFieldId: string | undefined;
          if (
            incomingField.type === "one_to_many" &&
            targetModelId &&
            incomingField.relation?.inverseFieldApiName
          ) {
            const inv = await trx
              .selectFrom("_sys_fields")
              .select("id")
              .where("model_id", "=", targetModelId)
              .where("api_name", "=", incomingField.relation.inverseFieldApiName)
              .where("status", "=", "active")
              .executeTakeFirst();
            inverseFieldId = inv?.id;
          }

          const omitFormula =
            pass === "2a" && formulaReferencesAny(incomingField, pendingO2mApiNames);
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
              targetModelId,
              inverseFieldId,
              omitFormula,
            ),
            ...(incomingField.readableRoles !== undefined
              ? { readableRoles: incomingField.readableRoles }
              : {}),
            ...(incomingField.writableRoles !== undefined
              ? { writableRoles: incomingField.writableRoles }
              : {}),
          });
        }

        const desiredSpec: DesiredModelSpec = {
          apiName: incomingModel.apiName,
          label: incomingModel.label,
          fields: desiredFields,
        };

        const m2Plan = await planModelChange(trx, currentModel.id, desiredSpec, {
          allowPackageManaged: true,
        });
        if (!m2Plan.isNoop) {
          const ack =
            m2Plan.highestClass === "destructive"
              ? ("destructive" as const)
              : m2Plan.highestClass === "needs_confirmation"
                ? ("needs_confirmation" as const)
                : undefined;
          await applyModelChangeInTrx(trx, currentModel.id, desiredSpec, m2Plan.planHash, ack, {
            appliedBy: actorId,
            allowPackageManaged: true,
          });
        }
      }
    }

    // Pass 3: Mark package-managed flags & apply model settings
    for (const incomingModel of pkg.models) {
      const modelRow = appModelByApi.get(incomingModel.apiName);
      if (!modelRow) continue;

      if (markManaged) {
        await trx
          .updateTable("_sys_models")
          .set({ package_managed: true })
          .where("id", "=", modelRow.id)
          .execute();
        const incomingFieldApis = incomingModel.fields.map((f) => f.apiName);
        if (incomingFieldApis.length > 0) {
          await trx
            .updateTable("_sys_fields")
            .set({ package_managed: true })
            .where("model_id", "=", modelRow.id)
            .where("api_name", "in", incomingFieldApis)
            .execute();
        }
      }

      // Apply model settings (resolve apiName -> fieldId)
      const updatedModel = await getModelWithFields(trx, modelRow.id);
      if (updatedModel && incomingModel.settings) {
        const fieldApiToId = new Map(updatedModel.fields.map((f) => [f.apiName, f.id]));
        const nextSettings: ModelSettings = { ...updatedModel.settings };
        if (incomingModel.settings.displayFieldApiName) {
          const fid = fieldApiToId.get(incomingModel.settings.displayFieldApiName);
          if (fid) nextSettings.displayFieldId = fid;
        }
        if (incomingModel.settings.displayTemplate) {
          nextSettings.displayTemplate = incomingModel.settings.displayTemplate;
        }
        if (incomingModel.settings.defaultColumnApiNames) {
          const colIds = incomingModel.settings.defaultColumnApiNames
            .map((a) => fieldApiToId.get(a))
            .filter((id): id is string => typeof id === "string");
          if (colIds.length > 0) nextSettings.defaultColumnIds = colIds;
        }
        if (incomingModel.settings.softDelete !== undefined) {
          nextSettings.softDelete = incomingModel.settings.softDelete;
        }
        if (incomingModel.settings.statButtons && incomingModel.settings.statButtons.length > 0) {
          nextSettings.statButtons = incomingModel.settings.statButtons;
        }
        if (incomingModel.settings.ledgerConfig !== undefined) {
          nextSettings.ledgerConfig = incomingModel.settings.ledgerConfig;
        }
        if (incomingModel.settings.viewConfig !== undefined) {
          nextSettings.viewConfig = incomingModel.settings.viewConfig;
        }
        if (incomingModel.settings.formLayout) {
          const mapApis = (apis: readonly string[] | undefined): string[] =>
            (apis ?? [])
              .map((a) => fieldApiToId.get(a))
              .filter((id): id is string => typeof id === "string");
          const rawLayout = incomingModel.settings.formLayout;
          nextSettings.formLayout = {
            ...(rawLayout.headerFields !== undefined
              ? { headerFieldIds: mapApis(rawLayout.headerFields) }
              : {}),
            ...(rawLayout.hiddenFields !== undefined
              ? { hiddenFieldIds: mapApis(rawLayout.hiddenFields) }
              : {}),
            ...(rawLayout.sections !== undefined
              ? {
                  sections: rawLayout.sections.map((s) => ({
                    id: s.id,
                    title: s.title,
                    ...(s.collapsed !== undefined ? { collapsed: s.collapsed } : {}),
                    fieldIds: mapApis(s.fields),
                  })),
                }
              : {}),
            ...(rawLayout.tabs !== undefined
              ? {
                  tabs: rawLayout.tabs.map((t) => ({
                    id: t.id,
                    title: t.title,
                    fieldIds: mapApis(t.fields),
                  })),
                }
              : {}),
          };
        }
        await trx
          .updateTable("_sys_models")
          .set({ settings: sql`${JSON.stringify(nextSettings)}::jsonb` })
          .where("id", "=", updatedModel.id)
          .execute();
      }

      // Apply user-defined indexes (create missing indexes)
      if (updatedModel && incomingModel.indexes.length > 0) {
        const fieldApiToId = new Map(updatedModel.fields.map((f) => [f.apiName, f.id]));
        for (const idx of incomingModel.indexes) {
          const existingIdx = await trx
            .selectFrom("_sys_indexes")
            .select(["id"])
            .where("model_id", "=", updatedModel.id)
            .where("name", "=", idx.name)
            .executeTakeFirst();
          if (existingIdx) continue;

          const fieldIds = idx.fieldApiNames
            .map((a) => fieldApiToId.get(a))
            .filter((id): id is string => typeof id === "string");
          if (fieldIds.length !== idx.fieldApiNames.length) continue;

          await createIndexInTrx(
            trx,
            updatedModel.id,
            {
              name: idx.name,
              fieldIds,
              isUnique: idx.isUnique,
            },
            actorId,
          );
          if (markManaged) {
            await trx
              .updateTable("_sys_indexes")
              .set({ package_managed: true })
              .where("model_id", "=", updatedModel.id)
              .where("name", "=", idx.name)
              .execute();
          }
        }
      }
    }

    // Refresh model & field maps for automation items
    const finalModels = await trx
      .selectFrom("_sys_models")
      .select(["id", "api_name", "scope"])
      .where("app_id", "=", appId)
      .where("status", "=", "active")
      .execute();
    const modelApiToId = new Map(finalModels.map((m) => [m.api_name, m.id]));
    const modelIdToScope = new Map(finalModels.map((m) => [m.id, m.scope]));

    const finalFields =
      finalModels.length > 0
        ? await trx
            .selectFrom("_sys_fields")
            .select(["id", "model_id", "api_name"])
            .where(
              "model_id",
              "in",
              finalModels.map((m) => m.id),
            )
            .where("status", "=", "active")
            .execute()
        : [];
    const fieldKeyToId = new Map(finalFields.map((f) => [`${f.model_id}:${f.api_name}`, f.id]));

    // 3. Scripts (libraries topologically sorted so dependent libraries & scripts bundle updated sources, with _sys_script_versions snapshot on update)
    const scriptNameToId = new Map<string, string>();
    const libraryScripts = pkg.scripts.filter((s) => s.trigger === "library");
    const nonLibraryScripts = pkg.scripts.filter((s) => s.trigger !== "library");
    const libByName = new Map(libraryScripts.map((s) => [s.name, s]));
    const orderedLibraries: typeof libraryScripts = [];
    const visitedLibs = new Set<string>();
    const inStackLibs = new Set<string>();
    const LIB_IMPORT_RE = /(?:from|import)\s+["']lib:([a-z_][a-z0-9_]*)["']/g;
    const visitLib = (sc: (typeof libraryScripts)[number]): void => {
      if (visitedLibs.has(sc.name)) return;
      if (inStackLibs.has(sc.name)) {
        throw new PackageError(
          "PACKAGE_INVALID",
          `Circular library import detected involving "lib:${sc.name}"`,
        );
      }
      inStackLibs.add(sc.name);
      const src = sc.sealed ? "" : (sc.sourceTs ?? "");
      LIB_IMPORT_RE.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = LIB_IMPORT_RE.exec(src)) !== null) {
        const depName = match[1];
        if (!depName || depName === sc.name) continue;
        const dep = libByName.get(depName);
        if (dep) visitLib(dep);
      }
      inStackLibs.delete(sc.name);
      visitedLibs.add(sc.name);
      orderedLibraries.push(sc);
    };
    for (const lib of libraryScripts) {
      visitLib(lib);
    }
    const orderedScripts = [...orderedLibraries, ...nonLibraryScripts];
    for (const sc of orderedScripts) {
      const modelId = sc.modelApiName ? (modelApiToId.get(sc.modelApiName) ?? null) : null;
      const isSealed = Boolean(sc.sealed);
      const sourceTsToStore = isSealed ? SEALED_SOURCE_PLACEHOLDER : (sc.sourceTs ?? "");
      const compiledJs = isSealed
        ? (sc.compiledJs ?? "")
        : await compileScriptSource(sourceTsToStore, {
            trigger: sc.trigger,
            resolveLibrary: async (libName) => {
              const libRow = await trx
                .selectFrom("_sys_scripts")
                .select(["name", "source_ts"])
                .where("app_id", "=", appId)
                .where("name", "=", libName)
                .where("trigger", "=", "library")
                .where("enabled", "=", true)
                .executeTakeFirst();
              return libRow ? { name: libRow.name, sourceTs: libRow.source_ts } : null;
            },
          });
      const existingScript = await trx
        .selectFrom("_sys_scripts")
        .select(["id", "revision", "source_ts", "compiled_js"])
        .where("app_id", "=", appId)
        .where("name", "=", sc.name)
        .executeTakeFirst();

      if (existingScript) {
        // Snapshot existing version before updating (idempotent if revision already exists)
        await trx
          .insertInto("_sys_script_versions")
          .values({
            id: generateId(),
            script_id: existingScript.id,
            revision: existingScript.revision,
            source_ts: existingScript.source_ts,
            compiled_js: existingScript.compiled_js,
            created_by: actorId,
          })
          .onConflict((oc) => oc.columns(["script_id", "revision"]).doNothing())
          .execute();

        await trx
          .updateTable("_sys_scripts")
          .set({
            model_id: modelId,
            label: sc.label,
            trigger: sc.trigger,
            watch_fields: sc.watchFields ? sql`${JSON.stringify(sc.watchFields)}::jsonb` : null,
            source_ts: sourceTsToStore,
            compiled_js: compiledJs,
            sealed: isSealed,
            package_managed: markManaged,
            enabled: sc.enabled,
            sdk_version: sc.sdkVersion ?? null,
            revision: existingScript.revision + 1,
            updated_by: actorId,
            updated_at: new Date(),
          })
          .where("id", "=", existingScript.id)
          .execute();

        scriptNameToId.set(sc.name, existingScript.id);
      } else {
        const scriptId = generateId();
        await trx
          .insertInto("_sys_scripts")
          .values({
            id: scriptId,
            app_id: appId,
            model_id: modelId,
            name: sc.name,
            label: sc.label,
            trigger: sc.trigger,
            watch_fields: sc.watchFields ? sql`${JSON.stringify(sc.watchFields)}::jsonb` : null,
            source_ts: sourceTsToStore,
            compiled_js: compiledJs,
            sealed: isSealed,
            package_managed: markManaged,
            enabled: sc.enabled,
            sdk_version: sc.sdkVersion ?? null,
            revision: 1,
            created_by: actorId,
            updated_by: actorId,
          })
          .execute();
        scriptNameToId.set(sc.name, scriptId);
      }
    }

    // 4. Workflows (M51: keyed by (model_id, field_id) for multi-track support)
    const primarySeenByModel = new Set<string>();
    for (let wfIdx = 0; wfIdx < pkg.workflows.length; wfIdx += 1) {
      const wf = pkg.workflows[wfIdx];
      if (!wf) continue;
      const modelId = modelApiToId.get(wf.modelApiName);
      if (!modelId) continue;
      const fieldId = fieldKeyToId.get(`${modelId}:${wf.fieldApiName}`);
      if (!fieldId) continue;

      const transitions = wf.transitions.map((tr) => ({
        name: tr.name,
        label: tr.label,
        fromStates: tr.fromStates,
        toState: tr.toState,
        variant: tr.variant,
        allowedRoles: tr.allowedRoles,
        guardExpr: tr.guardExpr ?? null,
        confirmTitle: tr.confirmTitle ?? null,
        confirmMessage: tr.confirmMessage ?? null,
        scriptId: tr.scriptName ? (scriptNameToId.get(tr.scriptName) ?? null) : null,
      }));

      const isPrimary =
        wf.isPrimary !== undefined ? Boolean(wf.isPrimary) : !primarySeenByModel.has(modelId);
      if (isPrimary) {
        primarySeenByModel.add(modelId);
      }

      const existingWf = await trx
        .selectFrom("_sys_workflows")
        .select(["id", "revision"])
        .where("model_id", "=", modelId)
        .where("field_id", "=", fieldId)
        .executeTakeFirst();

      if (existingWf) {
        await trx
          .updateTable("_sys_workflows")
          .set({
            label: wf.label ?? null,
            is_primary: isPrimary,
            show_in_form: Boolean(wf.showInForm),
            position: wf.position ?? wfIdx,
            initial_state: wf.initialState,
            locked_states: sql`${JSON.stringify(wf.lockedStates)}::jsonb`,
            transitions: sql`${JSON.stringify(transitions)}::jsonb`,
            package_managed: markManaged,
            enabled: wf.enabled,
            revision: existingWf.revision + 1,
            updated_by: actorId,
            updated_at: new Date(),
          })
          .where("id", "=", existingWf.id)
          .execute();
      } else {
        await trx
          .insertInto("_sys_workflows")
          .values({
            id: generateId(),
            app_id: appId,
            model_id: modelId,
            field_id: fieldId,
            label: wf.label ?? null,
            is_primary: isPrimary,
            show_in_form: Boolean(wf.showInForm),
            position: wf.position ?? wfIdx,
            initial_state: wf.initialState,
            locked_states: sql`${JSON.stringify(wf.lockedStates)}::jsonb`,
            transitions: sql`${JSON.stringify(transitions)}::jsonb`,
            package_managed: markManaged,
            enabled: wf.enabled,
            revision: 1,
            created_by: actorId,
            updated_by: actorId,
          })
          .execute();
      }
    }

    // 5. Rules
    for (const r of pkg.rules) {
      const modelId = modelApiToId.get(r.modelApiName);
      if (!modelId) continue;

      const existingRule = await trx
        .selectFrom("_sys_rules")
        .select(["id", "revision"])
        .where("model_id", "=", modelId)
        .where("name", "=", r.name)
        .executeTakeFirst();

      if (existingRule) {
        await trx
          .updateTable("_sys_rules")
          .set({
            label: r.label,
            kind: r.kind,
            target_field: r.targetField ?? null,
            watch_field: r.watchField ?? null,
            expression: r.expression,
            condition_expr: r.conditionExpr ?? null,
            message: r.message ?? null,
            ui_effect: r.uiEffect ?? null,
            package_managed: markManaged,
            enabled: r.enabled,
            revision: existingRule.revision + 1,
            updated_by: actorId,
            updated_at: new Date(),
          })
          .where("id", "=", existingRule.id)
          .execute();
      } else {
        await trx
          .insertInto("_sys_rules")
          .values({
            id: generateId(),
            app_id: appId,
            model_id: modelId,
            name: r.name,
            label: r.label,
            kind: r.kind,
            target_field: r.targetField ?? null,
            watch_field: r.watchField ?? null,
            expression: r.expression,
            condition_expr: r.conditionExpr ?? null,
            message: r.message ?? null,
            ui_effect: r.uiEffect ?? null,
            package_managed: markManaged,
            enabled: r.enabled,
            revision: 1,
            created_by: actorId,
            updated_by: actorId,
          })
          .execute();
      }
    }

    // 5b. Record Rules (ir.rule)
    for (const rr of pkg.recordRules ?? []) {
      const modelId = modelApiToId.get(rr.modelApiName);
      if (!modelId) continue;

      const existingRule = await trx
        .selectFrom("_sys_record_rules")
        .select("id")
        .where("model_id", "=", modelId)
        .where("name", "=", rr.name)
        .executeTakeFirst();

      if (existingRule) {
        await trx
          .updateTable("_sys_record_rules")
          .set({
            description: rr.description ?? null,
            role: rr.role ?? null,
            domain_json: rr.domain,
            perm_read: rr.permRead,
            perm_update: rr.permUpdate,
            perm_delete: rr.permDelete,
            active: rr.active,
            package_managed: markManaged,
            updated_at: new Date(),
          })
          .where("id", "=", existingRule.id)
          .execute();
      } else {
        await trx
          .insertInto("_sys_record_rules")
          .values({
            id: `rr_${generateId()}`,
            app_id: appId,
            model_id: modelId,
            name: rr.name,
            description: rr.description ?? null,
            role: rr.role ?? null,
            domain_json: rr.domain,
            perm_read: rr.permRead,
            perm_update: rr.permUpdate,
            perm_delete: rr.permDelete,
            active: rr.active,
            package_managed: markManaged,
          })
          .execute();
      }
    }

    // 6. Actions
    for (const a of pkg.actions) {
      const modelId = modelApiToId.get(a.modelApiName);
      const scriptId = scriptNameToId.get(a.scriptName);
      if (!modelId || !scriptId) continue;

      const existingAction = await trx
        .selectFrom("_sys_actions")
        .select(["id", "revision"])
        .where("model_id", "=", modelId)
        .where("name", "=", a.name)
        .executeTakeFirst();

      if (existingAction) {
        await trx
          .updateTable("_sys_actions")
          .set({
            script_id: scriptId,
            label: a.label,
            placement: a.placement,
            form_location: a.formLocation ?? "bar",
            variant: a.variant,
            required_permission: a.requiredPermission,
            allowed_roles: sql`${JSON.stringify(a.allowedRoles)}::jsonb`,
            visibility_expr: a.visibilityExpr ?? null,
            confirm_title: a.confirmTitle ?? null,
            confirm_message: a.confirmMessage ?? null,
            position: a.position,
            package_managed: markManaged,
            enabled: a.enabled,
            revision: existingAction.revision + 1,
            updated_by: actorId,
            updated_at: new Date(),
          })
          .where("id", "=", existingAction.id)
          .execute();
      } else {
        await trx
          .insertInto("_sys_actions")
          .values({
            id: generateId(),
            app_id: appId,
            model_id: modelId,
            script_id: scriptId,
            name: a.name,
            label: a.label,
            placement: a.placement,
            form_location: a.formLocation ?? "bar",
            variant: a.variant,
            required_permission: a.requiredPermission,
            allowed_roles: sql`${JSON.stringify(a.allowedRoles)}::jsonb`,
            visibility_expr: a.visibilityExpr ?? null,
            confirm_title: a.confirmTitle ?? null,
            confirm_message: a.confirmMessage ?? null,
            position: a.position,
            package_managed: markManaged,
            enabled: a.enabled,
            revision: 1,
            created_by: actorId,
            updated_by: actorId,
          })
          .execute();
      }
    }

    // 6b. Activity Types
    for (const at of pkg.activityTypes ?? []) {
      const modelId = modelApiToId.get(at.modelApiName);
      if (!modelId) continue;
      const scriptId = at.scriptName ? (scriptNameToId.get(at.scriptName) ?? null) : null;

      const existingAt = await trx
        .selectFrom("_sys_activity_types")
        .select("id")
        .where("model_id", "=", modelId)
        .where("name", "=", at.name)
        .executeTakeFirst();

      if (existingAt) {
        await trx
          .updateTable("_sys_activity_types")
          .set({
            label: at.label,
            icon: at.icon,
            color: at.color,
            default_due_days: at.defaultDueDays,
            script_id: scriptId,
            is_default: at.isDefault,
            enabled: at.enabled,
            position: at.position,
            package_managed: markManaged,
            updated_at: new Date(),
          })
          .where("id", "=", existingAt.id)
          .execute();
      } else {
        await trx
          .insertInto("_sys_activity_types")
          .values({
            id: generateId(),
            app_id: appId,
            model_id: modelId,
            name: at.name,
            label: at.label,
            icon: at.icon,
            color: at.color,
            default_due_days: at.defaultDueDays,
            script_id: scriptId,
            is_default: at.isDefault,
            enabled: at.enabled,
            position: at.position,
            package_managed: markManaged,
          })
          .execute();
      }
    }

    // 6c. Setting Definitions (M21)
    for (const sd of pkg.settingDefinitions ?? []) {
      const modelId = sd.modelApiName ? (modelApiToId.get(sd.modelApiName) ?? null) : null;
      if (sd.modelApiName && !modelId) continue;

      let existingQuery = trx
        .selectFrom("_sys_setting_definitions")
        .select(["id"])
        .where("app_id", "=", appId)
        .where("key", "=", sd.key);
      existingQuery =
        modelId === null
          ? existingQuery.where("model_id", "is", null)
          : existingQuery.where("model_id", "=", modelId);
      const existingSd = await existingQuery.executeTakeFirst();

      const optionsJson = JSON.stringify(sd.options ?? []) as unknown as SettingOption[];
      const defaultJson =
        sd.defaultValue === undefined || sd.defaultValue === null
          ? null
          : JSON.stringify(sd.defaultValue);

      if (existingSd) {
        await trx
          .updateTable("_sys_setting_definitions")
          .set({
            label: sd.label,
            label_ar: sd.labelAr ?? null,
            description: sd.description ?? null,
            field_type: sd.fieldType,
            options_json: optionsJson,
            default_value_json: defaultJson,
            group_name: sd.groupName ?? null,
            sequence: sd.sequence,
            package_managed: markManaged,
            updated_at: new Date(),
          })
          .where("id", "=", existingSd.id)
          .execute();
      } else {
        await trx
          .insertInto("_sys_setting_definitions")
          .values({
            id: generateId(),
            app_id: appId,
            model_id: modelId,
            key: sd.key,
            label: sd.label,
            label_ar: sd.labelAr ?? null,
            description: sd.description ?? null,
            field_type: sd.fieldType,
            options_json: optionsJson,
            default_value_json: defaultJson,
            group_name: sd.groupName ?? null,
            sequence: sd.sequence,
            package_managed: markManaged,
          })
          .execute();
      }
    }

    // 7. Wizards
    for (const w of pkg.wizards) {
      const scriptId = scriptNameToId.get(w.scriptName);
      if (!scriptId) continue;

      const existingWizard = await trx
        .selectFrom("_sys_wizards")
        .select(["id", "revision"])
        .where("app_id", "=", appId)
        .where("name", "=", w.name)
        .executeTakeFirst();

      if (existingWizard) {
        await trx
          .updateTable("_sys_wizards")
          .set({
            script_id: scriptId,
            title: w.title,
            description: w.description ?? null,
            submit_label: w.submitLabel ?? null,
            fields: sql`${JSON.stringify(w.fields)}::jsonb`,
            allowed_roles: sql`${JSON.stringify(w.allowedRoles)}::jsonb`,
            package_managed: markManaged,
            enabled: w.enabled,
            revision: existingWizard.revision + 1,
            updated_by: actorId,
            updated_at: new Date(),
          })
          .where("id", "=", existingWizard.id)
          .execute();
      } else {
        await trx
          .insertInto("_sys_wizards")
          .values({
            id: generateId(),
            app_id: appId,
            script_id: scriptId,
            name: w.name,
            title: w.title,
            description: w.description ?? null,
            submit_label: w.submitLabel ?? null,
            fields: sql`${JSON.stringify(w.fields)}::jsonb`,
            allowed_roles: sql`${JSON.stringify(w.allowedRoles)}::jsonb`,
            package_managed: markManaged,
            enabled: w.enabled,
            revision: 1,
            created_by: actorId,
            updated_by: actorId,
          })
          .execute();
      }
    }

    // 8. Print templates
    for (const pt of pkg.printTemplates) {
      const modelId = modelApiToId.get(pt.modelApiName);
      if (!modelId) continue;

      const existingPt = await trx
        .selectFrom("_sys_print_templates")
        .select(["id", "revision"])
        .where("model_id", "=", modelId)
        .where("name", "=", pt.name)
        .executeTakeFirst();

      if (existingPt) {
        await trx
          .updateTable("_sys_print_templates")
          .set({
            label: pt.label,
            html_body: pt.htmlTemplate,
            css: pt.css ?? "",
            header_html: pt.headerHtml ?? "",
            footer_html: pt.footerHtml ?? "",
            show_page_numbers: pt.showPageNumbers ?? false,
            design_json: pt.designJson ?? null,
            paper_size: pt.paperSize,
            orientation: pt.orientation,
            direction: pt.direction,
            package_managed: markManaged,
            enabled: pt.enabled,
            revision: existingPt.revision + 1,
            updated_by: actorId,
            updated_at: new Date(),
          })
          .where("id", "=", existingPt.id)
          .execute();
      } else {
        await trx
          .insertInto("_sys_print_templates")
          .values({
            id: generateId(),
            app_id: appId,
            model_id: modelId,
            name: pt.name,
            label: pt.label,
            html_body: pt.htmlTemplate,
            css: pt.css ?? "",
            header_html: pt.headerHtml ?? "",
            footer_html: pt.footerHtml ?? "",
            show_page_numbers: pt.showPageNumbers ?? false,
            design_json: pt.designJson ?? null,
            paper_size: pt.paperSize,
            orientation: pt.orientation,
            direction: pt.direction,
            package_managed: markManaged,
            enabled: pt.enabled,
            revision: 1,
            created_by: actorId,
            updated_by: actorId,
          })
          .execute();
      }
    }

    // 8b. Email templates (linked to print templates by name on the same model)
    for (const et of pkg.emailTemplates ?? []) {
      const modelId = modelApiToId.get(et.modelApiName);
      if (!modelId) continue;

      let printTemplateId: string | null = null;
      if (et.printTemplateName) {
        const ptRow = await trx
          .selectFrom("_sys_print_templates")
          .select(["id"])
          .where("model_id", "=", modelId)
          .where("name", "=", et.printTemplateName)
          .executeTakeFirst();
        printTemplateId = ptRow?.id ?? null;
      }

      const existingEt = await trx
        .selectFrom("_sys_email_templates")
        .select(["id", "revision"])
        .where("model_id", "=", modelId)
        .where("name", "=", et.name)
        .executeTakeFirst();

      if (existingEt) {
        await trx
          .updateTable("_sys_email_templates")
          .set({
            label: et.label,
            to_expr: et.toExpr ?? "",
            cc_expr: et.ccExpr ?? "",
            reply_to_expr: et.replyToExpr ?? "",
            subject_template: et.subjectTemplate ?? "",
            body_html: et.bodyHtml ?? "",
            print_template_id: printTemplateId,
            package_managed: markManaged,
            enabled: et.enabled,
            revision: existingEt.revision + 1,
            updated_by: actorId,
            updated_at: new Date(),
          })
          .where("id", "=", existingEt.id)
          .execute();
      } else {
        await trx
          .insertInto("_sys_email_templates")
          .values({
            id: generateId(),
            app_id: appId,
            model_id: modelId,
            name: et.name,
            label: et.label,
            to_expr: et.toExpr ?? "",
            cc_expr: et.ccExpr ?? "",
            reply_to_expr: et.replyToExpr ?? "",
            subject_template: et.subjectTemplate ?? "",
            body_html: et.bodyHtml ?? "",
            print_template_id: printTemplateId,
            package_managed: markManaged,
            enabled: et.enabled,
            revision: 1,
            created_by: actorId,
            updated_by: actorId,
          })
          .execute();
      }
    }

    // 9. Dashboards
    for (const d of pkg.dashboards) {
      const existingDash = await trx
        .selectFrom("_sys_dashboards")
        .select(["id", "app_id", "revision"])
        .where("name", "=", d.name)
        .executeTakeFirst();

      if (existingDash) {
        await trx
          .updateTable("_sys_dashboards")
          .set({
            app_id: appId,
            label: d.label,
            description: d.description ?? null,
            widgets: sql`${JSON.stringify(d.widgets)}::jsonb`,
            allowed_roles: sql`${JSON.stringify(d.allowedRoles)}::jsonb`,
            package_managed: markManaged,
            enabled: d.enabled,
            revision: existingDash.revision + 1,
            updated_by: actorId,
            updated_at: new Date(),
          })
          .where("id", "=", existingDash.id)
          .execute();
      } else {
        await trx
          .insertInto("_sys_dashboards")
          .values({
            id: generateId(),
            app_id: appId,
            name: d.name,
            label: d.label,
            description: d.description ?? null,
            widgets: sql`${JSON.stringify(d.widgets)}::jsonb`,
            allowed_roles: sql`${JSON.stringify(d.allowedRoles)}::jsonb`,
            package_managed: markManaged,
            enabled: d.enabled,
            revision: 1,
            created_by: actorId,
            updated_by: actorId,
          })
          .execute();
      }
    }

    // 9a. Restore app main screen dashboard pointer (M53)
    if (pkg.manifest.defaultDashboardName !== undefined) {
      if (pkg.manifest.defaultDashboardName === null) {
        await trx
          .updateTable("_sys_apps")
          .set({ default_dashboard_id: null })
          .where("id", "=", appId)
          .execute();
      } else {
        const homeDash = await trx
          .selectFrom("_sys_dashboards")
          .select("id")
          .where("app_id", "=", appId)
          .where("name", "=", pkg.manifest.defaultDashboardName)
          .executeTakeFirst();
        if (homeDash) {
          await trx
            .updateTable("_sys_apps")
            .set({ default_dashboard_id: homeDash.id })
            .where("id", "=", appId)
            .execute();
        }
      }
    }

    // 9b. App Menus (M21/M30: after dashboards so dashboard menu items resolve real dashboard_id)
    if (pkg.menus && pkg.menus.length > 0) {
      const byKey = new Map<string, SmappMenuNode>();
      for (const mn of pkg.menus) {
        byKey.set(mn.key, mn);
      }
      const orderedMenus: SmappMenuNode[] = [];
      const visitedMenus = new Set<string>();
      const inStackMenus = new Set<string>();
      const visitMenu = (mn: SmappMenuNode): void => {
        if (visitedMenus.has(mn.key)) return;
        if (inStackMenus.has(mn.key)) {
          throw new PackageError(
            "PACKAGE_INVALID",
            `APP_MENU_CYCLE: Circular menu parent reference detected at "${mn.key}"`,
          );
        }
        inStackMenus.add(mn.key);
        if (mn.parentKey) {
          const parent = byKey.get(mn.parentKey);
          if (parent) visitMenu(parent);
        }
        inStackMenus.delete(mn.key);
        visitedMenus.add(mn.key);
        orderedMenus.push(mn);
      };
      for (const mn of pkg.menus) {
        visitMenu(mn);
      }

      // Preserve customer-added (package_managed = false) menus on upgrade.
      // For locked packages, replace package-managed rows cleanly.
      // For unlocked packages, upsert/deduplicate existing rows so upgrades never duplicate menus.
      if (markManaged) {
        await trx
          .deleteFrom("_sys_app_menus")
          .where("app_id", "=", appId)
          .where("package_managed", "=", true)
          .execute();
      }

      const existingMenus = !markManaged
        ? await trx
            .selectFrom("_sys_app_menus")
            .select(["id", "parent_id", "kind", "label", "model_id", "dashboard_id", "target_url"])
            .where("app_id", "=", appId)
            .execute()
        : [];
      const consumedExistingIds = new Set<string>();

      const dashNames = [
        ...new Set(
          orderedMenus
            .map((m) => m.dashboardName)
            .filter((n): n is string => typeof n === "string" && n.length > 0),
        ),
      ];
      const dashNameToId = new Map<string, string>();
      if (dashNames.length > 0) {
        const dashRows = await trx
          .selectFrom("_sys_dashboards")
          .select(["id", "name"])
          .where("app_id", "=", appId)
          .where("name", "in", dashNames)
          .execute();
        for (const d of dashRows) {
          dashNameToId.set(d.name, d.id);
        }
      }

      const keyToDbId = new Map<string, string>();
      for (const mn of orderedMenus) {
        const parentId = mn.parentKey ? (keyToDbId.get(mn.parentKey) ?? null) : null;
        const modelId = mn.modelApiName ? (modelApiToId.get(mn.modelApiName) ?? null) : null;
        const dashboardId = mn.dashboardName ? (dashNameToId.get(mn.dashboardName) ?? null) : null;

        const match = !markManaged
          ? existingMenus.find(
              (em) =>
                !consumedExistingIds.has(em.id) &&
                em.kind === mn.kind &&
                em.parent_id === parentId &&
                ((mn.kind === "model" && em.model_id === modelId) ||
                  (mn.kind === "dashboard" && em.dashboard_id === dashboardId) ||
                  (mn.kind === "link" && em.target_url === (mn.targetUrl ?? null)) ||
                  (mn.kind === "folder" && em.label === mn.label)),
            )
          : undefined;

        if (match) {
          consumedExistingIds.add(match.id);
          keyToDbId.set(mn.key, match.id);
          await trx
            .updateTable("_sys_app_menus")
            .set({
              parent_id: parentId,
              kind: mn.kind,
              label: mn.label,
              label_ar: mn.labelAr ?? null,
              icon: mn.icon ?? null,
              model_id: modelId,
              dashboard_id: dashboardId,
              target_url: mn.targetUrl ?? null,
              sequence: mn.sequence,
            })
            .where("id", "=", match.id)
            .execute();
        } else {
          const dbId = generateId();
          keyToDbId.set(mn.key, dbId);
          await trx
            .insertInto("_sys_app_menus")
            .values({
              id: dbId,
              app_id: appId,
              parent_id: parentId,
              kind: mn.kind,
              label: mn.label,
              label_ar: mn.labelAr ?? null,
              icon: mn.icon ?? null,
              model_id: modelId,
              dashboard_id: dashboardId,
              target_url: mn.targetUrl ?? null,
              sequence: mn.sequence,
              package_managed: markManaged,
            })
            .execute();
        }
      }
    }

    // 10. Schedules
    const now = new Date();
    for (const s of pkg.schedules) {
      const scriptId = scriptNameToId.get(s.scriptName);
      if (!scriptId) continue;
      const nextRunAt = getNextCronRun(s.cronExpr, now);

      const existingSched = await trx
        .selectFrom("_sys_scheduled_jobs")
        .select(["id", "revision"])
        .where("app_id", "=", appId)
        .where("name", "=", s.name)
        .executeTakeFirst();

      if (existingSched) {
        await trx
          .updateTable("_sys_scheduled_jobs")
          .set({
            script_id: scriptId,
            label: s.label,
            cron_expr: s.cronExpr,
            payload: sql`${JSON.stringify(s.payload)}::jsonb`,
            max_attempts: s.maxAttempts,
            package_managed: markManaged,
            enabled: s.enabled,
            next_run_at: nextRunAt,
            revision: existingSched.revision + 1,
            updated_by: actorId,
            updated_at: now,
          })
          .where("id", "=", existingSched.id)
          .execute();
      } else {
        await trx
          .insertInto("_sys_scheduled_jobs")
          .values({
            id: generateId(),
            app_id: appId,
            script_id: scriptId,
            name: s.name,
            label: s.label,
            cron_expr: s.cronExpr,
            company_id: null,
            payload: sql`${JSON.stringify(s.payload)}::jsonb`,
            max_attempts: s.maxAttempts,
            package_managed: markManaged,
            enabled: s.enabled,
            next_run_at: nextRunAt,
            revision: 1,
            created_by: actorId,
            updated_by: actorId,
          })
          .execute();
      }
    }

    // 11. Optional non-destructive role permissions
    if (applyPermissions && pkg.permissions && pkg.permissions.length > 0) {
      for (const perm of pkg.permissions) {
        const modelId = modelApiToId.get(perm.modelApiName);
        if (!modelId) continue;
        await trx
          .insertInto("_sys_permissions")
          .values({
            role: perm.role,
            model_id: modelId,
            can_read: perm.canRead,
            can_create: perm.canCreate,
            can_update: perm.canUpdate,
            can_delete: perm.canDelete,
          })
          .onConflict((oc) => oc.columns(["role", "model_id"]).doNothing())
          .execute();
      }
    }

    // 11b. Packaged shared saved views (M39: idempotent upsert of scope='company'; never touches personal/role views)
    if (pkg.savedViews && pkg.savedViews.length > 0) {
      let ownerUserId = actorId;
      if (!ownerUserId || !validateUuid(ownerUserId).ok) {
        const fallbackUser = await trx
          .selectFrom("_sys_users")
          .select(["id"])
          .orderBy("created_at", "asc")
          .limit(1)
          .executeTakeFirst();
        ownerUserId = fallbackUser?.id ?? null;
      }

      if (ownerUserId) {
        const needsCompanies = pkg.savedViews.some((sv) => {
          const modelId = modelApiToId.get(sv.modelApiName);
          return modelId ? modelIdToScope.get(modelId) === "company" : false;
        });
        const companyIds = needsCompanies
          ? (await trx.selectFrom("_sys_companies").select(["id"]).execute()).map((c) => c.id)
          : [];

        for (const sv of pkg.savedViews) {
          const modelId = modelApiToId.get(sv.modelApiName);
          if (!modelId) continue;
          const scope = modelIdToScope.get(modelId);
          const targetCompanyIds: Array<string | null> = scope === "company" ? companyIds : [null];
          const viewName = sv.label ?? sv.name;
          const isDefault = sv.isDefault ?? false;

          for (const cid of targetCompanyIds) {
            let existingQuery = trx
              .selectFrom("_sys_saved_views")
              .select(["id"])
              .where("model_id", "=", modelId)
              .where("scope", "=", "company")
              .where("name", "=", viewName);
            existingQuery =
              cid === null
                ? existingQuery.where("company_id", "is", null)
                : existingQuery.where("company_id", "=", cid);
            const existingView = await existingQuery.executeTakeFirst();

            if (existingView) {
              await trx
                .updateTable("_sys_saved_views")
                .set({
                  is_default: isDefault,
                  config: sql`${JSON.stringify(sv.config)}::jsonb`,
                  updated_at: now,
                })
                .where("id", "=", existingView.id)
                .execute();
            } else {
              await trx
                .insertInto("_sys_saved_views")
                .values({
                  company_id: cid,
                  model_id: modelId,
                  owner_user_id: ownerUserId,
                  scope: "company",
                  target_role: null,
                  name: viewName,
                  is_default: isDefault,
                  config: sql`${JSON.stringify(sv.config)}::jsonb`,
                })
                .execute();
            }
          }
        }
      }
    }

    // 11c. Packaged custom views (M54: re-compile sourceTs and upsert by (app_id, api_name))
    if (pkg.customViews && pkg.customViews.length > 0) {
      for (const cv of pkg.customViews) {
        const compiledJs = await compileCustomViewTs(cv.sourceTs);
        const existingCv = await trx
          .selectFrom("_sys_custom_views")
          .select(["id", "revision"])
          .where("app_id", "=", appId)
          .where("api_name", "=", cv.apiName)
          .executeTakeFirst();

        if (existingCv) {
          await trx
            .updateTable("_sys_custom_views")
            .set({
              label: cv.label,
              description: cv.description ?? null,
              icon: cv.icon ?? null,
              source_html: cv.sourceHtml,
              source_css: cv.sourceCss,
              source_ts: cv.sourceTs,
              compiled_js: compiledJs,
              allowed_roles: sql`${JSON.stringify(cv.allowedRoles)}::jsonb`,
              full_screen: cv.fullScreen,
              mount_mode: cv.mountMode,
              target_model_api_name: cv.targetModelApiName ?? null,
              target_view_type: cv.targetViewType ?? null,
              enabled: cv.enabled,
              package_managed: markManaged,
              revision: existingCv.revision + 1,
              updated_by: actorId,
              updated_at: now,
            })
            .where("id", "=", existingCv.id)
            .execute();
        } else {
          await trx
            .insertInto("_sys_custom_views")
            .values({
              id: `cv_${generateId()}`,
              app_id: appId,
              api_name: cv.apiName,
              label: cv.label,
              description: cv.description ?? null,
              icon: cv.icon ?? null,
              source_html: cv.sourceHtml,
              source_css: cv.sourceCss,
              source_ts: cv.sourceTs,
              compiled_js: compiledJs,
              allowed_roles: sql`${JSON.stringify(cv.allowedRoles)}::jsonb`,
              full_screen: cv.fullScreen,
              mount_mode: cv.mountMode,
              target_model_api_name: cv.targetModelApiName ?? null,
              target_view_type: cv.targetViewType ?? null,
              enabled: cv.enabled,
              package_managed: markManaged,
              revision: 1,
              created_by: actorId,
              updated_by: actorId,
              created_at: now,
              updated_at: now,
            })
            .execute();
        }
      }
    }

    // 11d. Packaged document conversions (M61: upsert by (source_model_id, name))
    if (pkg.docConversions && pkg.docConversions.length > 0) {
      for (const dc of pkg.docConversions) {
        const sourceModelId = modelApiToId.get(dc.sourceModelApiName);
        const targetModelId = modelApiToId.get(dc.targetModelApiName);
        if (!sourceModelId || !targetModelId) continue;

        const existingDc = await trx
          .selectFrom("_sys_doc_conversions")
          .select(["id", "revision"])
          .where("source_model_id", "=", sourceModelId)
          .where("name", "=", dc.name)
          .executeTakeFirst();

        const lineMappingVal =
          dc.lineMapping !== undefined && dc.lineMapping !== null
            ? (sql`${JSON.stringify(dc.lineMapping)}::jsonb` as unknown as typeof dc.lineMapping)
            : null;

        if (existingDc) {
          await trx
            .updateTable("_sys_doc_conversions")
            .set({
              target_model_id: targetModelId,
              label: dc.label,
              state_field: dc.stateField ?? null,
              allowed_states: sql`${JSON.stringify(dc.allowedStates)}::jsonb`,
              header_mappings: sql`${JSON.stringify(dc.headerMappings)}::jsonb`,
              line_mapping: lineMappingVal,
              allow_partial: dc.allowPartial,
              allow_multiple: dc.allowMultiple,
              package_managed: markManaged,
              enabled: dc.enabled,
              revision: existingDc.revision + 1,
              updated_by: actorId,
              updated_at: now,
            })
            .where("id", "=", existingDc.id)
            .execute();
        } else {
          await trx
            .insertInto("_sys_doc_conversions")
            .values({
              id: `dc_${generateId()}`,
              app_id: appId,
              source_model_id: sourceModelId,
              target_model_id: targetModelId,
              name: dc.name,
              label: dc.label,
              state_field: dc.stateField ?? null,
              allowed_states: sql`${JSON.stringify(dc.allowedStates)}::jsonb`,
              header_mappings: sql`${JSON.stringify(dc.headerMappings)}::jsonb`,
              line_mapping: lineMappingVal,
              allow_partial: dc.allowPartial,
              allow_multiple: dc.allowMultiple,
              package_managed: markManaged,
              enabled: dc.enabled,
              revision: 1,
              created_by: actorId,
              updated_by: actorId,
              created_at: now,
              updated_at: now,
            })
            .execute();
        }
      }
    }

    // 11e. Packaged automations (M63: upsert by (model_id, name))
    if (pkg.automations && pkg.automations.length > 0) {
      for (const auto of pkg.automations) {
        const modelId = modelApiToId.get(auto.modelApiName);
        if (!modelId) continue;

        const existingAuto = await trx
          .selectFrom("_sys_automations")
          .select(["id", "revision"])
          .where("model_id", "=", modelId)
          .where("name", "=", auto.name)
          .executeTakeFirst();

        const conditionFilterVal =
          auto.conditionFilter !== undefined && auto.conditionFilter !== null
            ? (sql`${JSON.stringify(auto.conditionFilter)}::jsonb` as unknown as typeof auto.conditionFilter)
            : null;

        if (existingAuto) {
          await trx
            .updateTable("_sys_automations")
            .set({
              label: auto.label,
              trigger: auto.trigger,
              watch_fields: sql`${JSON.stringify(auto.watchFields)}::jsonb`,
              target_state: auto.targetState ?? null,
              condition_filter: conditionFilterVal,
              actions: sql`${JSON.stringify(auto.actions)}::jsonb`,
              package_managed: markManaged,
              enabled: auto.enabled,
              revision: existingAuto.revision + 1,
              updated_by: actorId,
              updated_at: now,
            })
            .where("id", "=", existingAuto.id)
            .execute();
        } else {
          await trx
            .insertInto("_sys_automations")
            .values({
              id: `auto_${generateId()}`,
              app_id: appId,
              model_id: modelId,
              name: auto.name,
              label: auto.label,
              trigger: auto.trigger,
              watch_fields: sql`${JSON.stringify(auto.watchFields)}::jsonb`,
              target_state: auto.targetState ?? null,
              condition_filter: conditionFilterVal,
              actions: sql`${JSON.stringify(auto.actions)}::jsonb`,
              package_managed: markManaged,
              enabled: auto.enabled,
              revision: 1,
              created_by: actorId,
              updated_by: actorId,
              created_at: now,
              updated_at: now,
            })
            .execute();
        }
      }
    }

    // 11f. Cross-app model extensions (M66: additive fields, scripts/actions, layout/view/statButton patches)
    if (pkg.modelExtensions && pkg.modelExtensions.length > 0) {
      await applyModelExtensionsInTrx(trx, {
        extendingAppApiName: pkg.manifest.apiName,
        extensions: pkg.modelExtensions,
        targetModelLookup,
        localScriptNameToId: scriptNameToId,
        actorId,
        markManaged: Boolean(markManaged),
        confirmWarnings,
      });
    }

    if (options?.onBeforeCommit) {
      await options.onBeforeCommit(trx);
    }

    // 12. Audit row in _sys_package_installs
    const summaryJson: Record<string, unknown> = {
      itemCounts: plan.itemCounts,
      modelPlans: plan.modelPlans.map((mp) => ({
        modelApiName: mp.modelApiName,
        action: mp.action,
        newFieldCount: mp.newFieldCount,
        stepCount: mp.stepCount,
      })),
    };

    const insertedInstall = await trx
      .insertInto("_sys_package_installs")
      .values({
        app_id: appId,
        app_api_name: pkg.manifest.apiName,
        package_version: pkg.manifest.version,
        previous_version: plan.currentVersion,
        mode: plan.mode,
        checksum_sha256: plan.checksumSha256,
        summary_json: sql`${JSON.stringify(summaryJson)}::jsonb`,
        installed_by: actorId,
      })
      .returningAll()
      .executeTakeFirstOrThrow();

    const install: PackageInstallRecord = {
      id: insertedInstall.id,
      appId: insertedInstall.app_id,
      appApiName: insertedInstall.app_api_name,
      packageVersion: insertedInstall.package_version,
      previousVersion: insertedInstall.previous_version,
      mode: insertedInstall.mode,
      checksumSha256: insertedInstall.checksum_sha256,
      summary: insertedInstall.summary_json,
      installedBy: insertedInstall.installed_by,
      installedAt: insertedInstall.installed_at.toISOString(),
    };

    return { install, plan };
  });

  options?.runtimeCache?.clear();
  return result;
}
