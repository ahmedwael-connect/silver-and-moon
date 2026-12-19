import type {
  DesiredModelSpec,
  FieldType,
  ModelScope,
  ModelWithFieldsDto,
  OnDeleteAction,
  Plan,
  PlanBlockedCode,
  PlanStep,
  PreflightResult,
  SelectOption,
  StepClass,
} from "@erp/shared";
import { createHash } from "node:crypto";
import {
  DummyDriver,
  Kysely,
  PostgresAdapter,
  PostgresIntrospector,
  PostgresQueryCompiler,
  sql,
} from "kysely";
import { assertModelChangeAllowed, assertPackageItemUnlocked } from "../../packages/locks.js";
import { planCreateJunctionTable } from "../ddl.js";
import { MetadataError } from "../errors.js";
import {
  fkConstraintName,
  ixIndexName,
  physicalColumnName,
  physicalJunctionTableName,
  physicalSchemaName,
  physicalTableName,
  uqConstraintName,
} from "../ids.js";
import { type DbExecutor, findModelById, getModelWithFields } from "../repository.js";
import { computeCleanedSettings } from "../settings.js";
import { findConversion } from "./conversions.js";
import { type ChangeOp, diffModel } from "./differ.js";
import {
  checkDuplicateCastValues,
  checkDuplicateValues,
  checkNonNullRows,
  checkNullRows,
  checkRemovedSelectOptionsInUse,
  checkTableNonEmpty,
  estimateTableRows,
  findReferencingFields,
  type TableRef,
} from "./preflight.js";
import { validateDesiredModelSpec } from "./spec.js";

const ddlCompilerDb = new Kysely<Record<string, never>>({
  dialect: {
    createAdapter: () => new PostgresAdapter(),
    createDriver: () => new DummyDriver(),
    createIntrospector: (db) => new PostgresIntrospector(db),
    createQueryCompiler: () => new PostgresQueryCompiler(),
  },
});

const CLASS_RANK: Record<StepClass, number> = {
  metadata_only: 0,
  safe: 1,
  needs_confirmation: 2,
  destructive: 3,
  blocked: 4,
};

function worstClass(classes: StepClass[]): StepClass {
  let highest: StepClass = "metadata_only";
  for (const c of classes) {
    if (CLASS_RANK[c] > CLASS_RANK[highest]) {
      highest = c;
    }
  }
  return highest;
}

export function archiveColumnName(fieldId: string, targetRevision: number): string {
  return `z_${fieldId}_${targetRevision}`;
}

export function archiveTableName(modelId: string, targetRevision: number): string {
  return `zm_${modelId}_${targetRevision}`;
}

export function validateBackfillValue(
  fieldType: FieldType,
  config: Record<string, unknown>,
  value: unknown,
  fieldApiName: string,
): unknown {
  if (value === null || value === undefined) {
    throw new MetadataError(
      "INVALID_FIELD_CONFIG",
      `backfillValue for "${fieldApiName}" cannot be null or undefined`,
    );
  }

  switch (fieldType) {
    case "text":
      if (typeof value !== "string") {
        throw new MetadataError(
          "INVALID_FIELD_CONFIG",
          `backfillValue for "${fieldApiName}" must be a string`,
        );
      }
      return value;
    case "number":
      if (typeof value !== "number" || !Number.isInteger(value) || !Number.isSafeInteger(value)) {
        throw new MetadataError(
          "INVALID_FIELD_CONFIG",
          `backfillValue for "${fieldApiName}" must be a safe integer`,
        );
      }
      return value;
    case "decimal":
      if (typeof value === "number" && Number.isFinite(value)) {
        return String(value);
      }
      if (typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value.trim())) {
        return value.trim();
      }
      throw new MetadataError(
        "INVALID_FIELD_CONFIG",
        `backfillValue for "${fieldApiName}" must be numeric`,
      );
    case "boolean":
      if (typeof value !== "boolean") {
        throw new MetadataError(
          "INVALID_FIELD_CONFIG",
          `backfillValue for "${fieldApiName}" must be a boolean`,
        );
      }
      return value;
    case "date":
      if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        throw new MetadataError(
          "INVALID_FIELD_CONFIG",
          `backfillValue for "${fieldApiName}" must be YYYY-MM-DD`,
        );
      }
      return value;
    case "datetime":
      if (typeof value !== "string" || Number.isNaN(Date.parse(value))) {
        throw new MetadataError(
          "INVALID_FIELD_CONFIG",
          `backfillValue for "${fieldApiName}" must be an ISO datetime`,
        );
      }
      return value;
    case "select": {
      const opts = Array.isArray(config.options) ? (config.options as SelectOption[]) : [];
      if (typeof value !== "string" || !opts.some((o) => o.value === value)) {
        throw new MetadataError(
          "INVALID_FIELD_CONFIG",
          `backfillValue for "${fieldApiName}" must match a select option`,
        );
      }
      return value;
    }
    case "many_to_one":
      if (
        typeof value !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
      ) {
        throw new MetadataError(
          "INVALID_FIELD_CONFIG",
          `backfillValue for "${fieldApiName}" must be a UUID`,
        );
      }
      return value;
  }
}

interface InternalStep {
  phase: 1 | 2 | 3 | 4 | 5 | 6;
  op: string;
  targetFieldId?: string;
  class: StepClass;
  description: string;
  sql: string[];
  preflight?: PreflightResult;
  blockedReason?: string;
  blockedCode?: PlanBlockedCode;
}

function compileSql(builder: ReturnType<typeof sql>): string {
  return builder.compile(ddlCompilerDb).sql;
}

function qualTable(ref: TableRef): ReturnType<typeof sql> {
  return sql`${sql.id(ref.schema)}.${sql.id(ref.table)}`;
}

function computePlanHash(modelId: string, baseRevision: number, steps: PlanStep[]): string {
  const payload = {
    modelId,
    baseRevision,
    steps: steps.map((s) => ({
      op: s.op,
      targetFieldId: s.targetFieldId ?? null,
      sql: s.sql,
    })),
  };
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

async function resolveRelationTarget(
  db: DbExecutor,
  currentModel: ModelWithFieldsDto,
  targetModelId: string,
): Promise<{ targetAppId: string; targetModelId: string; targetScope: ModelScope }> {
  if (targetModelId === "self") {
    return {
      targetAppId: currentModel.appId,
      targetModelId: currentModel.id,
      targetScope: currentModel.scope,
    };
  }
  const target = await findModelById(db, targetModelId);
  if (!target || target.status !== "active") {
    throw new MetadataError(
      "RELATION_TARGET_NOT_FOUND",
      `Relation target model "${targetModelId}" not found`,
    );
  }
  return { targetAppId: target.appId, targetModelId: target.id, targetScope: target.scope };
}

function buildAddUniqueSql(
  tbl: ReturnType<typeof sql>,
  fieldId: string,
  col: ReturnType<typeof sql.id>,
  scope: ModelScope,
): string {
  const uq = sql.id(uqConstraintName(fieldId));
  if (scope === "company") {
    return compileSql(
      sql`ALTER TABLE ${tbl} ADD CONSTRAINT ${uq} UNIQUE (${sql.id("company_id")}, ${col})`,
    );
  }
  return compileSql(sql`ALTER TABLE ${tbl} ADD CONSTRAINT ${uq} UNIQUE (${col})`);
}

function buildFkAddSql(
  ref: TableRef,
  fieldId: string,
  targetAppId: string,
  targetModelId: string,
  onDelete: OnDeleteAction,
  sourceScope: ModelScope,
  targetScope: ModelScope,
): string[] {
  const tbl = qualTable(ref);
  const col = sql.id(physicalColumnName(fieldId));
  const fk = sql.id(fkConstraintName(fieldId));
  const ix = sql.id(ixIndexName(fieldId));
  const targetTbl = sql`${sql.id(physicalSchemaName(targetAppId))}.${sql.id(physicalTableName(targetModelId))}`;

  const fkSql =
    sourceScope === "company" && targetScope === "company"
      ? compileSql(
          sql`ALTER TABLE ${tbl} ADD CONSTRAINT ${fk} FOREIGN KEY (${sql.id("company_id")}, ${col}) REFERENCES ${targetTbl} (${sql.id("company_id")}, ${sql.id("id")}) ON DELETE ${onDelete === "set_null" ? sql`SET NULL (${col})` : onDelete === "cascade" ? sql`CASCADE` : sql`RESTRICT`}`,
        )
      : compileSql(
          sql`ALTER TABLE ${tbl} ADD CONSTRAINT ${fk} FOREIGN KEY (${col}) REFERENCES ${targetTbl} (${sql.id("id")}) ON DELETE ${sql.raw(onDelete === "set_null" ? "SET NULL" : onDelete === "cascade" ? "CASCADE" : "RESTRICT")}`,
        );

  return [fkSql, compileSql(sql`CREATE INDEX ${ix} ON ${tbl} (${col})`)];
}

export async function planModelChange(
  db: DbExecutor,
  modelId: string,
  rawSpec: DesiredModelSpec,
  options?: { allowPackageManaged?: boolean },
): Promise<Plan> {
  const currentModel = await getModelWithFields(db, modelId);
  if (!currentModel) {
    throw new MetadataError("MODEL_NOT_FOUND", `Model "${modelId}" not found`);
  }
  if (currentModel.status === "archived") {
    throw new MetadataError(
      "MODEL_ARCHIVED",
      `Model "${currentModel.apiName}" is already archived`,
    );
  }

  if (!options?.allowPackageManaged) {
    if ("archive" in rawSpec && rawSpec.archive) {
      assertPackageItemUnlocked(currentModel.packageManaged ?? false, "model");
    } else {
      assertModelChangeAllowed(
        {
          apiName: currentModel.apiName,
          label: currentModel.label,
          packageManaged: currentModel.packageManaged ?? false,
        },
        currentModel.fields.map((f) => ({
          id: f.id,
          apiName: f.apiName,
          label: f.label,
          type: f.type,
          required: f.required,
          unique: f.unique,
          config: f.config,
          packageManaged: f.packageManaged ?? false,
        })),
        rawSpec,
      );
    }
  }

  const validatedSpec = validateDesiredModelSpec(currentModel, rawSpec);
  const changeSet = diffModel(currentModel, validatedSpec);
  const targetRevision = currentModel.revision + 1;
  const ref: TableRef = {
    schema: currentModel.physicalSchema,
    table: currentModel.physicalTable,
  };
  const tbl = qualTable(ref);

  if (changeSet.isNoop) {
    const planHash = computePlanHash(currentModel.id, currentModel.revision, []);
    return {
      modelId: currentModel.id,
      baseRevision: currentModel.revision,
      planHash,
      highestClass: "metadata_only",
      steps: [],
      warnings: [],
      isNoop: true,
    };
  }

  const internalSteps: InternalStep[] = [];
  const rebuiltIndexIds = new Set<string>();

  for (const op of changeSet.operations) {
    await planOperation(
      db,
      currentModel,
      ref,
      tbl,
      targetRevision,
      op,
      internalSteps,
      rebuiltIndexIds,
    );
  }

  if (validatedSpec.kind === "update") {
    const cleaned = computeCleanedSettings(
      currentModel.settings,
      changeSet.operations,
      new Map(currentModel.fields.map((f) => [f.id, f])),
    );
    for (const clearStep of cleaned.clearSteps) {
      internalSteps.push({
        phase: 6,
        op: "clear_setting",
        targetFieldId: clearStep.targetFieldId,
        class: "metadata_only",
        description: clearStep.description,
        sql: [],
      });
    }
  }

  const ordered = internalSteps
    .map((step, index) => ({ step, index }))
    .sort((a, b) => a.step.phase - b.step.phase || a.index - b.index)
    .map(({ step }, idx): PlanStep => ({
      id: `s${idx + 1}`,
      op: step.op,
      ...(step.targetFieldId !== undefined ? { targetFieldId: step.targetFieldId } : {}),
      class: step.class,
      description: step.description,
      sql: step.sql,
      ...(step.preflight !== undefined ? { preflight: step.preflight } : {}),
      ...(step.blockedReason !== undefined ? { blockedReason: step.blockedReason } : {}),
      ...(step.blockedCode !== undefined ? { blockedCode: step.blockedCode } : {}),
    }));

  const warnings: string[] = [];
  const estRows = await estimateTableRows(db, ref);
  if (estRows > 1_000_000) {
    warnings.push(
      `Large table warning: "${currentModel.apiName}" has ~${estRows.toLocaleString()} estimated rows; DDL may rewrite and lock the table.`,
    );
  }

  const highestClass = worstClass(ordered.map((s) => s.class));
  const planHash = computePlanHash(currentModel.id, currentModel.revision, ordered);

  return {
    modelId: currentModel.id,
    baseRevision: currentModel.revision,
    planHash,
    highestClass,
    steps: ordered,
    warnings,
    isNoop: false,
  };
}

async function planOperation(
  db: DbExecutor,
  currentModel: ModelWithFieldsDto,
  ref: TableRef,
  tbl: ReturnType<typeof sql>,
  targetRevision: number,
  op: ChangeOp,
  out: InternalStep[],
  rebuiltIndexIds: Set<string>,
): Promise<void> {
  switch (op.kind) {
    case "change_scope": {
      out.push({
        phase: 1,
        op: "change_scope",
        class: "blocked",
        description: `Change model scope from "${op.from}" to "${op.to}"`,
        sql: [],
        blockedReason: `SCOPE_IMMUTABLE: Model scope cannot be changed from "${op.from}" to "${op.to}"`,
        blockedCode: "SCOPE_IMMUTABLE",
      });
      return;
    }

    case "archive_model": {
      const refs = await findReferencingFields(db, currentModel.id);
      if (refs.length > 0) {
        const refNames = refs.map((r) => `${r.modelApiName}.${r.fieldApiName}`).join(", ");
        out.push({
          phase: 1,
          op: "archive_model",
          class: "blocked",
          description: `Archive model "${currentModel.apiName}"`,
          sql: [],
          blockedReason: `MODEL_REFERENCED: referenced by ${refNames}`,
          blockedCode: "MODEL_REFERENCED",
        });
        return;
      }
      const newTable = archiveTableName(currentModel.id, targetRevision);
      out.push({
        phase: 1,
        op: "archive_model",
        class: "destructive",
        description: `Archive model "${currentModel.apiName}" to ${newTable}`,
        sql: [compileSql(sql`ALTER TABLE ${tbl} RENAME TO ${sql.id(newTable)}`)],
      });
      return;
    }

    case "rename_model_api_name": {
      const collision = await db
        .selectFrom("_sys_models")
        .select("id")
        .where("app_id", "=", currentModel.appId)
        .where("api_name", "=", op.to)
        .where("status", "=", "active")
        .where("id", "!=", currentModel.id)
        .executeTakeFirst();
      if (collision) {
        throw new MetadataError(
          "MODEL_NAME_TAKEN",
          `Model api_name "${op.to}" is already taken in this app`,
        );
      }
      out.push({
        phase: 6,
        op: "rename_model_api_name",
        class: "metadata_only",
        description: `Rename model api_name from "${op.from}" to "${op.to}"`,
        sql: [],
      });
      return;
    }

    case "rename_model_label":
      out.push({
        phase: 6,
        op: "rename_model_label",
        class: "metadata_only",
        description: `Rename model label from "${op.from}" to "${op.to}"`,
        sql: [],
      });
      return;

    case "archive_field": {
      const f = op.field;
      if (f.type === "select") {
        const wfRef = await db
          .selectFrom("_sys_workflows")
          .select(["id"])
          .where("model_id", "=", currentModel.id)
          .where("field_id", "=", f.id)
          .where("enabled", "=", true)
          .executeTakeFirst();
        if (wfRef) {
          out.push({
            phase: 1,
            op: "archive_field",
            targetFieldId: f.id,
            class: "blocked",
            description: `Archive select field "${f.apiName}"`,
            sql: [],
            blockedReason: `FIELD_REFERENCED_BY_WORKFLOW: Field "${f.apiName}" is used by an active workflow`,
            blockedCode: "OTHER",
          });
          return;
        }
      }
      if (f.type === "many_to_one") {
        const o2mRef = await db
          .selectFrom("_sys_relations as r")
          .innerJoin("_sys_fields as sf", "sf.id", "r.field_id")
          .innerJoin("_sys_models as sm", "sm.id", "sf.model_id")
          .select(["sm.api_name as model_api_name", "sf.api_name as field_api_name"])
          .where("r.inverse_field_id", "=", f.id)
          .where("r.kind", "=", "one_to_many")
          .where("sf.status", "=", "active")
          .where("sm.status", "=", "active")
          .executeTakeFirst();
        if (o2mRef) {
          out.push({
            phase: 1,
            op: "archive_field",
            targetFieldId: f.id,
            class: "blocked",
            description: `Archive many_to_one field "${f.apiName}"`,
            sql: [],
            blockedReason: `FIELD_REFERENCED_BY_O2M: Field "${f.apiName}" is the inverse field of ${o2mRef.model_api_name}.${o2mRef.field_api_name}`,
            blockedCode: "OTHER",
          });
          return;
        }
      }
      if (f.type === "one_to_many") {
        out.push({
          phase: 1,
          op: "archive_field",
          targetFieldId: f.id,
          class: "metadata_only",
          description: `Archive virtual one_to_many field "${f.apiName}"`,
          sql: [],
        });
        return;
      }
      if (f.type === "many_to_many") {
        const junctionName = physicalJunctionTableName(f.id);
        const archiveJunctionName = `zm_j_${f.id}_${targetRevision}`;
        out.push({
          phase: 1,
          op: "archive_field",
          targetFieldId: f.id,
          class: "destructive",
          description: `Archive many_to_many junction table "${junctionName}" to "${archiveJunctionName}"`,
          sql: [
            compileSql(
              sql`ALTER TABLE ${sql.id(ref.schema)}.${sql.id(junctionName)} RENAME TO ${sql.id(archiveJunctionName)}`,
            ),
          ],
        });
        return;
      }
      const col = sql.id(f.physicalColumn);
      const archiveCol = sql.id(archiveColumnName(f.id, targetRevision));
      const stmts: string[] = [];

      if (f.relation) {
        stmts.push(
          compileSql(
            sql`ALTER TABLE ${tbl} DROP CONSTRAINT IF EXISTS ${sql.id(fkConstraintName(f.id))}`,
          ),
        );
        stmts.push(
          compileSql(sql`DROP INDEX IF EXISTS ${sql.id(ref.schema)}.${sql.id(ixIndexName(f.id))}`),
        );
      }
      if (f.unique) {
        stmts.push(
          compileSql(
            sql`ALTER TABLE ${tbl} DROP CONSTRAINT IF EXISTS ${sql.id(uqConstraintName(f.id))}`,
          ),
        );
      }
      if (f.required) {
        stmts.push(compileSql(sql`ALTER TABLE ${tbl} ALTER COLUMN ${col} DROP NOT NULL`));
      }
      stmts.push(compileSql(sql`ALTER TABLE ${tbl} RENAME COLUMN ${col} TO ${archiveCol}`));

      out.push({
        phase: 1,
        op: "archive_field",
        targetFieldId: f.id,
        class: "destructive",
        description: `Archive field "${f.apiName}" to ${archiveColumnName(f.id, targetRevision)}`,
        sql: stmts,
      });
      return;
    }

    case "rename_field_api_name":
      out.push({
        phase: 6,
        op: "rename_field_api_name",
        targetFieldId: op.fieldId,
        class: "metadata_only",
        description: `Rename field api_name from "${op.from}" to "${op.to}"`,
        sql: [],
      });
      return;

    case "rename_field_label":
      out.push({
        phase: 6,
        op: "rename_field_label",
        targetFieldId: op.fieldId,
        class: "metadata_only",
        description: `Rename field "${op.apiName}" label from "${op.from}" to "${op.to}"`,
        sql: [],
      });
      return;

    case "reorder_field":
      out.push({
        phase: 6,
        op: "reorder_field",
        targetFieldId: op.fieldId,
        class: "metadata_only",
        description: `Reorder field "${op.apiName}" from position ${op.from} to ${op.to}`,
        sql: [],
      });
      return;

    case "change_field_acl":
      out.push({
        phase: 6,
        op: "change_field_acl",
        targetFieldId: op.fieldId,
        class: "metadata_only",
        description: `Update role permissions for field "${op.apiName}"`,
        sql: [],
      });
      return;

    case "change_field_defaults":
      out.push({
        phase: 6,
        op: "change_field_defaults",
        targetFieldId: op.fieldId,
        class: "metadata_only",
        description: `Update default/sequence settings for "${op.apiName}"`,
        sql: [],
      });
      return;

    case "add_field": {
      const f = op.field;
      const colName = physicalColumnName(f.id);
      const col = sql.id(colName);
      let relationTarget:
        { targetAppId: string; targetModelId: string; targetScope: ModelScope } | undefined;

      if (f.validated.relation) {
        relationTarget = await resolveRelationTarget(
          db,
          currentModel,
          f.validated.relation.targetModelId,
        );
        if (currentModel.scope === "shared" && relationTarget.targetScope === "company") {
          out.push({
            phase: 4,
            op: "add_field",
            targetFieldId: f.id,
            class: "blocked",
            description: `Add relation field "${f.input.apiName}" targeting company-scoped model`,
            sql: [],
            blockedReason: `SHARED_REFERENCES_COMPANY_MODEL: Shared model "${currentModel.apiName}" cannot reference a company-scoped model`,
            blockedCode: "SHARED_REFERENCES_COMPANY_MODEL",
          });
          return;
        }
      }

      if (f.validated.type === "one_to_many") {
        const inverseFieldId = f.validated.relation?.inverseFieldId;
        if (!inverseFieldId || !relationTarget) {
          throw new MetadataError(
            "INVALID_FIELD_CONFIG",
            `one_to_many field "${f.input.apiName}" requires inverseFieldId`,
          );
        }
        const invField = await db
          .selectFrom("_sys_fields as f")
          .innerJoin("_sys_relations as r", "r.field_id", "f.id")
          .select(["f.id", "f.type", "r.target_model_id"])
          .where("f.id", "=", inverseFieldId)
          .where("f.model_id", "=", relationTarget.targetModelId)
          .where("f.status", "=", "active")
          .executeTakeFirst();
        if (
          !invField ||
          invField.type !== "many_to_one" ||
          invField.target_model_id !== currentModel.id
        ) {
          throw new MetadataError(
            "INVALID_FIELD_CONFIG",
            `inverseFieldId "${inverseFieldId}" must be an active many_to_one field on target model targeting this model`,
          );
        }
        out.push({
          phase: 4,
          op: "add_field",
          targetFieldId: f.id,
          class: "safe",
          description: `Add virtual one_to_many field "${f.input.apiName}"`,
          sql: [],
        });
        return;
      }

      if (f.validated.type === "many_to_many") {
        if (!relationTarget) {
          throw new MetadataError(
            "INVALID_FIELD_CONFIG",
            `many_to_many field "${f.input.apiName}" requires targetModelId`,
          );
        }
        const stmts = planCreateJunctionTable({
          appId: currentModel.appId,
          modelId: currentModel.id,
          fieldId: f.id,
          sourceScope: currentModel.scope,
          targetAppId: relationTarget.targetAppId,
          targetModelId: relationTarget.targetModelId,
          targetScope: relationTarget.targetScope,
        });
        out.push({
          phase: 5,
          op: "add_field",
          targetFieldId: f.id,
          class: "safe",
          description: `Add many_to_many field "${f.input.apiName}" with junction table ${physicalJunctionTableName(f.id)}`,
          sql: stmts.map((s) => s.sql),
        });
        return;
      }

      if (!f.input.required) {
        out.push({
          phase: 4,
          op: "add_field",
          targetFieldId: f.id,
          class: "safe",
          description: `Add nullable field "${f.input.apiName}" (${f.validated.sqlType})`,
          sql: [
            compileSql(sql`ALTER TABLE ${tbl} ADD COLUMN ${col} ${sql.raw(f.validated.sqlType)}`),
          ],
        });
      } else if (f.input.backfillValue !== undefined) {
        validateBackfillValue(
          f.validated.type,
          f.validated.config,
          f.input.backfillValue,
          f.input.apiName,
        );
        out.push({
          phase: 4,
          op: "add_field",
          targetFieldId: f.id,
          class: "safe",
          description: `Add required field "${f.input.apiName}" (${f.validated.sqlType}) with backfill`,
          sql: [
            compileSql(sql`ALTER TABLE ${tbl} ADD COLUMN ${col} ${sql.raw(f.validated.sqlType)}`),
            compileSql(sql`UPDATE ${tbl} SET ${col} = $1 WHERE ${col} IS NULL`),
            compileSql(sql`ALTER TABLE ${tbl} ALTER COLUMN ${col} SET NOT NULL`),
          ],
        });
      } else {
        const preflight = await checkTableNonEmpty(db, ref);
        if (!preflight.passed) {
          out.push({
            phase: 4,
            op: "add_field",
            targetFieldId: f.id,
            class: "blocked",
            description: `Add required field "${f.input.apiName}" (${f.validated.sqlType})`,
            sql: [],
            preflight,
            blockedReason: `Table has ${preflight.affectedRows} existing row(s) and no backfillValue was provided`,
            blockedCode: "REQUIRED_NEEDS_BACKFILL",
          });
          return;
        }
        out.push({
          phase: 4,
          op: "add_field",
          targetFieldId: f.id,
          class: "safe",
          description: `Add required field "${f.input.apiName}" (${f.validated.sqlType}) on empty table`,
          sql: [
            compileSql(
              sql`ALTER TABLE ${tbl} ADD COLUMN ${col} ${sql.raw(f.validated.sqlType)} NOT NULL`,
            ),
          ],
          preflight,
        });
      }

      if (f.input.unique) {
        out.push({
          phase: 5,
          op: "add_unique_constraint",
          targetFieldId: f.id,
          class: "safe",
          description: `Add unique constraint on "${f.input.apiName}"`,
          sql: [buildAddUniqueSql(tbl, f.id, col, currentModel.scope)],
        });
      }

      if (f.validated.relation && relationTarget) {
        out.push({
          phase: 5,
          op: "add_fk_constraint",
          targetFieldId: f.id,
          class: "safe",
          description: `Add foreign key and index for "${f.input.apiName}"`,
          sql: buildFkAddSql(
            ref,
            f.id,
            relationTarget.targetAppId,
            relationTarget.targetModelId,
            f.validated.relation.onDelete,
            currentModel.scope,
            relationTarget.targetScope,
          ),
        });
      }
      return;
    }

    case "change_type": {
      const { current, desired } = op;
      const conversion = findConversion(current.type, desired.validated.type);
      if (!conversion) {
        out.push({
          phase: 2,
          op: "change_type",
          targetFieldId: current.id,
          class: "blocked",
          description: `Convert "${desired.input.apiName}" from ${current.type} to ${desired.validated.type}`,
          sql: [],
          blockedReason: `UNSUPPORTED_CONVERSION: ${current.type} to ${desired.validated.type}; drop and re-add instead`,
          blockedCode: "UNSUPPORTED_CONVERSION",
        });
        return;
      }

      const ctx = { fromConfig: current.config, toConfig: desired.validated.config };
      const preflight = conversion.runPreflight
        ? await conversion.runPreflight(db, ref, current.physicalColumn, ctx)
        : undefined;

      if (preflight && !preflight.passed) {
        out.push({
          phase: 2,
          op: "change_type",
          targetFieldId: current.id,
          class: "blocked",
          description: `Convert "${desired.input.apiName}" from ${current.type} to ${desired.validated.type}`,
          sql: [],
          preflight,
          blockedReason: `Preflight "${preflight.check}" failed for ${preflight.affectedRows} row(s)`,
          blockedCode:
            current.type === "decimal" || current.type === "number" ? "OVERFLOW" : "INVALID_VALUES",
        });
        return;
      }

      if (
        desired.input.required &&
        !current.required &&
        desired.input.backfillValue === undefined
      ) {
        const nullCheck = await checkNullRows(db, ref, current.physicalColumn);
        if (!nullCheck.passed) {
          out.push({
            phase: 2,
            op: "change_type",
            targetFieldId: current.id,
            class: "blocked",
            description: `Convert "${desired.input.apiName}" from ${current.type} to ${desired.validated.type} with NOT NULL`,
            sql: [],
            preflight: nullCheck,
            blockedReason: `Column has ${nullCheck.affectedRows} NULL row(s) and no backfillValue`,
            blockedCode: "NULLS_EXIST",
          });
          return;
        }
      }

      if (desired.input.unique) {
        const castExpr = conversion.castExpression(sql.id(current.physicalColumn), ctx);
        const dupCheck = await checkDuplicateCastValues(
          db,
          ref,
          current.physicalColumn,
          castExpr,
          currentModel.scope === "company",
        );
        if (!dupCheck.passed) {
          out.push({
            phase: 5,
            op: "change_unique",
            targetFieldId: current.id,
            class: "blocked",
            description: `Add unique constraint on "${desired.input.apiName}"`,
            sql: [],
            preflight: dupCheck,
            blockedReason: `Duplicate values found after converting "${desired.input.apiName}" (${dupCheck.affectedRows} row(s))`,
            blockedCode: "DUPLICATES_EXIST",
          });
          return;
        }
      }

      const modelIndexes = await db
        .selectFrom("_sys_indexes")
        .select(["id", "name", "physical_name", "field_ids", "is_unique"])
        .where("model_id", "=", currentModel.id)
        .execute();
      const affectedIndexes = modelIndexes.filter(
        (idx) => idx.field_ids.includes(current.id) && !rebuiltIndexIds.has(idx.id),
      );
      for (const idx of affectedIndexes) {
        rebuiltIndexIds.add(idx.id);
      }

      const col = sql.id(current.physicalColumn);
      const archColName = archiveColumnName(current.id, targetRevision);
      const archCol = sql.id(archColName);
      const phase2Stmts: string[] = [];

      for (const idx of affectedIndexes) {
        phase2Stmts.push(
          compileSql(sql`DROP INDEX IF EXISTS ${sql.id(ref.schema)}.${sql.id(idx.physical_name)}`),
        );
      }
      if (current.unique) {
        phase2Stmts.push(
          compileSql(
            sql`ALTER TABLE ${tbl} DROP CONSTRAINT IF EXISTS ${sql.id(uqConstraintName(current.id))}`,
          ),
        );
      }
      if (current.required) {
        phase2Stmts.push(compileSql(sql`ALTER TABLE ${tbl} ALTER COLUMN ${col} DROP NOT NULL`));
      }
      phase2Stmts.push(compileSql(sql`ALTER TABLE ${tbl} RENAME COLUMN ${col} TO ${archCol}`));
      phase2Stmts.push(
        compileSql(sql`ALTER TABLE ${tbl} ADD COLUMN ${col} ${sql.raw(desired.validated.sqlType)}`),
      );
      phase2Stmts.push(
        compileSql(
          sql`UPDATE ${tbl} SET ${col} = ${conversion.castExpression(archCol, ctx)} WHERE ${archCol} IS NOT NULL`,
        ),
      );

      out.push({
        phase: 2,
        op: "change_type",
        targetFieldId: current.id,
        class: conversion.classify(ctx),
        description: `Convert "${desired.input.apiName}" from ${current.type} to ${desired.validated.type}`,
        sql: phase2Stmts,
        ...(preflight ? { preflight } : {}),
      });

      if (desired.input.required) {
        if (!current.required && desired.input.backfillValue !== undefined) {
          validateBackfillValue(
            desired.validated.type,
            desired.validated.config,
            desired.input.backfillValue,
            desired.input.apiName,
          );
          out.push({
            phase: 5,
            op: "change_required",
            targetFieldId: current.id,
            class: "safe",
            description: `Backfill NULLs and set NOT NULL on "${desired.input.apiName}"`,
            sql: [
              compileSql(sql`UPDATE ${tbl} SET ${col} = $1 WHERE ${col} IS NULL`),
              compileSql(sql`ALTER TABLE ${tbl} ALTER COLUMN ${col} SET NOT NULL`),
            ],
          });
        } else {
          out.push({
            phase: 5,
            op: "change_required",
            targetFieldId: current.id,
            class: "safe",
            description: `Set NOT NULL on "${desired.input.apiName}"`,
            sql: [compileSql(sql`ALTER TABLE ${tbl} ALTER COLUMN ${col} SET NOT NULL`)],
          });
        }
      }

      if (desired.input.unique) {
        out.push({
          phase: 5,
          op: "change_unique",
          targetFieldId: current.id,
          class: "safe",
          description: `Add unique constraint on "${desired.input.apiName}"`,
          sql: [buildAddUniqueSql(tbl, current.id, col, currentModel.scope)],
        });
      }

      for (const idx of affectedIndexes) {
        const indexCols: ReturnType<typeof sql.id>[] = [];
        if (currentModel.scope === "company") {
          indexCols.push(sql.id("company_id"));
        }
        for (const fid of idx.field_ids) {
          indexCols.push(sql.id(physicalColumnName(fid)));
        }
        const uniqueKw = idx.is_unique ? sql`UNIQUE ` : sql``;
        out.push({
          phase: 5,
          op: "rebuild_user_index",
          targetFieldId: current.id,
          class: "safe",
          description: `Rebuild ${idx.is_unique ? "unique " : ""}index "${idx.name}" on converted column "${desired.input.apiName}"`,
          sql: [
            compileSql(
              sql`CREATE ${uniqueKw}INDEX ${sql.id(idx.physical_name)} ON ${tbl} (${sql.join(indexCols, sql`, `)})`,
            ),
          ],
        });
      }
      return;
    }

    case "change_required": {
      const col = sql.id(physicalColumnName(op.fieldId));
      if (!op.to) {
        out.push({
          phase: 3,
          op: "change_required",
          targetFieldId: op.fieldId,
          class: "safe",
          description: `Drop NOT NULL on "${op.apiName}"`,
          sql: [compileSql(sql`ALTER TABLE ${tbl} ALTER COLUMN ${col} DROP NOT NULL`)],
        });
        return;
      }

      if (op.backfillValue !== undefined) {
        validateBackfillValue(op.fieldType, op.desiredConfig, op.backfillValue, op.apiName);
        out.push({
          phase: 3,
          op: "change_required",
          targetFieldId: op.fieldId,
          class: "safe",
          description: `Backfill NULLs and set NOT NULL on "${op.apiName}"`,
          sql: [
            compileSql(sql`UPDATE ${tbl} SET ${col} = $1 WHERE ${col} IS NULL`),
            compileSql(sql`ALTER TABLE ${tbl} ALTER COLUMN ${col} SET NOT NULL`),
          ],
        });
        return;
      }

      const preflight = await checkNullRows(db, ref, physicalColumnName(op.fieldId));
      if (!preflight.passed) {
        out.push({
          phase: 3,
          op: "change_required",
          targetFieldId: op.fieldId,
          class: "blocked",
          description: `Set NOT NULL on "${op.apiName}"`,
          sql: [],
          preflight,
          blockedReason: `Column has ${preflight.affectedRows} NULL row(s) and no backfillValue`,
          blockedCode: "NULLS_EXIST",
        });
        return;
      }

      out.push({
        phase: 3,
        op: "change_required",
        targetFieldId: op.fieldId,
        class: "safe",
        description: `Set NOT NULL on "${op.apiName}"`,
        sql: [compileSql(sql`ALTER TABLE ${tbl} ALTER COLUMN ${col} SET NOT NULL`)],
        preflight,
      });
      return;
    }

    case "change_unique": {
      const col = sql.id(physicalColumnName(op.fieldId));
      const uq = sql.id(uqConstraintName(op.fieldId));
      if (!op.to) {
        out.push({
          phase: 5,
          op: "change_unique",
          targetFieldId: op.fieldId,
          class: "safe",
          description: `Drop unique constraint on "${op.apiName}"`,
          sql: [compileSql(sql`ALTER TABLE ${tbl} DROP CONSTRAINT IF EXISTS ${uq}`)],
        });
        return;
      }

      const preflight = await checkDuplicateValues(
        db,
        ref,
        physicalColumnName(op.fieldId),
        currentModel.scope === "company",
      );
      if (!preflight.passed) {
        out.push({
          phase: 5,
          op: "change_unique",
          targetFieldId: op.fieldId,
          class: "blocked",
          description: `Add unique constraint on "${op.apiName}"`,
          sql: [],
          preflight,
          blockedReason: `Column has ${preflight.affectedRows} duplicate row(s)`,
          blockedCode: "DUPLICATES_EXIST",
        });
        return;
      }

      out.push({
        phase: 5,
        op: "change_unique",
        targetFieldId: op.fieldId,
        class: "safe",
        description: `Add unique constraint on "${op.apiName}"`,
        sql: [buildAddUniqueSql(tbl, op.fieldId, col, currentModel.scope)],
        preflight,
      });
      return;
    }

    case "change_select_options": {
      if (op.removedValues.length === 0) {
        out.push({
          phase: 6,
          op: "change_select_options",
          targetFieldId: op.fieldId,
          class: "metadata_only",
          description: `Update select options for "${op.apiName}"`,
          sql: [],
        });
        return;
      }

      const preflight = await checkRemovedSelectOptionsInUse(
        db,
        ref,
        physicalColumnName(op.fieldId),
        op.removedValues,
        false,
      );
      out.push({
        phase: 6,
        op: "change_select_options",
        targetFieldId: op.fieldId,
        class: preflight.affectedRows > 0 ? "needs_confirmation" : "metadata_only",
        description: `Update select options for "${op.apiName}" (removed: ${op.removedValues.join(", ")})`,
        sql: [],
        preflight,
      });
      return;
    }

    case "change_relation": {
      const target = await resolveRelationTarget(db, currentModel, op.toTargetModelId);
      if (currentModel.scope === "shared" && target.targetScope === "company") {
        out.push({
          phase: 3,
          op: "change_relation",
          targetFieldId: op.fieldId,
          class: "blocked",
          description: `Change relation "${op.apiName}" target`,
          sql: [],
          blockedReason: `SHARED_REFERENCES_COMPANY_MODEL: Shared model "${currentModel.apiName}" cannot reference a company-scoped model`,
          blockedCode: "SHARED_REFERENCES_COMPANY_MODEL",
        });
        return;
      }
      const colName = physicalColumnName(op.fieldId);
      const fk = sql.id(fkConstraintName(op.fieldId));
      const ix = sql.id(ixIndexName(op.fieldId));

      if (op.fromTargetModelId !== op.toTargetModelId) {
        const preflight = await checkNonNullRows(db, ref, colName);
        if (!preflight.passed) {
          out.push({
            phase: 3,
            op: "change_relation",
            targetFieldId: op.fieldId,
            class: "blocked",
            description: `Change relation target for "${op.apiName}"`,
            sql: [],
            preflight,
            blockedReason: `Cannot change relation target while ${preflight.affectedRows} row(s) have non-null values`,
            blockedCode: "RELATION_HAS_VALUES",
          });
          return;
        }
        out.push({
          phase: 3,
          op: "change_relation",
          targetFieldId: op.fieldId,
          class: "needs_confirmation",
          description: `Drop existing foreign key on "${op.apiName}" for target change`,
          sql: [
            compileSql(sql`ALTER TABLE ${tbl} DROP CONSTRAINT IF EXISTS ${fk}`),
            compileSql(sql`DROP INDEX IF EXISTS ${sql.id(ref.schema)}.${ix}`),
          ],
          preflight,
        });
      } else {
        out.push({
          phase: 3,
          op: "change_relation",
          targetFieldId: op.fieldId,
          class: "safe",
          description: `Drop existing foreign key on "${op.apiName}" to update onDelete`,
          sql: [
            compileSql(sql`ALTER TABLE ${tbl} DROP CONSTRAINT IF EXISTS ${fk}`),
            compileSql(sql`DROP INDEX IF EXISTS ${sql.id(ref.schema)}.${ix}`),
          ],
        });
      }

      out.push({
        phase: 5,
        op: "add_fk_constraint",
        targetFieldId: op.fieldId,
        class: "safe",
        description: `Recreate foreign key and index for "${op.apiName}"`,
        sql: buildFkAddSql(
          ref,
          op.fieldId,
          target.targetAppId,
          target.targetModelId,
          op.toOnDelete,
          currentModel.scope,
          target.targetScope,
        ),
      });
      return;
    }
  }
}
