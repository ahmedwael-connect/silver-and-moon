import {
  type DataRecord,
  evaluateModelFormulas,
  extractFormulaLineRefs,
  getFieldFormula,
  isFormulaField,
} from "@erp/shared";
import { CompiledQuery } from "kysely";
import type { DbExecutor } from "../metadata/repository.js";
import { DataError } from "./errors.js";
import { FIELD_RUNTIME_REGISTRY } from "./field-runtime.js";
import {
  isPhysicalField,
  type ModelRuntime,
  type ModelRuntimeCache,
  type RuntimeField,
} from "./runtime.js";
import { applyCompanyScope } from "./scope.js";
import { selectColumnsSql, serializeRow, tableRefSql } from "./service.js";

export const MAX_DEPENDS_CASCADE_DEPTH = 2;

export type DraftLinesMap = Record<string, Record<string, unknown>[]>;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Strips `_draftLines` from a create payload so it does not trigger UNKNOWN_FIELD
 * validation, and validates its structure as `{ [o2mFieldApiName]: Record<string, unknown>[] }`.
 */
export function extractDraftLinesFromBody(body: unknown): {
  cleanBody: unknown;
  draftLines: DraftLinesMap | null;
} {
  if (!isPlainObject(body) || !Object.prototype.hasOwnProperty.call(body, "_draftLines")) {
    return { cleanBody: body, draftLines: null };
  }

  const rawDraft = body._draftLines;
  const draftFieldNames = isPlainObject(rawDraft)
    ? new Set(Object.keys(rawDraft))
    : new Set<string>();
  const cleanBody: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(body)) {
    if (key !== "_draftLines" && !draftFieldNames.has(key)) {
      cleanBody[key] = val;
    }
  }

  if (rawDraft === null || rawDraft === undefined) {
    return { cleanBody, draftLines: null };
  }

  if (!isPlainObject(rawDraft)) {
    throw new DataError(
      "VALIDATION_FAILED",
      "_draftLines must be an object mapping one_to_many field names to arrays of child records",
    );
  }

  const draftLines: DraftLinesMap = {};
  for (const [fieldName, rows] of Object.entries(rawDraft)) {
    if (!Array.isArray(rows)) {
      throw new DataError(
        "VALIDATION_FAILED",
        `_draftLines["${fieldName}"] must be an array of child records`,
      );
    }
    const parsedRows: Record<string, unknown>[] = [];
    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      if (!isPlainObject(row)) {
        throw new DataError(
          "VALIDATION_FAILED",
          `_draftLines["${fieldName}"][${i}] must be a record object`,
        );
      }
      parsedRows.push(row);
    }
    if (parsedRows.length > 0) {
      draftLines[fieldName] = parsedRows;
    }
  }

  return {
    cleanBody,
    draftLines: Object.keys(draftLines).length > 0 ? draftLines : null,
  };
}

/**
 * Returns the list of active `one_to_many` field names referenced by any rollup
 * formula on the given model.
 */
export function getReferencedRollupO2mFields(runtime: ModelRuntime): string[] {
  const o2mSet = new Set<string>();
  for (const field of runtime.fields) {
    if (!isFormulaField(field)) continue;
    const formula = getFieldFormula(field);
    if (!formula) continue;
    try {
      const refs = extractFormulaLineRefs(formula);
      for (const ref of refs) {
        o2mSet.add(ref.o2mField);
      }
    } catch {
      // Ignore unparseable formulas; metadata validation catches those on write.
    }
  }
  return [...o2mSet];
}

export function hasRollupFormulas(runtime: ModelRuntime): boolean {
  return getReferencedRollupO2mFields(runtime).length > 0;
}

/**
 * Loads active child lines for each requested `one_to_many` field on a parent record,
 * respecting company scoping and soft-delete filtering.
 */
export async function loadLinesByO2mField(
  trx: DbExecutor,
  cache: ModelRuntimeCache,
  parentRuntime: ModelRuntime,
  parentId: string,
  companyId: string | null,
  o2mFieldNames: readonly string[],
): Promise<Record<string, Record<string, unknown>[]>> {
  const result: Record<string, Record<string, unknown>[]> = {};

  for (const o2mFieldName of o2mFieldNames) {
    const o2mField = parentRuntime.fields.find(
      (f) => f.apiName === o2mFieldName && f.type === "one_to_many",
    );
    const relation = o2mField?.relation;
    if (!relation?.targetModelId || !relation.inverseFieldId) {
      result[o2mFieldName] = [];
      continue;
    }

    const targetRuntime = await cache.getById(trx, relation.targetModelId);
    if (!targetRuntime) {
      result[o2mFieldName] = [];
      continue;
    }

    const inverseField = targetRuntime.fields.find((f) => f.id === relation.inverseFieldId);
    if (!inverseField || !isPhysicalField(inverseField)) {
      result[o2mFieldName] = [];
      continue;
    }

    let whereSql = `"${inverseField.physicalColumn}" = $1`;
    const baseParams: unknown[] = [parentId];
    if (targetRuntime.softDelete) {
      baseParams.push(targetRuntime.modelId);
      whereSql += ` AND NOT EXISTS (SELECT 1 FROM "_sys_record_archives" _ra WHERE _ra."model_id" = $${baseParams.length} AND _ra."record_id" = "id")`;
    }
    const scoped = applyCompanyScope(targetRuntime, companyId, {
      sql: whereSql,
      params: baseParams,
    });
    const cols = selectColumnsSql(targetRuntime);
    const querySql = `SELECT ${cols} FROM ${tableRefSql(targetRuntime)} WHERE ${scoped.sql} ORDER BY "created_at" ASC, "id" ASC`;
    const res = await trx.executeQuery<Record<string, unknown>>(
      CompiledQuery.raw(querySql, scoped.params),
    );
    result[o2mFieldName] = res.rows.map((row) => serializeRow(row, targetRuntime));
  }

  return result;
}

function valuesDiffer(a: unknown, b: unknown): boolean {
  if (a === b) return false;
  if (a === null || a === undefined) return b !== null && b !== undefined;
  if (b === null || b === undefined) return true;
  return String(a) !== String(b);
}

/**
 * Recomputes all formula fields on a parent record using its current child lines
 * in-transaction. Persists only changed formula columns and returns the updated
 * record along with the list of formula field names that changed.
 */
export async function recomputeParentRollupsInTrx(params: {
  trx: DbExecutor;
  cache: ModelRuntimeCache;
  parentRuntime: ModelRuntime;
  parentId: string;
  companyId: string | null;
  actorId: string;
}): Promise<{ updatedRecord: DataRecord; changedFields: string[] } | null> {
  const { trx, cache, parentRuntime, parentId, companyId, actorId } = params;
  const o2mFieldNames = getReferencedRollupO2mFields(parentRuntime);
  if (o2mFieldNames.length === 0) {
    return null;
  }

  const scoped = applyCompanyScope(parentRuntime, companyId, {
    sql: `"id" = $1`,
    params: [parentId],
  });
  const cols = selectColumnsSql(parentRuntime);
  const selectSql = `SELECT ${cols} FROM ${tableRefSql(parentRuntime)} WHERE ${scoped.sql}`;
  const selectRes = await trx.executeQuery<Record<string, unknown>>(
    CompiledQuery.raw(selectSql, scoped.params),
  );
  const currentRow = selectRes.rows[0];
  if (!currentRow) {
    return null;
  }

  const currentRecord = serializeRow(currentRow, parentRuntime);
  const linesByField = await loadLinesByO2mField(
    trx,
    cache,
    parentRuntime,
    parentId,
    companyId,
    o2mFieldNames,
  );

  const computed = evaluateModelFormulas(parentRuntime.fields, currentRecord, { linesByField });

  const changedFields: string[] = [];
  const setClauses: string[] = [];
  const updateParams: unknown[] = [];

  for (const field of parentRuntime.fields) {
    if (!isPhysicalField(field) || !isFormulaField(field)) continue;
    const prevVal = currentRecord[field.apiName];
    const nextVal = computed[field.apiName];
    if (!valuesDiffer(prevVal, nextVal)) continue;

    changedFields.push(field.apiName);
    const dbVal = FIELD_RUNTIME_REGISTRY[field.type].toDb(nextVal, field);
    updateParams.push(dbVal);
    setClauses.push(`"${field.physicalColumn}" = $${updateParams.length}`);
  }

  if (setClauses.length === 0) {
    return { updatedRecord: currentRecord, changedFields: [] };
  }

  updateParams.push(actorId);
  setClauses.push(`"updated_by" = $${updateParams.length}`);
  setClauses.push(`"updated_at" = NOW()`);

  const idPlaceholder = updateParams.length + 1;
  const whereParams = [parentId];
  let whereSql = `"id" = $${idPlaceholder}`;
  if (parentRuntime.scope === "company") {
    const companyPlaceholder = updateParams.length + 2;
    whereSql += ` AND "company_id" = $${companyPlaceholder}`;
    whereParams.push(companyId ?? "");
  }

  const updateSql = `UPDATE ${tableRefSql(parentRuntime)} SET ${setClauses.join(", ")} WHERE ${whereSql} RETURNING ${cols}`;
  const updateRes = await trx.executeQuery<Record<string, unknown>>(
    CompiledQuery.raw(updateSql, [...updateParams, ...whereParams]),
  );
  const updatedRow = updateRes.rows[0];
  if (!updatedRow) {
    return null;
  }

  return {
    updatedRecord: serializeRow(updatedRow, parentRuntime),
    changedFields,
  };
}

export interface AffectedParentTarget {
  parentRuntime: ModelRuntime;
  parentId: string;
  o2mFieldApiName: string;
}

/**
 * Given a child model runtime and a set of child record states (e.g. previous and/or current),
 * finds all unique parent records referenced via `many_to_one` fields along with the
 * corresponding `one_to_many` field apiName on the parent model (if any).
 */
export async function findAffectedParents(
  trx: DbExecutor,
  cache: ModelRuntimeCache,
  childRuntime: ModelRuntime,
  records: ReadonlyArray<Record<string, unknown> | null | undefined>,
): Promise<AffectedParentTarget[]> {
  const m2oFields: RuntimeField[] = childRuntime.fields.filter(
    (f) => f.type === "many_to_one" && f.relation?.targetModelId,
  );
  if (m2oFields.length === 0) {
    return [];
  }

  const seen = new Set<string>();
  const targets: AffectedParentTarget[] = [];

  for (const field of m2oFields) {
    const targetModelId = field.relation?.targetModelId;
    if (!targetModelId) continue;

    let parentRuntime: ModelRuntime | null | undefined;
    for (const rec of records) {
      if (!rec) continue;
      const rawId = rec[field.apiName];
      const parentId =
        typeof rawId === "string" && rawId.trim().length > 0
          ? rawId.trim()
          : isPlainObject(rawId) && typeof rawId.id === "string"
            ? rawId.id.trim()
            : null;
      if (!parentId) continue;

      if (parentRuntime === undefined) {
        parentRuntime = await cache.getById(trx, targetModelId);
      }
      if (!parentRuntime) break;

      const matchingO2m = parentRuntime.fields.find(
        (pf) =>
          pf.type === "one_to_many" &&
          pf.relation?.targetModelId === childRuntime.modelId &&
          (pf.relation.inverseFieldId === field.id || !pf.relation.inverseFieldId),
      );
      if (!matchingO2m) continue;

      const key = `${parentRuntime.modelId}:${matchingO2m.apiName}:${parentId}`;
      if (seen.has(key)) continue;
      seen.add(key);

      targets.push({
        parentRuntime,
        parentId,
        o2mFieldApiName: matchingO2m.apiName,
      });
    }
  }

  return targets;
}

/**
 * Checks whether a script's `watchFields` (`@depends`) array matches a change on
 * `<o2mFieldApiName>.<changedChildField>` or `<o2mFieldApiName>.*`.
 */
export function watchFieldsMatchChildChange(
  watchFields: readonly string[] | null | undefined,
  o2mFieldApiName: string,
  changedChildFields: readonly string[],
): boolean {
  if (!watchFields || watchFields.length === 0) {
    return false;
  }
  const wildcard = `${o2mFieldApiName}.*`;
  if (watchFields.includes(wildcard)) {
    return true;
  }
  if (changedChildFields.includes("*")) {
    const prefix = `${o2mFieldApiName}.`;
    return watchFields.some((wf) => wf.startsWith(prefix));
  }
  for (const field of changedChildFields) {
    if (watchFields.includes(`${o2mFieldApiName}.${field}`)) {
      return true;
    }
  }
  return false;
}
