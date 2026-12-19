import type {
  AcknowledgeLevel,
  ChangeLogEntryDto,
  DesiredModelSpec,
  ModelWithFieldsDto,
  Plan,
  PlanStep,
} from "@erp/shared";
import { CompiledQuery, sql } from "kysely";
import type { DbClient } from "../../db/client.js";
import { MetadataError } from "../errors.js";
import { verifyFieldSequences } from "../field-types.js";
import { generateId, physicalColumnName, physicalJunctionTableName } from "../ids.js";
import {
  type DbExecutor,
  getModelWithFields,
  insertArchive,
  insertChangeLog,
  insertFields,
  insertRelations,
  summarizeChangeSteps,
} from "../repository.js";
import { computeCleanedSettings } from "../settings.js";
import { verifyModel } from "../verify.js";
import { diffModel } from "./differ.js";
import {
  archiveColumnName,
  archiveTableName,
  planModelChange,
  validateBackfillValue,
} from "./planner.js";
import { validateDesiredModelSpec } from "./spec.js";

const DDL_ADVISORY_LOCK_KEY = 7357001;

export interface ApplyModelChangeOptions {
  lockTimeoutMs?: number;
  statementTimeoutMs?: number;
  appliedBy?: string | null;
  onBeforeStep?: (step: PlanStep, index: number) => Promise<void>;
  onBeforeVerify?: (trx: DbExecutor) => Promise<void>;
  onSqlExecuted?: (sqlText: string) => void;
  allowPackageManaged?: boolean;
}

export interface ApplyModelChangeResult {
  model: ModelWithFieldsDto;
  plan: Plan;
  changeLog: ChangeLogEntryDto | null;
}

function checkAcknowledgement(plan: Plan, acknowledge?: AcknowledgeLevel): void {
  if (plan.highestClass === "needs_confirmation") {
    if (acknowledge !== "needs_confirmation" && acknowledge !== "destructive") {
      throw new MetadataError(
        "ACKNOWLEDGEMENT_REQUIRED",
        `Plan requires acknowledge: "needs_confirmation" (highestClass: ${plan.highestClass})`,
      );
    }
  } else if (plan.highestClass === "destructive") {
    if (acknowledge !== "destructive") {
      throw new MetadataError(
        "ACKNOWLEDGEMENT_REQUIRED",
        `Plan requires acknowledge: "destructive" (highestClass: ${plan.highestClass})`,
      );
    }
  }
}

function mapPgTimeoutError(err: unknown): never {
  if (typeof err === "object" && err !== null && "code" in err) {
    const pgCode = (err as { code?: unknown }).code;
    if (pgCode === "55P03") {
      throw new MetadataError("LOCK_TIMEOUT", "DDL execution timed out waiting for table lock");
    }
    if (pgCode === "57014") {
      throw new MetadataError("STATEMENT_TIMEOUT", "DDL execution exceeded statement timeout");
    }
  }
  throw err;
}

export async function applyModelChangeInTrx(
  trx: DbExecutor,
  modelId: string,
  rawSpec: DesiredModelSpec,
  planHash: string,
  acknowledge?: AcknowledgeLevel,
  options?: ApplyModelChangeOptions,
): Promise<ApplyModelChangeResult> {
  const lockTimeoutMs = options?.lockTimeoutMs ?? 5000;
  const statementTimeoutMs = options?.statementTimeoutMs ?? 120000;
  const appliedBy = options?.appliedBy ?? null;

  await sql`SELECT pg_advisory_xact_lock(${DDL_ADVISORY_LOCK_KEY})`.execute(trx);
  await sql.raw(`SET LOCAL lock_timeout = '${lockTimeoutMs}ms'`).execute(trx);
  await sql.raw(`SET LOCAL statement_timeout = '${statementTimeoutMs}ms'`).execute(trx);

  const plan = await planModelChange(trx, modelId, rawSpec, {
    allowPackageManaged: options?.allowPackageManaged ?? false,
  });

  if (plan.planHash !== planHash) {
    throw new MetadataError(
      "PLAN_STALE",
      `Plan hash mismatch (expected ${plan.planHash}, got ${planHash}); re-plan before applying`,
    );
  }

  if (plan.isNoop) {
    const unchanged = await getModelWithFields(trx, modelId);
    if (!unchanged) {
      throw new MetadataError("MODEL_NOT_FOUND", `Model "${modelId}" not found`);
    }
    return { model: unchanged, plan, changeLog: null };
  }

  if (plan.highestClass === "blocked") {
    const blockedSteps = plan.steps.filter((s) => s.class === "blocked");
    const firstReason = blockedSteps[0]?.blockedReason ?? "Plan is blocked";
    if (firstReason.startsWith("UNSUPPORTED_CONVERSION")) {
      throw new MetadataError("UNSUPPORTED_CONVERSION", firstReason);
    }
    if (firstReason.startsWith("MODEL_REFERENCED")) {
      throw new MetadataError("MODEL_REFERENCED", firstReason);
    }
    if (firstReason.startsWith("SCOPE_IMMUTABLE")) {
      throw new MetadataError("SCOPE_IMMUTABLE", firstReason);
    }
    if (firstReason.startsWith("SHARED_REFERENCES_COMPANY_MODEL")) {
      throw new MetadataError("SHARED_REFERENCES_COMPANY_MODEL", firstReason);
    }
    throw new MetadataError("PLAN_BLOCKED", firstReason);
  }

  checkAcknowledgement(plan, acknowledge);

  const currentModel = await getModelWithFields(trx, modelId);
  if (!currentModel) {
    throw new MetadataError("MODEL_NOT_FOUND", `Model "${modelId}" not found`);
  }

  const validatedSpec = validateDesiredModelSpec(currentModel, rawSpec);
  if (validatedSpec.kind === "update") {
    await verifyFieldSequences(
      trx,
      currentModel.appId,
      validatedSpec.fields.map((f) => ({
        apiName: f.input.apiName,
        config: f.validated.config,
      })),
    );
  }
  const changeSet = diffModel(currentModel, validatedSpec);
  const targetRevision = currentModel.revision + 1;

  const backfillByFieldId = new Map<string, unknown>();
  if (validatedSpec.kind === "update") {
    for (const f of validatedSpec.fields) {
      if (f.input.backfillValue !== undefined) {
        const validatedVal = validateBackfillValue(
          f.validated.type,
          f.validated.config,
          f.input.backfillValue,
          f.input.apiName,
        );
        backfillByFieldId.set(f.id, validatedVal);
      }
    }
  }

  for (let i = 0; i < plan.steps.length; i += 1) {
    const step = plan.steps[i];
    if (!step) {
      continue;
    }
    if (options?.onBeforeStep) {
      await options.onBeforeStep(step, i);
    }
    for (const stmtSql of step.sql) {
      options?.onSqlExecuted?.(stmtSql);
      if (stmtSql.includes("$1")) {
        const param = step.targetFieldId ? backfillByFieldId.get(step.targetFieldId) : undefined;
        await trx.executeQuery(CompiledQuery.raw(stmtSql, [param]));
      } else {
        await trx.executeQuery(CompiledQuery.raw(stmtSql, []));
      }
    }
  }

  // Apply catalog updates matching the changeSet.
  if (validatedSpec.kind === "archive") {
    await trx
      .updateTable("_sys_models")
      .set({ status: "archived", revision: targetRevision })
      .where("id", "=", modelId)
      .execute();

    await insertArchive(trx, {
      id: generateId(),
      kind: "model",
      modelId,
      fieldId: null,
      physicalName: archiveTableName(modelId, targetRevision),
      originalType: currentModel.physicalTable,
      reason: "archive_model",
      revision: targetRevision,
    });
  } else {
    const cleanedSettings = computeCleanedSettings(
      currentModel.settings,
      changeSet.operations,
      new Map(currentModel.fields.map((f) => [f.id, f])),
    );
    await trx
      .updateTable("_sys_models")
      .set({
        api_name: validatedSpec.apiName,
        label: validatedSpec.label,
        revision: targetRevision,
        ...(cleanedSettings.changed ? { settings: cleanedSettings.nextSettings } : {}),
      })
      .where("id", "=", modelId)
      .execute();

    const newFieldsToInsert = validatedSpec.fields.filter((f) => f.isNew);
    await insertFields(
      trx,
      newFieldsToInsert.map((f) => {
        const storedConfig =
          f.validated.relation && f.validated.relation.targetModelId === "self"
            ? { ...f.validated.config, targetModelId: modelId }
            : f.validated.config;
        return {
          id: f.id,
          modelId,
          apiName: f.input.apiName,
          label: f.input.label,
          type: f.input.type,
          required: f.input.required,
          isUnique: f.input.unique,
          config: storedConfig,
          position: f.position,
          readableRoles:
            f.input.readableRoles && f.input.readableRoles.length > 0
              ? f.input.readableRoles
              : null,
          writableRoles:
            f.input.writableRoles && f.input.writableRoles.length > 0
              ? f.input.writableRoles
              : null,
        };
      }),
    );

    await insertRelations(
      trx,
      newFieldsToInsert
        .filter((f) => f.validated.relation !== undefined)
        .map((f) => ({
          fieldId: f.id,
          targetModelId:
            f.validated.relation?.targetModelId === "self"
              ? modelId
              : (f.validated.relation?.targetModelId ?? ""),
          onDelete: f.validated.relation?.onDelete ?? "restrict",
          kind: f.validated.relation?.kind ?? "many_to_one",
          inverseFieldId: f.validated.relation?.inverseFieldId ?? null,
          junctionTable:
            f.validated.relation?.kind === "many_to_many" ? physicalJunctionTableName(f.id) : null,
        })),
    );

    for (const f of validatedSpec.fields) {
      if (f.isNew) {
        continue;
      }
      const storedConfig =
        f.validated.relation && f.validated.relation.targetModelId === "self"
          ? { ...f.validated.config, targetModelId: modelId }
          : f.validated.config;

      await trx
        .updateTable("_sys_fields")
        .set({
          api_name: f.input.apiName,
          label: f.input.label,
          type: f.validated.type,
          required: f.input.required,
          is_unique: f.input.unique,
          config: storedConfig,
          position: f.position,
          ...(f.input.readableRoles !== undefined
            ? {
                readable_roles:
                  f.input.readableRoles && f.input.readableRoles.length > 0
                    ? (JSON.stringify(f.input.readableRoles) as unknown as string[])
                    : null,
              }
            : {}),
          ...(f.input.writableRoles !== undefined
            ? {
                writable_roles:
                  f.input.writableRoles && f.input.writableRoles.length > 0
                    ? (JSON.stringify(f.input.writableRoles) as unknown as string[])
                    : null,
              }
            : {}),
        })
        .where("id", "=", f.id)
        .execute();

      if (f.validated.relation) {
        const resolvedTarget =
          f.validated.relation.targetModelId === "self"
            ? modelId
            : f.validated.relation.targetModelId;
        await trx
          .updateTable("_sys_relations")
          .set({
            target_model_id: resolvedTarget,
            on_delete: f.validated.relation.onDelete,
          })
          .where("field_id", "=", f.id)
          .execute();
      }
    }

    for (const op of changeSet.operations) {
      if (op.kind === "archive_field") {
        await trx
          .updateTable("_sys_fields")
          .set({ status: "archived" })
          .where("id", "=", op.field.id)
          .execute();

        await insertArchive(trx, {
          id: generateId(),
          kind: "field",
          modelId,
          fieldId: op.field.id,
          physicalName:
            op.field.type === "one_to_many"
              ? ""
              : op.field.type === "many_to_many"
                ? `zm_j_${op.field.id}_${targetRevision}`
                : archiveColumnName(op.field.id, targetRevision),
          originalType: op.field.type,
          reason: "drop_field",
          revision: targetRevision,
        });

        // Drop any user-defined index referencing the archived field so verifyModel never drifts
        const modelIndexes = await trx
          .selectFrom("_sys_indexes")
          .select(["id", "physical_name", "field_ids"])
          .where("model_id", "=", modelId)
          .execute();
        for (const idx of modelIndexes) {
          if (idx.field_ids.includes(op.field.id)) {
            await sql`DROP INDEX IF EXISTS ${sql.id(currentModel.physicalSchema, idx.physical_name)}`.execute(
              trx,
            );
            await trx.deleteFrom("_sys_indexes").where("id", "=", idx.id).execute();
          }
        }
      } else if (op.kind === "change_type") {
        await insertArchive(trx, {
          id: generateId(),
          kind: "field",
          modelId,
          fieldId: op.current.id,
          physicalName: archiveColumnName(op.current.id, targetRevision),
          originalType: op.current.type,
          reason: `type_change:${op.current.type}->${op.desired.validated.type}`,
          revision: targetRevision,
        });
      }
    }
  }

  const logId = generateId();
  await insertChangeLog(trx, {
    id: logId,
    appId: currentModel.appId,
    modelId,
    revisionFrom: currentModel.revision,
    revisionTo: targetRevision,
    planHash: plan.planHash,
    highestClass: plan.highestClass,
    steps: plan.steps,
    appliedBy,
  });

  if (options?.onBeforeVerify) {
    await options.onBeforeVerify(trx);
  }

  const driftReport = await verifyModel(trx, modelId);
  if (!driftReport.clean) {
    throw new MetadataError(
      "POST_APPLY_DRIFT",
      `Post-apply drift detected on "${currentModel.apiName}": ${driftReport.discrepancies
        .map((d) => `${d.kind}:${d.target}`)
        .join(", ")}`,
    );
  }

  const updatedModel = await getModelWithFields(trx, modelId);
  if (!updatedModel) {
    throw new MetadataError("MODEL_NOT_FOUND", `Model "${modelId}" not found after apply`);
  }

  const changeLog: ChangeLogEntryDto = {
    id: logId,
    appId: currentModel.appId,
    modelId,
    revisionFrom: currentModel.revision,
    revisionTo: targetRevision,
    planHash: plan.planHash,
    highestClass: plan.highestClass,
    steps: plan.steps,
    summary: summarizeChangeSteps(plan.steps, plan.planHash),
    appliedBy,
    appliedAt: new Date().toISOString(),
  };

  void physicalColumnName;

  return { model: updatedModel, plan, changeLog };
}

export async function applyModelChange(
  db: DbClient,
  modelId: string,
  rawSpec: DesiredModelSpec,
  planHash: string,
  acknowledge?: AcknowledgeLevel,
  options?: ApplyModelChangeOptions,
): Promise<ApplyModelChangeResult> {
  try {
    return await db
      .transaction()
      .execute(async (trx) =>
        applyModelChangeInTrx(trx, modelId, rawSpec, planHash, acknowledge, options),
      );
  } catch (err: unknown) {
    mapPgTimeoutError(err);
  }
}
