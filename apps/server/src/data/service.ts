import { randomUUID } from "node:crypto";
import {
  type AuthUser,
  type DataRecord,
  type ErrorDetail,
  type ResolveRelatedResponse,
  checkDoubleEntryBalance,
  evaluateFilterNodeOnRecord,
  evaluateModelFormulas,
  getFieldUiConditions,
  isEmptyFieldValue,
  isFormulaField,
  isRecordImmutableByLedgerConfig,
  isSequenceFieldReadonly,
  parseFieldAutoFillConfig,
  parseFieldRelatedConfig,
  validateIsoDatetime,
  validateUuid,
} from "@erp/shared";
import { CompiledQuery, type Kysely } from "kysely";
import type { AutomationTriggerContext } from "../automations/service.js";
import type { Database, DbClient } from "../db/client.js";
import { withCompanyDbContext } from "../db/rls.js";
import { enqueueMatchingWebhooks } from "../integrations/webhooks.js";
import type { DbExecutor } from "../metadata/repository.js";
import { SequenceError } from "../sequences/errors.js";
import { SequenceService } from "../sequences/service.js";
import { DataError, isUndefinedSchemaError, mapPgError } from "./errors.js";
import { assertWriteFieldsAllowed, stripUnreadableRecord } from "./field-acl.js";
import { FIELD_RUNTIME_REGISTRY } from "./field-runtime.js";
import { computeFieldDiff, insertRecordHistory } from "./history.js";
import { PermissionService } from "./permissions.js";
import { QueryService } from "./query.js";
import { compileRecordRuleCondition, type RecordRuleAction } from "./record-rules.js";
import {
  applyRelationMutations,
  assertIdsSatisfyDomain,
  hydrateRecordRelations,
  parseStaticDomain,
  type RelationActorContext,
} from "./relations.js";
import {
  getReferencedRollupO2mFields,
  hasRollupFormulas,
  loadLinesByO2mField,
  recomputeParentRollupsInTrx,
} from "./rollups.js";
import {
  isPhysicalField,
  type ModelRuntime,
  type ModelRuntimeCache,
  type RuntimeField,
} from "./runtime.js";
import { applyCompanyScope } from "./scope.js";
import { applyFieldDefaults, validateCreatePayload, validatePatchPayload } from "./validate.js";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function assertValidUuid(id: string): void {
  if (!UUID_PATTERN.test(id)) {
    throw new DataError("INVALID_QUERY", `Invalid record ID "${id}"`);
  }
}

export function parseIfMatchHeader(rawHeader: string | string[] | undefined): Date | null {
  if (rawHeader === undefined) {
    return null;
  }
  if (Array.isArray(rawHeader)) {
    throw new DataError("INVALID_QUERY", "Malformed If-Match header");
  }
  const trimmed = rawHeader.trim();
  const match = /^"([^"]+)"$/.exec(trimmed);
  if (!match || !match[1]) {
    throw new DataError("INVALID_QUERY", "If-Match header must be a quoted ISO timestamp");
  }
  const check = validateIsoDatetime(match[1]);
  if (!check.ok) {
    throw new DataError("INVALID_QUERY", "Malformed If-Match timestamp");
  }
  return new Date(check.value);
}

function collectRequiredWhenErrors(
  fields: readonly RuntimeField[],
  record: Record<string, unknown>,
): ErrorDetail[] {
  const errors: ErrorDetail[] = [];
  for (const field of fields) {
    if (!isPhysicalField(field)) continue;
    const conditions = getFieldUiConditions(field);
    if (!conditions?.requiredWhen) continue;
    const isRequired = evaluateFilterNodeOnRecord(conditions.requiredWhen, record);
    if (!isRequired) continue;
    const val = record[field.apiName];
    const isEmpty =
      val === null || val === undefined || (typeof val === "string" && val.trim() === "");
    if (isEmpty) {
      errors.push({
        field: field.apiName,
        code: "REQUIRED",
        message: `Field "${field.apiName}" is required`,
      });
    }
  }
  return errors;
}

export function selectColumnsSql(runtime: ModelRuntime, tableAlias?: string): string {
  const prefix = (col: string): string => (tableAlias ? `"${tableAlias}"."${col}"` : `"${col}"`);
  const cols = [
    prefix("id"),
    prefix("created_at"),
    prefix("updated_at"),
    prefix("created_by"),
    prefix("updated_by"),
    ...(runtime.scope === "company" ? [prefix("company_id")] : []),
  ];
  for (const field of runtime.fields) {
    if (!isPhysicalField(field)) continue;
    const expr = FIELD_RUNTIME_REGISTRY[field.type].selectExpr(field.physicalColumn);
    if (tableAlias) {
      const target = `"${field.physicalColumn}"`;
      cols.push(expr.replace(target, `"${tableAlias}".${target}`));
    } else {
      cols.push(expr);
    }
  }
  return cols.join(", ");
}

export function tableRefSql(runtime: ModelRuntime): string {
  return `"${runtime.physicalSchema}"."${runtime.physicalTable}"`;
}

export async function checkRecordMatchesRule(
  db: DbExecutor,
  runtime: ModelRuntime,
  recordId: string,
  user: AuthUser,
  action: RecordRuleAction,
  companyId: string | null,
): Promise<boolean> {
  const ruleCond = await compileRecordRuleCondition(db, runtime, user, action, companyId, 1);
  if (!ruleCond) {
    return true;
  }
  const scoped = applyCompanyScope(runtime, companyId, {
    sql: `"id" = $1 AND (${ruleCond.sql})`,
    params: [recordId, ...ruleCond.params],
  });
  const checkRes = await db.executeQuery<{ id: string }>(
    CompiledQuery.raw(
      `SELECT "id" FROM ${tableRefSql(runtime)} WHERE ${scoped.sql} LIMIT 1`,
      scoped.params,
    ),
  );
  return checkRes.rows.length > 0;
}

function toIsoTimestamp(value: unknown): string {
  if (value instanceof Date) {
    return value.toISOString();
  }
  return new Date(String(value)).toISOString();
}

export function serializeRow(
  row: Record<string, unknown>,
  runtime: ModelRuntime,
  selectedFields?: Set<string> | null,
): DataRecord {
  const full: Record<string, unknown> = {
    id: String(row.id),
    ...(runtime.scope === "company" ? { companyId: String(row.company_id) } : {}),
    createdAt: toIsoTimestamp(row.created_at),
    updatedAt: toIsoTimestamp(row.updated_at),
    createdBy:
      row.created_by === null || row.created_by === undefined ? null : String(row.created_by),
    updatedBy:
      row.updated_by === null || row.updated_by === undefined ? null : String(row.updated_by),
    ...(runtime.softDelete
      ? {
          archivedAt:
            row.archived_at === null || row.archived_at === undefined
              ? null
              : toIsoTimestamp(row.archived_at),
        }
      : {}),
  };

  for (const field of runtime.fields) {
    if (!isPhysicalField(field)) continue;
    full[field.apiName] = FIELD_RUNTIME_REGISTRY[field.type].fromDb(
      row[field.physicalColumn],
      field,
    );
  }

  if (!selectedFields) {
    return full as DataRecord;
  }

  const projected: Record<string, unknown> = { id: full.id };
  for (const key of Object.keys(full)) {
    if (key !== "id" && (selectedFields.has(key) || (runtime.softDelete && key === "archivedAt"))) {
      projected[key] = full[key];
    }
  }
  return projected as DataRecord;
}

export async function withRebuildRetry<T>(
  db: DbExecutor,
  cache: ModelRuntimeCache,
  initialRuntime: ModelRuntime,
  operation: "insert" | "update" | "delete" | "read",
  fn: (runtime: ModelRuntime) => Promise<T>,
  logError?: (err: unknown) => void,
): Promise<T> {
  try {
    return await fn(initialRuntime);
  } catch (err) {
    if (err instanceof SequenceError) {
      throw err;
    }
    if (!isUndefinedSchemaError(err)) {
      throw mapPgError(err, initialRuntime, operation, logError);
    }

    cache.invalidate(initialRuntime.modelId);
    const fresh = await cache.getById(db, initialRuntime.modelId);
    if (!fresh) {
      throw new DataError("MODEL_NOT_FOUND", "Model not found");
    }

    try {
      return await fn(fresh);
    } catch (retryErr) {
      if (retryErr instanceof SequenceError) {
        throw retryErr;
      }
      throw mapPgError(retryErr, fresh, operation, logError);
    }
  }
}

async function linkFieldAttachments(
  exec: DbExecutor,
  rt: ModelRuntime,
  recordId: string,
  record: DataRecord,
  companyId: string | null,
): Promise<void> {
  const mediaFields = rt.fields.filter((f) => f.type === "image" || f.type === "file");
  if (mediaFields.length === 0) return;

  for (const field of mediaFields) {
    const val = record[field.apiName];
    let attachmentId: string | null = null;
    if (typeof val === "string" && validateUuid(val)) {
      attachmentId = val;
    } else if (
      typeof val === "object" &&
      val !== null &&
      !Array.isArray(val) &&
      typeof (val as { id?: unknown }).id === "string" &&
      validateUuid((val as { id: string }).id)
    ) {
      attachmentId = (val as { id: string }).id;
    }
    if (!attachmentId) continue;

    let upd = exec
      .updateTable("_sys_attachments")
      .set({ record_id: recordId })
      .where("id", "=", attachmentId)
      .where("model_id", "=", rt.modelId)
      .where("field_api_name", "=", field.apiName)
      .where("record_id", "is", null);

    if (rt.scope === "company") {
      upd = upd.where("company_id", "=", companyId);
    }

    await upd.execute();
  }
}

function extractLedgerDateOnly(raw: unknown): string | null {
  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) {
      return null;
    }
    const year = String(raw.getFullYear()).padStart(4, "0");
    const month = String(raw.getMonth() + 1).padStart(2, "0");
    const day = String(raw.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }
  if (typeof raw === "string") {
    return /^(\d{4}-\d{2}-\d{2})/.exec(raw.trim())?.[1] ?? null;
  }
  return null;
}

async function assertLedgerFiscalOpen(
  exec: DbExecutor,
  companyId: string | null,
  rawDate: unknown,
  verb: string,
): Promise<void> {
  if (!companyId) {
    return;
  }
  const dateOnly = extractLedgerDateOnly(rawDate);
  if (!dateOnly) {
    return;
  }
  const companyRow = await exec
    .selectFrom("_sys_companies")
    .select("fiscal_lock_date")
    .where("id", "=", companyId)
    .executeTakeFirst();
  const lockDate = extractLedgerDateOnly(companyRow?.fiscal_lock_date);
  if (lockDate && dateOnly <= lockDate) {
    throw new DataError(
      "FISCAL_PERIOD_LOCKED",
      `Cannot ${verb} record because date (${dateOnly}) is on or before fiscal lock date (${lockDate})`,
    );
  }
}

export type AutomationTriggerHook = (ctx: AutomationTriggerContext) => Promise<void>;

export function stripReadonlySequenceFields(rt: ModelRuntime, body: unknown): unknown {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return body;
  }
  const readonlySeqNames = new Set(
    rt.fields
      .filter(
        (f) =>
          f.type === "text" &&
          typeof f.config.sequenceId === "string" &&
          f.config.sequenceId.length > 0 &&
          isSequenceFieldReadonly(f),
      )
      .map((f) => f.apiName),
  );
  if (readonlySeqNames.size === 0) {
    return body;
  }
  const entries = Object.entries(body as Record<string, unknown>);
  const filtered = entries.filter(([key]) => !readonlySeqNames.has(key));
  return filtered.length === entries.length ? body : Object.fromEntries(filtered);
}

export class RecordService {
  constructor(
    private readonly db: DbExecutor,
    private readonly cache: ModelRuntimeCache,
    private readonly logError?: (err: unknown) => void,
    private readonly dataDb?: DbClient,
    private readonly onAutomationTrigger?: AutomationTriggerHook,
  ) {}

  async resolveRuntime(appApiName: string, modelApiName: string): Promise<ModelRuntime> {
    const runtime = await this.cache.resolveByApiName(this.db, appApiName, modelApiName);
    if (!runtime) {
      throw new DataError("MODEL_NOT_FOUND", `Model "${appApiName}.${modelApiName}" not found`);
    }
    return runtime;
  }

  private async validateCompanyRelations(
    dbValues: Map<RuntimeField, unknown>,
    companyId: string | null,
    executor: DbExecutor = this.db,
  ): Promise<void> {
    for (const [field, val] of dbValues.entries()) {
      if (val === null || val === undefined || !field.relation) {
        continue;
      }
      const targetRt = await this.cache.getById(executor, field.relation.targetModelId);
      if (!targetRt) {
        continue;
      }
      const staticDomain = parseStaticDomain(field);
      if (targetRt.scope !== "company" && !staticDomain) {
        continue;
      }
      const scoped = applyCompanyScope(targetRt, companyId, {
        sql: '"id" = $1',
        params: [val],
      });
      const checkSql = `SELECT "id" FROM ${tableRefSql(targetRt)} WHERE ${scoped.sql}`;
      const res = await executor.executeQuery<{ id: string }>(
        CompiledQuery.raw(checkSql, scoped.params),
      );
      if (res.rows.length === 0) {
        throw new DataError(
          "INVALID_REFERENCE",
          targetRt.scope === "company"
            ? `Referenced record for "${field.apiName}" does not exist in the active company`
            : `Referenced record for "${field.apiName}" does not exist`,
        );
      }
      if (staticDomain) {
        await assertIdsSatisfyDomain({
          trx: executor,
          targetRuntime: targetRt,
          ids: [String(val)],
          domain: staticDomain,
          companyId,
          fieldApiName: field.apiName,
        });
      }
    }
  }

  private async loadRelatedTargetRecord(
    viaField: RuntimeField,
    targetId: string,
    companyId: string | null,
    user: AuthUser | undefined,
  ): Promise<DataRecord | null> {
    const targetModelId = viaField.relation?.targetModelId;
    if (!targetModelId || !validateUuid(targetId)) {
      return null;
    }
    const targetRt = await this.cache.getById(this.db, targetModelId);
    if (!targetRt) {
      return null;
    }
    if (user) {
      const canRead = await new PermissionService(this.db).hasPermission(
        user,
        targetRt.modelId,
        "read",
      );
      if (!canRead) {
        return null;
      }
    }
    const queryService = new QueryService(this.db, this.cache, this.logError, this.dataDb);
    try {
      return await queryService.getRecord(
        targetRt.appApiName,
        targetRt.modelApiName,
        targetId,
        undefined,
        undefined,
        targetRt,
        companyId,
        user,
      );
    } catch (err) {
      if (err instanceof DataError && err.code === "RECORD_NOT_FOUND") {
        return null;
      }
      throw err;
    }
  }

  /**
   * Resolves `config.related` (always synced) and `config.autoFill` (copied on create if empty,
   * or on update when `viaField` changes and `overwrite === "always"` or field is empty).
   * Mutates `payload` in place and returns the map of fields that were updated.
   */
  async applyRelatedAndAutoFill(params: {
    rt: ModelRuntime;
    payload: Record<string, unknown>;
    existing?: Record<string, unknown> | null;
    companyId: string | null;
    user?: AuthUser;
    mode: "create" | "update";
    onlyViaField?: string;
  }): Promise<Record<string, unknown>> {
    const { rt, payload, existing, companyId, user, mode, onlyViaField } = params;
    const patch: Record<string, unknown> = {};

    interface FieldLinkSpec {
      field: RuntimeField;
      kind: "related" | "autoFill";
      viaFieldName: string;
      targetField: string;
      overwrite: "if_empty" | "always";
    }

    const byViaField = new Map<string, FieldLinkSpec[]>();
    for (const field of rt.fields) {
      const related = parseFieldRelatedConfig(field.config);
      const autoFill = parseFieldAutoFillConfig(field.config);
      const spec = related ?? autoFill;
      if (!spec) continue;
      if (onlyViaField && spec.viaField !== onlyViaField) continue;
      const list = byViaField.get(spec.viaField) ?? [];
      list.push({
        field,
        kind: related ? "related" : "autoFill",
        viaFieldName: spec.viaField,
        targetField: spec.targetField,
        overwrite: autoFill ? autoFill.overwrite : "always",
      });
      byViaField.set(spec.viaField, list);
    }

    if (byViaField.size === 0) {
      return patch;
    }

    for (const [viaFieldName, specs] of byViaField.entries()) {
      const viaField = rt.fieldsByApiName.get(viaFieldName);
      if (!viaField || viaField.type !== "many_to_one" || !viaField.relation?.targetModelId) {
        continue;
      }

      const hasViaInPayload = Object.prototype.hasOwnProperty.call(payload, viaFieldName);
      const rawTargetId = hasViaInPayload
        ? payload[viaFieldName]
        : existing
          ? existing[viaFieldName]
          : undefined;
      const viaChanged =
        mode === "update" &&
        hasViaInPayload &&
        (payload[viaFieldName] ?? null) !== (existing?.[viaFieldName] ?? null);

      if (isEmptyFieldValue(rawTargetId)) {
        for (const spec of specs) {
          if (spec.kind === "related") {
            payload[spec.field.apiName] = null;
            patch[spec.field.apiName] = null;
          }
        }
        continue;
      }

      if (typeof rawTargetId !== "string" || !validateUuid(rawTargetId)) {
        continue;
      }

      const targetRecord = await this.loadRelatedTargetRecord(
        viaField,
        rawTargetId,
        companyId,
        user,
      );
      if (!targetRecord) {
        continue;
      }

      for (const spec of specs) {
        if (!Object.prototype.hasOwnProperty.call(targetRecord, spec.targetField)) {
          continue;
        }
        const resolvedVal = targetRecord[spec.targetField] ?? null;
        if (spec.kind === "related") {
          payload[spec.field.apiName] = resolvedVal;
          patch[spec.field.apiName] = resolvedVal;
          continue;
        }

        const currentVal = Object.prototype.hasOwnProperty.call(payload, spec.field.apiName)
          ? payload[spec.field.apiName]
          : existing
            ? existing[spec.field.apiName]
            : undefined;
        if (mode === "create") {
          if (isEmptyFieldValue(payload[spec.field.apiName])) {
            payload[spec.field.apiName] = resolvedVal;
            patch[spec.field.apiName] = resolvedVal;
          }
        } else if (viaChanged && (spec.overwrite === "always" || isEmptyFieldValue(currentVal))) {
          payload[spec.field.apiName] = resolvedVal;
          patch[spec.field.apiName] = resolvedVal;
        }
      }
    }

    return patch;
  }

  async resolveRelatedForForm(params: {
    app: string;
    model: string;
    changedField: string;
    values: Record<string, unknown>;
    companyId: string | null;
    user: AuthUser;
  }): Promise<ResolveRelatedResponse> {
    const rt = await this.resolveRuntime(params.app, params.model);
    await new PermissionService(this.db).assertPermission(params.user, rt.modelId, "read");
    if (rt.scope === "company" && !params.companyId) {
      throw new DataError(
        "NO_COMPANY_ACCESS",
        "An active company membership is required to access this model",
      );
    }

    const workingValues: Record<string, unknown> = { ...params.values };
    const changedVal = workingValues[params.changedField];
    const patch = await this.applyRelatedAndAutoFill({
      rt,
      payload: {
        ...workingValues,
        [params.changedField]: changedVal ?? null,
      },
      existing: null,
      companyId: params.companyId,
      user: params.user,
      mode: "update",
      onlyViaField: params.changedField,
    });
    return { patch };
  }

  async createRecord(
    appApiName: string,
    modelApiName: string,
    body: unknown,
    userId: string,
    preResolvedRuntime?: ModelRuntime,
    companyId: string | null = null,
    relationActor?: RelationActorContext,
    user?: AuthUser,
    options?: { bypassWorkflowStateGuard?: boolean; preserveSequenceFields?: boolean },
  ): Promise<DataRecord> {
    const runtime = preResolvedRuntime ?? (await this.resolveRuntime(appApiName, modelApiName));

    return withRebuildRetry(
      this.db,
      this.cache,
      runtime,
      "insert",
      async (rt) => {
        if (rt.scope === "company" && !companyId) {
          throw new DataError(
            "NO_COMPANY_ACCESS",
            "An active company membership is required to create records in this model",
          );
        }

        const sanitizedBody = options?.preserveSequenceFields
          ? body
          : stripReadonlySequenceFields(rt, body);
        const bodyWithDefaults = applyFieldDefaults(rt, sanitizedBody);
        const isObj =
          typeof bodyWithDefaults === "object" &&
          bodyWithDefaults !== null &&
          !Array.isArray(bodyWithDefaults);
        const bodyObj = isObj ? (bodyWithDefaults as Record<string, unknown>) : null;

        if (
          user &&
          typeof sanitizedBody === "object" &&
          sanitizedBody !== null &&
          !Array.isArray(sanitizedBody)
        ) {
          assertWriteFieldsAllowed(user, rt, sanitizedBody as Record<string, unknown>);
        }

        if (bodyObj) {
          for (const wf of rt.workflows) {
            const wfFieldApi = wf.fieldApiName;
            const suppliedState = bodyObj[wfFieldApi];
            if (
              wfFieldApi in bodyObj &&
              suppliedState !== undefined &&
              suppliedState !== null &&
              suppliedState !== ""
            ) {
              if (suppliedState !== wf.initialState && !options?.bypassWorkflowStateGuard) {
                throw new DataError(
                  "INVALID_INITIAL_STATE",
                  `Initial state for "${wfFieldApi}" must be "${wf.initialState}"`,
                );
              }
            } else {
              bodyObj[wfFieldApi] = wf.initialState;
            }
          }
        }

        const sequenceFields = bodyObj
          ? rt.fields.filter((f) => {
              if (
                f.type !== "text" ||
                typeof f.config.sequenceId !== "string" ||
                f.config.sequenceId.length === 0
              ) {
                return false;
              }
              const val = bodyObj[f.apiName];
              return (
                !(f.apiName in bodyObj) ||
                val === null ||
                val === undefined ||
                (typeof val === "string" && val.trim().length === 0)
              );
            })
          : [];

        const runInsert = async (exec: DbExecutor): Promise<DataRecord> => {
          if (rt.ledgerConfig?.enabled) {
            if (rt.ledgerConfig.dateField && rt.scope === "company" && companyId && bodyObj) {
              await assertLedgerFiscalOpen(
                exec,
                companyId,
                bodyObj[rt.ledgerConfig.dateField],
                "create",
              );
            }
            if (rt.ledgerConfig.mode === "always" && rt.ledgerConfig.balanceCheck && bodyObj) {
              const bc = rt.ledgerConfig.balanceCheck;
              const suppliedLines = bodyObj[bc.o2mField];
              if (Array.isArray(suppliedLines)) {
                const lineObjects = suppliedLines.filter(
                  (item): item is Record<string, unknown> =>
                    typeof item === "object" && item !== null && !Array.isArray(item),
                );
                const balance = checkDoubleEntryBalance(lineObjects, bc.debitField, bc.creditField);
                if (!balance.balanced) {
                  throw new DataError(
                    "UNBALANCED_LEDGER_ENTRY",
                    `Entry is unbalanced: total ${bc.debitField} (${balance.totalDebit}) != total ${bc.creditField} (${balance.totalCredit}), difference ${balance.difference}`,
                  );
                }
              }
            }
          }

          let payload: unknown = bodyWithDefaults;
          if (bodyObj) {
            const nextObj: Record<string, unknown> = { ...bodyObj };
            if (sequenceFields.length > 0) {
              const seqService = new SequenceService(exec as DbClient);
              for (const f of sequenceFields) {
                nextObj[f.apiName] = await seqService.nextValue(exec as Kysely<Database>, {
                  appId: rt.appId,
                  sequenceId: f.config.sequenceId as string,
                  companyId,
                });
              }
            }
            await this.applyRelatedAndAutoFill({
              rt,
              payload: nextObj,
              existing: null,
              companyId,
              user,
              mode: "create",
            });
            const hasFormulas = rt.fields.some((f) => isFormulaField(f));
            payload = hasFormulas ? evaluateModelFormulas(rt.fields, nextObj) : nextObj;
          }

          const validation = validateCreatePayload(rt, payload);
          if (!validation.ok) {
            throw new DataError("VALIDATION_FAILED", "Validation failed", validation.errors);
          }

          // Enforce conditional requiredWhen on post-formula record values
          const postFormulaRecord: Record<string, unknown> = {};
          for (const field of rt.fields) {
            if (!isPhysicalField(field)) continue;
            if (validation.dbValues.has(field)) {
              postFormulaRecord[field.apiName] = FIELD_RUNTIME_REGISTRY[field.type].fromDb(
                validation.dbValues.get(field),
                field,
              );
            } else {
              postFormulaRecord[field.apiName] = null;
            }
          }
          const requiredErrors = collectRequiredWhenErrors(rt.fields, postFormulaRecord);
          if (requiredErrors.length > 0) {
            throw new DataError("VALIDATION_FAILED", "Validation failed", requiredErrors);
          }

          await this.validateCompanyRelations(validation.dbValues, companyId, exec);

          const id = randomUUID();
          const cols = ['"id"', '"created_at"', '"updated_at"', '"created_by"', '"updated_by"'];
          const placeholders = ["$1", "now()", "now()", "$2", "$2"];
          const params: unknown[] = [id, userId];

          if (rt.scope === "company") {
            cols.push('"company_id"');
            params.push(companyId);
            placeholders.push(`$${params.length}`);
          }

          for (const [field, val] of validation.dbValues.entries()) {
            cols.push(`"${field.physicalColumn}"`);
            params.push(val);
            placeholders.push(`$${params.length}`);
          }

          const sqlText = `INSERT INTO ${tableRefSql(rt)} (${cols.join(", ")}) VALUES (${placeholders.join(", ")}) RETURNING ${selectColumnsSql(rt)}`;
          const result = await exec.executeQuery<Record<string, unknown>>(
            CompiledQuery.raw(sqlText, params),
          );
          const row = result.rows[0];
          if (!row) {
            throw new DataError("INTERNAL_ERROR", "Insert did not return a row");
          }
          const created = serializeRow(row, rt);
          await linkFieldAttachments(exec, rt, created.id, created, companyId);
          const authorizeModel = relationActor?.authorizeModel;
          await applyRelationMutations({
            trx: exec,
            cache: this.cache,
            runtime: rt,
            parentId: created.id,
            rawBody: payload,
            companyId,
            actor: relationActor,
          });
          await hydrateRecordRelations({
            trx: exec,
            cache: this.cache,
            runtime: rt,
            record: created,
            companyId,
            authorizeRead: authorizeModel
              ? (targetId) => authorizeModel(targetId, "read")
              : undefined,
            user,
          });
          await insertRecordHistory(exec, {
            appId: rt.appId,
            modelId: rt.modelId,
            recordId: created.id,
            companyId: rt.scope === "company" ? companyId : null,
            action: "create",
            actorId: userId,
            changes: computeFieldDiff(rt.fields, null, created),
          });
          await enqueueMatchingWebhooks(exec, {
            appId: rt.appId,
            modelId: rt.modelId,
            appApiName: rt.appApiName,
            modelApiName: rt.modelApiName,
            event: "record.created",
            recordId: created.id,
            companyId: rt.scope === "company" ? companyId : null,
            record: created,
          });
          return user ? stripUnreadableRecord(user, rt, created) : created;
        };

        const createdRecord = await withCompanyDbContext(
          {
            db: this.db,
            dataDb: this.dataDb,
            companyId: rt.scope === "company" ? companyId : null,
          },
          (trx) => runInsert(trx),
        );
        if (this.onAutomationTrigger) {
          await this.onAutomationTrigger({
            appId: rt.appId,
            modelId: rt.modelId,
            appApiName: rt.appApiName,
            modelApiName: rt.modelApiName,
            recordId: createdRecord.id,
            trigger: "on_create",
            record: createdRecord as Record<string, unknown>,
            companyId: rt.scope === "company" ? companyId : null,
            user: user ?? { id: userId, roles: [] },
          });
        }
        return createdRecord;
      },
      this.logError,
    );
  }

  async getRecord(
    appApiName: string,
    modelApiName: string,
    id: string,
    preResolvedRuntime?: ModelRuntime,
    companyId: string | null = null,
  ): Promise<DataRecord> {
    assertValidUuid(id);
    const runtime = preResolvedRuntime ?? (await this.resolveRuntime(appApiName, modelApiName));

    return withRebuildRetry(
      this.db,
      this.cache,
      runtime,
      "read",
      async (rt) => {
        return withCompanyDbContext(
          {
            db: this.db,
            dataDb: this.dataDb,
            companyId: rt.scope === "company" ? companyId : null,
          },
          async (trx) => {
            const scoped = applyCompanyScope(rt, companyId, { sql: '"id" = $1', params: [id] });
            const sqlText = `SELECT ${selectColumnsSql(rt)} FROM ${tableRefSql(rt)} WHERE ${scoped.sql}`;
            const result = await trx.executeQuery<Record<string, unknown>>(
              CompiledQuery.raw(sqlText, scoped.params),
            );
            const row = result.rows[0];
            if (!row) {
              throw new DataError("RECORD_NOT_FOUND", `Record "${id}" not found`);
            }
            return serializeRow(row, rt);
          },
        );
      },
      this.logError,
    );
  }

  async updateRecord(
    appApiName: string,
    modelApiName: string,
    id: string,
    body: unknown,
    userId: string,
    preResolvedRuntime?: ModelRuntime,
    companyId: string | null = null,
    ifMatch: Date | null = null,
    relationActor?: RelationActorContext,
    user?: AuthUser,
    automationMeta?: { depth?: number; visited?: Set<string> },
    options?: { bypassWorkflowStateGuard?: boolean; preserveSequenceFields?: boolean },
  ): Promise<DataRecord> {
    assertValidUuid(id);
    const runtime = preResolvedRuntime ?? (await this.resolveRuntime(appApiName, modelApiName));

    return withRebuildRetry(
      this.db,
      this.cache,
      runtime,
      "update",
      async (rt) => {
        if (user && typeof body === "object" && body !== null && !Array.isArray(body)) {
          assertWriteFieldsAllowed(user, rt, body as Record<string, unknown>);
        }

        const validation = validatePatchPayload(rt, body);
        if (!validation.ok) {
          throw new DataError("VALIDATION_FAILED", "Validation failed", validation.errors);
        }

        const runUpdate = async (exec: DbExecutor): Promise<DataRecord> => {
          await this.validateCompanyRelations(validation.dbValues, companyId, exec);

          let existCondSql = '"id" = $1';
          const existCondParams: unknown[] = [id];
          if (user) {
            const ruleCond = await compileRecordRuleCondition(
              exec,
              rt,
              user,
              "update",
              companyId,
              existCondParams.length,
            );
            if (ruleCond) {
              existCondSql = `${existCondSql} AND (${ruleCond.sql})`;
              existCondParams.push(...ruleCond.params);
            }
          }
          const existScope = applyCompanyScope(rt, companyId, {
            sql: existCondSql,
            params: existCondParams,
          });
          const existingRes = await exec.executeQuery<Record<string, unknown>>(
            CompiledQuery.raw(
              `SELECT ${selectColumnsSql(rt)} FROM ${tableRefSql(rt)} WHERE ${existScope.sql} FOR UPDATE`,
              existScope.params,
            ),
          );
          const existingRow = existingRes.rows[0];
          if (!existingRow) {
            throw new DataError("RECORD_NOT_FOUND", `Record "${id}" not found`);
          }

          if (rt.ledgerConfig?.enabled) {
            const existingSerialized = serializeRow(existingRow, rt);
            if (isRecordImmutableByLedgerConfig(rt.ledgerConfig, existingSerialized)) {
              throw new DataError(
                "RECORD_IMMUTABLE",
                "This record is immutable under the model ledger policy and cannot be modified",
              );
            }
            if (rt.ledgerConfig.dateField && rt.scope === "company" && companyId) {
              await assertLedgerFiscalOpen(
                exec,
                companyId,
                existingSerialized[rt.ledgerConfig.dateField],
                "modify",
              );
              const patchObj =
                typeof body === "object" && body !== null && !Array.isArray(body)
                  ? (body as Record<string, unknown>)
                  : null;
              if (patchObj && rt.ledgerConfig.dateField in patchObj) {
                await assertLedgerFiscalOpen(
                  exec,
                  companyId,
                  patchObj[rt.ledgerConfig.dateField],
                  "move",
                );
              }
            }
          }

          if (rt.softDelete) {
            const archived = await exec
              .selectFrom("_sys_record_archives")
              .select("record_id")
              .where("model_id", "=", rt.modelId)
              .where("record_id", "=", id)
              .executeTakeFirst();
            if (archived) {
              throw new DataError(
                "RECORD_ARCHIVED",
                "Archived records cannot be modified; restore the record first",
              );
            }
          }

          for (const wf of rt.workflows) {
            const wfField = rt.fieldsByApiName.get(wf.fieldApiName);
            if (!wfField) continue;
            const currentState = String(
              FIELD_RUNTIME_REGISTRY[wfField.type].fromDb(
                existingRow[wfField.physicalColumn],
                wfField,
              ) ?? "",
            );
            if (wf.lockedStates.includes(currentState)) {
              throw new DataError(
                "RECORD_STATE_LOCKED",
                `Record is in locked state "${currentState}" and cannot be modified`,
              );
            }
            if (validation.dbValues.has(wfField)) {
              const nextState = String(validation.dbValues.get(wfField) ?? "");
              if (nextState !== currentState && !options?.bypassWorkflowStateGuard) {
                throw new DataError(
                  "WORKFLOW_STATE_PROTECTED",
                  `Field "${wfField.apiName}" is controlled by a workflow and cannot be edited directly`,
                );
              }
            }
          }

          const effectiveDbValues = new Map(validation.dbValues);
          // Strip edits to tamper-proof read-only auto-sequence fields so existing DB values are preserved.
          const readonlySeqFields = rt.fields.filter((f) => isSequenceFieldReadonly(f));
          for (const f of readonlySeqFields) {
            effectiveDbValues.delete(f);
          }
          const beforeForLinks = serializeRow(existingRow, rt);
          const hasRelatedOrAutoFill = rt.fields.some(
            (f) =>
              parseFieldRelatedConfig(f.config) !== null ||
              parseFieldAutoFillConfig(f.config) !== null,
          );
          if (hasRelatedOrAutoFill) {
            const readonlySeqNames = new Set(readonlySeqFields.map((f) => f.apiName));
            const patchCopy: Record<string, unknown> =
              typeof body === "object" && body !== null && !Array.isArray(body)
                ? Object.fromEntries(
                    Object.entries(body as Record<string, unknown>).filter(
                      ([key]) => !readonlySeqNames.has(key),
                    ),
                  )
                : {};
            const resolvedPatch = await this.applyRelatedAndAutoFill({
              rt,
              payload: patchCopy,
              existing: beforeForLinks,
              companyId,
              user,
              mode: "update",
            });
            if (Object.keys(resolvedPatch).length > 0) {
              const resolvedValidation = validatePatchPayload(rt, resolvedPatch);
              if (!resolvedValidation.ok) {
                throw new DataError(
                  "VALIDATION_FAILED",
                  "Validation failed",
                  resolvedValidation.errors,
                );
              }
              for (const [field, val] of resolvedValidation.dbValues.entries()) {
                if (!isSequenceFieldReadonly(field)) {
                  effectiveDbValues.set(field, val);
                }
              }
            }
          }
          const hasFormulas = rt.fields.some((f) => isFormulaField(f));
          const hasRequiredWhen = rt.fields.some(
            (f) => getFieldUiConditions(f)?.requiredWhen != null,
          );
          if (hasFormulas || hasRequiredWhen) {
            const mergedRecord: Record<string, unknown> = {};
            for (const field of rt.fields) {
              if (!isPhysicalField(field)) continue;
              if (effectiveDbValues.has(field) && !isFormulaField(field)) {
                mergedRecord[field.apiName] = FIELD_RUNTIME_REGISTRY[field.type].fromDb(
                  effectiveDbValues.get(field),
                  field,
                );
              } else {
                mergedRecord[field.apiName] = FIELD_RUNTIME_REGISTRY[field.type].fromDb(
                  existingRow[field.physicalColumn],
                  field,
                );
              }
            }
            const rollupO2mFields = hasFormulas ? getReferencedRollupO2mFields(rt) : [];
            const linesByField =
              rollupO2mFields.length > 0
                ? await loadLinesByO2mField(exec, this.cache, rt, id, companyId, rollupO2mFields)
                : undefined;
            const evaluated = hasFormulas
              ? evaluateModelFormulas(
                  rt.fields,
                  mergedRecord,
                  linesByField ? { linesByField } : undefined,
                )
              : mergedRecord;
            if (hasFormulas) {
              for (const field of rt.fields) {
                if (!isPhysicalField(field) || !isFormulaField(field)) continue;
                const val = evaluated[field.apiName];
                effectiveDbValues.set(
                  field,
                  val === null || val === undefined
                    ? null
                    : FIELD_RUNTIME_REGISTRY[field.type].toDb(val, field),
                );
              }
            }
            if (hasRequiredWhen) {
              const requiredErrors = collectRequiredWhenErrors(rt.fields, evaluated);
              if (requiredErrors.length > 0) {
                throw new DataError("VALIDATION_FAILED", "Validation failed", requiredErrors);
              }
            }
          }

          const params: unknown[] = [userId];
          // Monotonic updated_at guarantees rapid same-millisecond writes never collide
          const sets = [
            "\"updated_at\" = greatest(now(), date_trunc('milliseconds', \"updated_at\") + interval '1 millisecond')",
            '"updated_by" = $1',
          ];

          for (const [field, val] of effectiveDbValues.entries()) {
            params.push(val);
            sets.push(`"${field.physicalColumn}" = $${params.length}`);
          }

          params.push(id);
          const idPlaceholder = `$${params.length}`;
          let whereCondition = `"id" = ${idPlaceholder}`;

          if (ifMatch !== null) {
            params.push(ifMatch.toISOString());
            const ifMatchPlaceholder = `$${params.length}`;
            whereCondition = `${whereCondition} AND date_trunc('milliseconds', "updated_at") = date_trunc('milliseconds', ${ifMatchPlaceholder}::timestamptz)`;
          }

          const scoped = applyCompanyScope(rt, companyId, {
            sql: whereCondition,
            params,
          });
          const sqlText = `UPDATE ${tableRefSql(rt)} SET ${sets.join(", ")} WHERE ${scoped.sql} RETURNING ${selectColumnsSql(rt)}`;
          const result = await exec.executeQuery<Record<string, unknown>>(
            CompiledQuery.raw(sqlText, scoped.params),
          );
          const row = result.rows[0];
          if (!row) {
            if (ifMatch !== null) {
              throw new DataError("RECORD_CHANGED", "Record was modified by another user");
            }
            throw new DataError("RECORD_NOT_FOUND", `Record "${id}" not found`);
          }

          const before = serializeRow(existingRow, rt);
          let after = serializeRow(row, rt);
          await linkFieldAttachments(exec, rt, id, after, companyId);
          const authorizeModel = relationActor?.authorizeModel;
          const hasO2mMutation = await applyRelationMutations({
            trx: exec,
            cache: this.cache,
            runtime: rt,
            parentId: id,
            rawBody: body,
            companyId,
            actor: relationActor,
          });
          if (hasO2mMutation) {
            if (hasRollupFormulas(rt)) {
              await recomputeParentRollupsInTrx({
                trx: exec,
                cache: this.cache,
                parentRuntime: rt,
                parentId: id,
                companyId,
                actorId: userId,
              });
            }
            const refreshScoped = applyCompanyScope(rt, companyId, {
              sql: '"id" = $1',
              params: [id],
            });
            const refreshRes = await exec.executeQuery<Record<string, unknown>>(
              CompiledQuery.raw(
                `SELECT ${selectColumnsSql(rt)} FROM ${tableRefSql(rt)} WHERE ${refreshScoped.sql}`,
                refreshScoped.params,
              ),
            );
            const refreshedRow = refreshRes.rows[0];
            if (refreshedRow) {
              after = serializeRow(refreshedRow, rt);
            }
          }
          await hydrateRecordRelations({
            trx: exec,
            cache: this.cache,
            runtime: rt,
            record: after,
            companyId,
            authorizeRead: authorizeModel
              ? (targetId) => authorizeModel(targetId, "read")
              : undefined,
            user,
          });
          await insertRecordHistory(exec, {
            appId: rt.appId,
            modelId: rt.modelId,
            recordId: id,
            companyId: rt.scope === "company" ? companyId : null,
            action: "update",
            actorId: userId,
            changes: computeFieldDiff(rt.fields, before, after),
          });
          await enqueueMatchingWebhooks(exec, {
            appId: rt.appId,
            modelId: rt.modelId,
            appApiName: rt.appApiName,
            modelApiName: rt.modelApiName,
            event: "record.updated",
            recordId: id,
            companyId: rt.scope === "company" ? companyId : null,
            record: after,
            previous: before,
          });
          return user ? stripUnreadableRecord(user, rt, after) : after;
        };

        const updatedRecord = await withCompanyDbContext(
          {
            db: this.db,
            dataDb: this.dataDb,
            companyId: rt.scope === "company" ? companyId : null,
          },
          (trx) => runUpdate(trx),
        );
        if (this.onAutomationTrigger) {
          const changedFields =
            typeof body === "object" && body !== null && !Array.isArray(body)
              ? Object.keys(body as Record<string, unknown>)
              : [];
          await this.onAutomationTrigger({
            appId: rt.appId,
            modelId: rt.modelId,
            appApiName: rt.appApiName,
            modelApiName: rt.modelApiName,
            recordId: id,
            trigger: "on_update",
            record: updatedRecord as Record<string, unknown>,
            changedFields,
            companyId: rt.scope === "company" ? companyId : null,
            user: user ?? { id: userId, roles: [] },
            ...(automationMeta?.depth !== undefined ? { depth: automationMeta.depth } : {}),
            ...(automationMeta?.visited !== undefined ? { visited: automationMeta.visited } : {}),
          });
        }
        return updatedRecord;
      },
      this.logError,
    );
  }

  async archiveInTrx(
    exec: DbExecutor,
    rt: ModelRuntime,
    id: string,
    userId: string | null,
    companyId: string | null,
    ifMatch: Date | null,
    user?: AuthUser,
  ): Promise<DataRecord> {
    if (!rt.softDelete) {
      throw new DataError(
        "SOFT_DELETE_NOT_ENABLED",
        `Soft delete is not enabled for model "${rt.appApiName}.${rt.modelApiName}"`,
      );
    }
    let existCondSql = '"id" = $1';
    const existCondParams: unknown[] = [id];
    if (user) {
      const ruleCond = await compileRecordRuleCondition(
        exec,
        rt,
        user,
        "delete",
        companyId,
        existCondParams.length,
      );
      if (ruleCond) {
        existCondSql = `${existCondSql} AND (${ruleCond.sql})`;
        existCondParams.push(...ruleCond.params);
      }
    }
    const existScope = applyCompanyScope(rt, companyId, {
      sql: existCondSql,
      params: existCondParams,
    });
    const existRes = await exec.executeQuery<Record<string, unknown>>(
      CompiledQuery.raw(
        `SELECT ${selectColumnsSql(rt)} FROM ${tableRefSql(rt)} WHERE ${existScope.sql} FOR UPDATE`,
        existScope.params,
      ),
    );
    const row = existRes.rows[0];
    if (!row) {
      throw new DataError("RECORD_NOT_FOUND", `Record "${id}" not found`);
    }

    if (rt.ledgerConfig?.enabled) {
      const existingSerialized = serializeRow(row, rt);
      if (isRecordImmutableByLedgerConfig(rt.ledgerConfig, existingSerialized)) {
        throw new DataError(
          "RECORD_IMMUTABLE",
          "This record is immutable under the model ledger policy and cannot be archived",
        );
      }
      if (rt.ledgerConfig.dateField && rt.scope === "company" && companyId) {
        await assertLedgerFiscalOpen(
          exec,
          companyId,
          existingSerialized[rt.ledgerConfig.dateField],
          "archive",
        );
      }
    }

    for (const wf of rt.workflows) {
      const wfField = rt.fieldsByApiName.get(wf.fieldApiName);
      if (!wfField) continue;
      const currentState = String(
        FIELD_RUNTIME_REGISTRY[wfField.type].fromDb(row[wfField.physicalColumn], wfField) ?? "",
      );
      if (wf.lockedStates.includes(currentState)) {
        throw new DataError(
          "RECORD_STATE_LOCKED",
          `Record is in locked state "${currentState}" and cannot be archived`,
        );
      }
    }

    if (ifMatch !== null) {
      const matchScope = applyCompanyScope(rt, companyId, {
        sql: "\"id\" = $1 AND date_trunc('milliseconds', \"updated_at\") = date_trunc('milliseconds', $2::timestamptz)",
        params: [id, ifMatch.toISOString()],
      });
      const matchRes = await exec.executeQuery<{ id: string }>(
        CompiledQuery.raw(
          `SELECT "id" FROM ${tableRefSql(rt)} WHERE ${matchScope.sql}`,
          matchScope.params,
        ),
      );
      if (matchRes.rows.length === 0) {
        throw new DataError("RECORD_CHANGED", "Record was modified by another user");
      }
    }

    const existingArchive = await exec
      .selectFrom("_sys_record_archives")
      .select("record_id")
      .where("model_id", "=", rt.modelId)
      .where("record_id", "=", id)
      .executeTakeFirst();
    if (existingArchive) {
      throw new DataError("RECORD_ARCHIVED", `Record "${id}" is already archived`);
    }

    const insertedArchive = await exec
      .insertInto("_sys_record_archives")
      .values({
        model_id: rt.modelId,
        record_id: id,
        company_key: companyId ?? "__shared__",
        archived_by: userId,
      })
      .returning("archived_at")
      .executeTakeFirstOrThrow();

    await insertRecordHistory(exec, {
      appId: rt.appId,
      modelId: rt.modelId,
      recordId: id,
      companyId: rt.scope === "company" ? companyId : null,
      action: "archive",
      actorId: userId,
      changes: {},
    });

    const archived = serializeRow({ ...row, archived_at: insertedArchive.archived_at }, rt);
    await enqueueMatchingWebhooks(exec, {
      appId: rt.appId,
      modelId: rt.modelId,
      appApiName: rt.appApiName,
      modelApiName: rt.modelApiName,
      event: "record.archived",
      recordId: id,
      companyId: rt.scope === "company" ? companyId : null,
      record: archived,
    });
    return user ? stripUnreadableRecord(user, rt, archived) : archived;
  }

  async archiveRecord(
    appApiName: string,
    modelApiName: string,
    id: string,
    userId: string | null,
    preResolvedRuntime?: ModelRuntime,
    companyId: string | null = null,
    ifMatch: Date | null = null,
    user?: AuthUser,
  ): Promise<DataRecord> {
    assertValidUuid(id);
    const runtime = preResolvedRuntime ?? (await this.resolveRuntime(appApiName, modelApiName));

    return withRebuildRetry(
      this.db,
      this.cache,
      runtime,
      "delete",
      async (rt) => {
        if (!rt.softDelete) {
          throw new DataError(
            "SOFT_DELETE_NOT_ENABLED",
            `Soft delete is not enabled for model "${appApiName}.${modelApiName}"`,
          );
        }
        const archivedRecord = await withCompanyDbContext(
          {
            db: this.db,
            dataDb: this.dataDb,
            companyId: rt.scope === "company" ? companyId : null,
          },
          (trx) => this.archiveInTrx(trx, rt, id, userId, companyId, ifMatch, user),
        );
        if (this.onAutomationTrigger) {
          await this.onAutomationTrigger({
            appId: rt.appId,
            modelId: rt.modelId,
            appApiName: rt.appApiName,
            modelApiName: rt.modelApiName,
            recordId: id,
            trigger: "on_archive_or_delete",
            record: archivedRecord as Record<string, unknown>,
            companyId: rt.scope === "company" ? companyId : null,
            user: user ?? { id: userId ?? "system", roles: [] },
          });
        }
        return archivedRecord;
      },
      this.logError,
    );
  }

  async restoreRecord(
    appApiName: string,
    modelApiName: string,
    id: string,
    userId: string | null,
    preResolvedRuntime?: ModelRuntime,
    companyId: string | null = null,
    ifMatch: Date | null = null,
    user?: AuthUser,
  ): Promise<DataRecord> {
    assertValidUuid(id);
    const runtime = preResolvedRuntime ?? (await this.resolveRuntime(appApiName, modelApiName));

    return withRebuildRetry(
      this.db,
      this.cache,
      runtime,
      "update",
      async (rt) => {
        if (!rt.softDelete) {
          throw new DataError(
            "SOFT_DELETE_NOT_ENABLED",
            `Soft delete is not enabled for model "${appApiName}.${modelApiName}"`,
          );
        }

        return withCompanyDbContext(
          {
            db: this.db,
            dataDb: this.dataDb,
            companyId: rt.scope === "company" ? companyId : null,
          },
          (trx) => this.restoreInTrx(trx, rt, id, userId, companyId, ifMatch, user),
        );
      },
      this.logError,
    );
  }

  async restoreInTrx(
    exec: DbExecutor,
    rt: ModelRuntime,
    id: string,
    userId: string | null,
    companyId: string | null,
    ifMatch: Date | null,
    user?: AuthUser,
  ): Promise<DataRecord> {
    if (!rt.softDelete) {
      throw new DataError(
        "SOFT_DELETE_NOT_ENABLED",
        `Soft delete is not enabled for model "${rt.appApiName}.${rt.modelApiName}"`,
      );
    }
    let existCondSql = '"id" = $1';
    const existCondParams: unknown[] = [id];
    if (user) {
      const ruleCond = await compileRecordRuleCondition(
        exec,
        rt,
        user,
        "update",
        companyId,
        existCondParams.length,
      );
      if (ruleCond) {
        existCondSql = `${existCondSql} AND (${ruleCond.sql})`;
        existCondParams.push(...ruleCond.params);
      }
    }
    const existScope = applyCompanyScope(rt, companyId, {
      sql: existCondSql,
      params: existCondParams,
    });
    const existRes = await exec.executeQuery<Record<string, unknown>>(
      CompiledQuery.raw(
        `SELECT ${selectColumnsSql(rt)} FROM ${tableRefSql(rt)} WHERE ${existScope.sql} FOR UPDATE`,
        existScope.params,
      ),
    );
    const row = existRes.rows[0];
    if (!row) {
      throw new DataError("RECORD_NOT_FOUND", `Record "${id}" not found`);
    }

    if (ifMatch !== null) {
      const matchScope = applyCompanyScope(rt, companyId, {
        sql: "\"id\" = $1 AND date_trunc('milliseconds', \"updated_at\") = date_trunc('milliseconds', $2::timestamptz)",
        params: [id, ifMatch.toISOString()],
      });
      const matchRes = await exec.executeQuery<{ id: string }>(
        CompiledQuery.raw(
          `SELECT "id" FROM ${tableRefSql(rt)} WHERE ${matchScope.sql}`,
          matchScope.params,
        ),
      );
      if (matchRes.rows.length === 0) {
        throw new DataError("RECORD_CHANGED", "Record was modified by another user");
      }
    }

    const deletedArchive = await exec
      .deleteFrom("_sys_record_archives")
      .where("model_id", "=", rt.modelId)
      .where("record_id", "=", id)
      .returning("record_id")
      .executeTakeFirst();
    if (!deletedArchive) {
      throw new DataError("RECORD_NOT_ARCHIVED", `Record "${id}" is not archived`);
    }

    await insertRecordHistory(exec, {
      appId: rt.appId,
      modelId: rt.modelId,
      recordId: id,
      companyId: rt.scope === "company" ? companyId : null,
      action: "restore",
      actorId: userId,
      changes: {},
    });

    const restored = serializeRow({ ...row, archived_at: null }, rt);
    await enqueueMatchingWebhooks(exec, {
      appId: rt.appId,
      modelId: rt.modelId,
      appApiName: rt.appApiName,
      modelApiName: rt.modelApiName,
      event: "record.restored",
      recordId: id,
      companyId: rt.scope === "company" ? companyId : null,
      record: restored,
    });
    return user ? stripUnreadableRecord(user, rt, restored) : restored;
  }

  async deleteRecord(
    appApiName: string,
    modelApiName: string,
    id: string,
    preResolvedRuntime?: ModelRuntime,
    companyId: string | null = null,
    ifMatch: Date | null = null,
    userId: string | null = null,
    user?: AuthUser,
  ): Promise<void> {
    assertValidUuid(id);
    const runtime = preResolvedRuntime ?? (await this.resolveRuntime(appApiName, modelApiName));

    await withRebuildRetry(
      this.db,
      this.cache,
      runtime,
      "delete",
      async (rt) => {
        const runDelete = async (exec: DbExecutor): Promise<void> => {
          if (rt.softDelete) {
            await this.archiveInTrx(exec, rt, id, userId, companyId, ifMatch, user);
            return;
          }

          const deleteRuleCond = user
            ? await compileRecordRuleCondition(exec, rt, user, "delete", companyId, 1)
            : null;

          const wfFields = rt.workflows
            .map((wf) => ({ wf, wfField: rt.fieldsByApiName.get(wf.fieldApiName) }))
            .filter(
              (
                entry,
              ): entry is {
                wf: (typeof rt.workflows)[number];
                wfField: NonNullable<typeof entry.wfField>;
              } => Boolean(entry.wfField),
            );

          if (wfFields.length > 0 || rt.ledgerConfig?.enabled) {
            let lockCondSql = '"id" = $1';
            const lockCondParams: unknown[] = [id];
            if (deleteRuleCond) {
              lockCondSql = `${lockCondSql} AND (${deleteRuleCond.sql})`;
              lockCondParams.push(...deleteRuleCond.params);
            }
            const lockScope = applyCompanyScope(rt, companyId, {
              sql: lockCondSql,
              params: lockCondParams,
            });
            const selectCols = rt.ledgerConfig?.enabled
              ? selectColumnsSql(rt)
              : wfFields.map(({ wfField }) => `"${wfField.physicalColumn}"`).join(", ");
            const lockRes = await exec.executeQuery<Record<string, unknown>>(
              CompiledQuery.raw(
                `SELECT ${selectCols} FROM ${tableRefSql(rt)} WHERE ${lockScope.sql} FOR UPDATE`,
                lockScope.params,
              ),
            );
            const lockRow = lockRes.rows[0];
            if (lockRow) {
              if (rt.ledgerConfig?.enabled) {
                const existingSerialized = serializeRow(lockRow, rt);
                if (isRecordImmutableByLedgerConfig(rt.ledgerConfig, existingSerialized)) {
                  throw new DataError(
                    "RECORD_IMMUTABLE",
                    "This record is immutable under the model ledger policy and cannot be deleted",
                  );
                }
                if (rt.ledgerConfig.dateField && rt.scope === "company" && companyId) {
                  await assertLedgerFiscalOpen(
                    exec,
                    companyId,
                    existingSerialized[rt.ledgerConfig.dateField],
                    "delete",
                  );
                }
              }
              for (const { wf, wfField } of wfFields) {
                const currentState = String(
                  FIELD_RUNTIME_REGISTRY[wfField.type].fromDb(
                    lockRow[wfField.physicalColumn],
                    wfField,
                  ) ?? "",
                );
                if (wf.lockedStates.includes(currentState)) {
                  throw new DataError(
                    "RECORD_STATE_LOCKED",
                    `Record is in locked state "${currentState}" and cannot be deleted`,
                  );
                }
              }
            }
          }

          const params: unknown[] = [id];
          let whereCondition = '"id" = $1';
          if (ifMatch !== null) {
            params.push(ifMatch.toISOString());
            whereCondition = `${whereCondition} AND date_trunc('milliseconds', "updated_at") = date_trunc('milliseconds', $2::timestamptz)`;
          }
          if (user) {
            const ruleCond = await compileRecordRuleCondition(
              exec,
              rt,
              user,
              "delete",
              companyId,
              params.length,
            );
            if (ruleCond) {
              whereCondition = `${whereCondition} AND (${ruleCond.sql})`;
              params.push(...ruleCond.params);
            }
          }

          const scoped = applyCompanyScope(rt, companyId, {
            sql: whereCondition,
            params,
          });
          const sqlText = `DELETE FROM ${tableRefSql(rt)} WHERE ${scoped.sql} RETURNING "id"`;
          const result = await exec.executeQuery<{ id: string }>(
            CompiledQuery.raw(sqlText, scoped.params),
          );
          if (result.rows.length === 0) {
            if (ifMatch !== null) {
              let existCondSql = '"id" = $1';
              const existCondParams: unknown[] = [id];
              if (deleteRuleCond) {
                existCondSql = `${existCondSql} AND (${deleteRuleCond.sql})`;
                existCondParams.push(...deleteRuleCond.params);
              }
              const existScope = applyCompanyScope(rt, companyId, {
                sql: existCondSql,
                params: existCondParams,
              });
              const existRes = await exec.executeQuery<{ id: string }>(
                CompiledQuery.raw(
                  `SELECT "id" FROM ${tableRefSql(rt)} WHERE ${existScope.sql}`,
                  existScope.params,
                ),
              );
              if (existRes.rows.length > 0) {
                throw new DataError("RECORD_CHANGED", "Record was modified by another user");
              }
            }
            throw new DataError("RECORD_NOT_FOUND", `Record "${id}" not found`);
          }

          await insertRecordHistory(exec, {
            appId: rt.appId,
            modelId: rt.modelId,
            recordId: id,
            companyId: rt.scope === "company" ? companyId : null,
            action: "delete",
            actorId: userId,
            changes: {},
          });
          await enqueueMatchingWebhooks(exec, {
            appId: rt.appId,
            modelId: rt.modelId,
            appApiName: rt.appApiName,
            modelApiName: rt.modelApiName,
            event: "record.deleted",
            recordId: id,
            companyId: rt.scope === "company" ? companyId : null,
            record: { id },
          });
        };

        await withCompanyDbContext(
          {
            db: this.db,
            dataDb: this.dataDb,
            companyId: rt.scope === "company" ? companyId : null,
          },
          (trx) => runDelete(trx),
        );
        if (this.onAutomationTrigger) {
          await this.onAutomationTrigger({
            appId: rt.appId,
            modelId: rt.modelId,
            appApiName: rt.appApiName,
            modelApiName: rt.modelApiName,
            recordId: id,
            trigger: "on_archive_or_delete",
            record: { id },
            companyId: rt.scope === "company" ? companyId : null,
            user: user ?? { id: userId ?? "system", roles: [] },
          });
        }
      },
      this.logError,
    );
  }

  async lockRecordForWorkflow(
    exec: DbExecutor,
    rt: ModelRuntime,
    id: string,
    companyId: string | null,
    ifMatch: Date | null,
  ): Promise<DataRecord> {
    assertValidUuid(id);
    const existScope = applyCompanyScope(rt, companyId, {
      sql: '"id" = $1',
      params: [id],
    });
    const existRes = await exec.executeQuery<Record<string, unknown>>(
      CompiledQuery.raw(
        `SELECT ${selectColumnsSql(rt)} FROM ${tableRefSql(rt)} WHERE ${existScope.sql} FOR UPDATE`,
        existScope.params,
      ),
    );
    const existingRow = existRes.rows[0];
    if (!existingRow) {
      throw new DataError("RECORD_NOT_FOUND", `Record "${id}" not found`);
    }

    if (ifMatch !== null) {
      const matchScope = applyCompanyScope(rt, companyId, {
        sql: "\"id\" = $1 AND date_trunc('milliseconds', \"updated_at\") = date_trunc('milliseconds', $2::timestamptz)",
        params: [id, ifMatch.toISOString()],
      });
      const matchRes = await exec.executeQuery<{ id: string }>(
        CompiledQuery.raw(
          `SELECT "id" FROM ${tableRefSql(rt)} WHERE ${matchScope.sql}`,
          matchScope.params,
        ),
      );
      if (matchRes.rows.length === 0) {
        throw new DataError("RECORD_CHANGED", "Record was modified by another user");
      }
    }

    if (rt.softDelete) {
      const archived = await exec
        .selectFrom("_sys_record_archives")
        .select("record_id")
        .where("model_id", "=", rt.modelId)
        .where("record_id", "=", id)
        .executeTakeFirst();
      if (archived) {
        throw new DataError(
          "RECORD_ARCHIVED",
          "Archived records cannot be transitioned; restore the record first",
        );
      }
    }

    return serializeRow(existingRow, rt);
  }

  async applyWorkflowStateUpdate(
    exec: DbExecutor,
    rt: ModelRuntime,
    id: string,
    wfField: RuntimeField,
    toState: string,
    userId: string,
    companyId: string | null,
    beforeRecord: DataRecord,
  ): Promise<DataRecord> {
    const updateParams: unknown[] = [userId, toState, id];
    const updateScope = applyCompanyScope(rt, companyId, {
      sql: '"id" = $3',
      params: updateParams,
    });
    const updateSql = `UPDATE ${tableRefSql(rt)} SET "updated_at" = greatest(now(), date_trunc('milliseconds', "updated_at") + interval '1 millisecond'), "updated_by" = $1, "${wfField.physicalColumn}" = $2 WHERE ${updateScope.sql} RETURNING ${selectColumnsSql(rt)}`;
    const updateRes = await exec.executeQuery<Record<string, unknown>>(
      CompiledQuery.raw(updateSql, updateScope.params),
    );
    const updatedRow = updateRes.rows[0];
    if (!updatedRow) {
      throw new DataError("RECORD_NOT_FOUND", `Record "${id}" not found`);
    }

    const afterRecord = serializeRow(updatedRow, rt);
    await insertRecordHistory(exec, {
      appId: rt.appId,
      modelId: rt.modelId,
      recordId: id,
      companyId: rt.scope === "company" ? companyId : null,
      action: "update",
      actorId: userId,
      changes: computeFieldDiff(rt.fields, beforeRecord, afterRecord),
    });

    return afterRecord;
  }
}
