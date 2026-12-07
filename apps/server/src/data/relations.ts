import type { DataRecord } from "@erp/shared";
import { CompiledQuery } from "kysely";
import type { DbExecutor } from "../metadata/repository.js";
import { physicalJunctionTableName } from "../metadata/ids.js";
import { DataError } from "./errors.js";
import {
  isPhysicalField,
  type ModelRuntime,
  type ModelRuntimeCache,
  type RuntimeField,
} from "./runtime.js";
import { applyCompanyScope } from "./scope.js";
import { selectColumnsSql, serializeRow, tableRefSql } from "./service.js";

export const MAX_HYDRATED_CHILDREN = 200;

export interface ManyToManyItem {
  id: string;
  label: string;
}

export interface RelationActorContext {
  userId: string;
  authorizeModel?: (
    modelId: string,
    action: "read" | "create" | "update" | "delete",
  ) => Promise<void>;
  createChild?: (params: {
    appApiName: string;
    modelApiName: string;
    body: unknown;
    trx: DbExecutor;
  }) => Promise<DataRecord>;
  updateChild?: (params: {
    appApiName: string;
    modelApiName: string;
    id: string;
    body: unknown;
    trx: DbExecutor;
  }) => Promise<DataRecord>;
  deleteChild?: (params: {
    appApiName: string;
    modelApiName: string;
    id: string;
    trx: DbExecutor;
  }) => Promise<void>;
}

interface OneToManyMutation {
  create?: Record<string, unknown>[];
  update?: Array<{ id: string; data: Record<string, unknown> }>;
  delete?: string[];
}

function getDisplayFieldColumn(
  runtime: ModelRuntime,
): { apiName: string; physicalColumn: string } | null {
  if (runtime.displayFieldId) {
    const df = runtime.fieldsById.get(runtime.displayFieldId);
    if (df && isPhysicalField(df)) {
      return { apiName: df.apiName, physicalColumn: df.physicalColumn };
    }
  }
  const firstText = runtime.fields.find((f) => f.type === "text" && isPhysicalField(f));
  if (firstText) {
    return { apiName: firstText.apiName, physicalColumn: firstText.physicalColumn };
  }
  return null;
}

function extractDisplayLabel(row: Record<string, unknown>, runtime: ModelRuntime): string {
  const df = getDisplayFieldColumn(runtime);
  if (df) {
    const val = row[df.physicalColumn];
    if (val !== null && val !== undefined && String(val).trim().length > 0) {
      return String(val);
    }
  }
  return String(row.id);
}

export async function applyRelationMutations(params: {
  trx: DbExecutor;
  cache: ModelRuntimeCache;
  runtime: ModelRuntime;
  parentId: string;
  rawBody: unknown;
  companyId: string | null;
  actor?: RelationActorContext;
}): Promise<void> {
  const { trx, cache, runtime, parentId, rawBody, companyId, actor } = params;
  if (typeof rawBody !== "object" || rawBody === null || Array.isArray(rawBody)) {
    return;
  }
  const body = rawBody as Record<string, unknown>;

  for (const field of runtime.fields) {
    if (isPhysicalField(field)) continue;
    if (!(field.apiName in body)) continue;
    const rawVal = body[field.apiName];
    if (rawVal === undefined || rawVal === null) continue;
    if (!field.relation) continue;

    if (field.type === "one_to_many") {
      await applyOneToManyMutation({
        trx,
        cache,
        parentRuntime: runtime,
        field,
        parentId,
        mutation: rawVal as OneToManyMutation,
        companyId,
        actor,
      });
    } else if (field.type === "many_to_many") {
      await applyManyToManyMutation({
        trx,
        cache,
        parentRuntime: runtime,
        field,
        parentId,
        targetIds: rawVal as string[],
        companyId,
        actor,
      });
    }
  }
}

async function applyOneToManyMutation(params: {
  trx: DbExecutor;
  cache: ModelRuntimeCache;
  parentRuntime: ModelRuntime;
  field: RuntimeField;
  parentId: string;
  mutation: OneToManyMutation;
  companyId: string | null;
  actor?: RelationActorContext;
}): Promise<void> {
  const { trx, cache, field, parentId, mutation, companyId, actor } = params;
  if (!field.relation || !field.relation.inverseFieldId) {
    throw new DataError(
      "INTERNAL_ERROR",
      `one_to_many field "${field.apiName}" is missing inverseFieldId`,
    );
  }

  const childRuntime = await cache.getById(trx, field.relation.targetModelId);
  if (!childRuntime) {
    throw new DataError("MODEL_NOT_FOUND", `Target model for "${field.apiName}" not found`);
  }
  const inverseField = childRuntime.fieldsById.get(field.relation.inverseFieldId);
  if (!inverseField || !isPhysicalField(inverseField)) {
    throw new DataError("INTERNAL_ERROR", `Inverse field for "${field.apiName}" not found`);
  }

  const creates = mutation.create ?? [];
  const updates = mutation.update ?? [];
  const deletes = mutation.delete ?? [];

  if (creates.length > 0 && actor?.authorizeModel) {
    await actor.authorizeModel(childRuntime.modelId, "create");
  }
  if (updates.length > 0 && actor?.authorizeModel) {
    await actor.authorizeModel(childRuntime.modelId, "update");
  }
  if (deletes.length > 0 && actor?.authorizeModel) {
    await actor.authorizeModel(childRuntime.modelId, "delete");
  }

  // Delete first, then update, then create
  for (const childId of deletes) {
    const checkScope = applyCompanyScope(childRuntime, companyId, {
      sql: `"id" = $1 AND "${inverseField.physicalColumn}" = $2`,
      params: [childId, parentId],
    });
    const existRes = await trx.executeQuery<{ id: string }>(
      CompiledQuery.raw(
        `SELECT "id" FROM ${tableRefSql(childRuntime)} WHERE ${checkScope.sql}`,
        checkScope.params,
      ),
    );
    if (!existRes.rows[0]) {
      throw new DataError("RECORD_NOT_FOUND", `Child record "${childId}" not found`);
    }
    if (actor?.deleteChild) {
      await actor.deleteChild({
        appApiName: childRuntime.appApiName,
        modelApiName: childRuntime.modelApiName,
        id: childId,
        trx,
      });
    } else {
      const { RecordService } = await import("./service.js");
      await new RecordService(trx, cache).deleteRecord(
        childRuntime.appApiName,
        childRuntime.modelApiName,
        childId,
        childRuntime,
        companyId,
        null,
        actor?.userId ?? "system",
      );
    }
  }

  for (const upd of updates) {
    const checkScope = applyCompanyScope(childRuntime, companyId, {
      sql: `"id" = $1 AND "${inverseField.physicalColumn}" = $2`,
      params: [upd.id, parentId],
    });
    const existRes = await trx.executeQuery<{ id: string }>(
      CompiledQuery.raw(
        `SELECT "id" FROM ${tableRefSql(childRuntime)} WHERE ${checkScope.sql}`,
        checkScope.params,
      ),
    );
    if (!existRes.rows[0]) {
      throw new DataError("RECORD_NOT_FOUND", `Child record "${upd.id}" not found`);
    }
    const patchBody = Object.fromEntries(
      Object.entries(upd.data).filter(([k]) => k !== inverseField.apiName),
    );
    if (Object.keys(patchBody).length === 0) continue;

    if (actor?.updateChild) {
      await actor.updateChild({
        appApiName: childRuntime.appApiName,
        modelApiName: childRuntime.modelApiName,
        id: upd.id,
        body: patchBody,
        trx,
      });
    } else {
      const { RecordService } = await import("./service.js");
      await new RecordService(trx, cache).updateRecord(
        childRuntime.appApiName,
        childRuntime.modelApiName,
        upd.id,
        patchBody,
        actor?.userId ?? "system",
        childRuntime,
        companyId,
      );
    }
  }

  for (const item of creates) {
    const childBody = {
      ...item,
      [inverseField.apiName]: parentId,
    };
    if (actor?.createChild) {
      await actor.createChild({
        appApiName: childRuntime.appApiName,
        modelApiName: childRuntime.modelApiName,
        body: childBody,
        trx,
      });
    } else {
      const { RecordService } = await import("./service.js");
      await new RecordService(trx, cache).createRecord(
        childRuntime.appApiName,
        childRuntime.modelApiName,
        childBody,
        actor?.userId ?? "system",
        childRuntime,
        companyId,
      );
    }
  }
}

async function applyManyToManyMutation(params: {
  trx: DbExecutor;
  cache: ModelRuntimeCache;
  parentRuntime: ModelRuntime;
  field: RuntimeField;
  parentId: string;
  targetIds: string[];
  companyId: string | null;
  actor?: RelationActorContext;
}): Promise<void> {
  const { trx, cache, parentRuntime, field, parentId, targetIds, companyId, actor } = params;
  if (!field.relation) return;

  const targetRuntime = await cache.getById(trx, field.relation.targetModelId);
  if (!targetRuntime) {
    throw new DataError("MODEL_NOT_FOUND", `Target model for "${field.apiName}" not found`);
  }

  if (actor?.authorizeModel) {
    await actor.authorizeModel(targetRuntime.modelId, "read");
  }

  const deduped = Array.from(new Set(targetIds));
  if (deduped.length > 0) {
    const targetScope = applyCompanyScope(targetRuntime, companyId, {
      sql: '"id" = ANY($1::uuid[])',
      params: [deduped],
    });
    const foundRes = await trx.executeQuery<{ id: string }>(
      CompiledQuery.raw(
        `SELECT "id" FROM ${tableRefSql(targetRuntime)} WHERE ${targetScope.sql}`,
        targetScope.params,
      ),
    );
    if (foundRes.rows.length !== deduped.length) {
      throw new DataError(
        "RECORD_NOT_FOUND",
        `One or more target records in "${field.apiName}" were not found`,
      );
    }
  }

  const junctionRef = `"${parentRuntime.physicalSchema}"."${physicalJunctionTableName(field.id)}"`;
  if (parentRuntime.scope === "company") {
    await trx.executeQuery(
      CompiledQuery.raw(`DELETE FROM ${junctionRef} WHERE "company_id" = $1 AND "source_id" = $2`, [
        companyId,
        parentId,
      ]),
    );
    for (const targetId of deduped) {
      await trx.executeQuery(
        CompiledQuery.raw(
          `INSERT INTO ${junctionRef} ("company_id", "source_id", "target_id") VALUES ($1, $2, $3)`,
          [companyId, parentId, targetId],
        ),
      );
    }
  } else {
    await trx.executeQuery(
      CompiledQuery.raw(`DELETE FROM ${junctionRef} WHERE "source_id" = $1`, [parentId]),
    );
    for (const targetId of deduped) {
      await trx.executeQuery(
        CompiledQuery.raw(`INSERT INTO ${junctionRef} ("source_id", "target_id") VALUES ($1, $2)`, [
          parentId,
          targetId,
        ]),
      );
    }
  }
}

async function canReadModel(
  modelId: string,
  authorizeRead?: (targetModelId: string) => Promise<void>,
): Promise<boolean> {
  if (!authorizeRead) return true;
  try {
    await authorizeRead(modelId);
    return true;
  } catch {
    return false;
  }
}

export async function hydrateRecordRelations(params: {
  trx: DbExecutor;
  cache: ModelRuntimeCache;
  runtime: ModelRuntime;
  record: DataRecord;
  companyId: string | null;
  authorizeRead?: (targetModelId: string) => Promise<void>;
  selectedFields?: Set<string> | null;
}): Promise<void> {
  const { trx, cache, runtime, record, companyId, authorizeRead, selectedFields } = params;

  for (const field of runtime.fields) {
    if (isPhysicalField(field)) continue;
    if (selectedFields && !selectedFields.has(field.apiName)) continue;
    if (!field.relation) continue;

    const readable = await canReadModel(field.relation.targetModelId, authorizeRead);
    if (!readable) {
      continue;
    }

    if (field.type === "one_to_many" && field.relation.inverseFieldId) {
      const childRuntime = await cache.getById(trx, field.relation.targetModelId);
      if (!childRuntime) continue;
      const inverseField = childRuntime.fieldsById.get(field.relation.inverseFieldId);
      if (!inverseField || !isPhysicalField(inverseField)) continue;

      let condSql = `"${inverseField.physicalColumn}" = $1`;
      const condParams: unknown[] = [record.id];
      if (childRuntime.softDelete) {
        condParams.push(childRuntime.modelId);
        condSql += ` AND NOT EXISTS (SELECT 1 FROM "_sys_record_archives" _ra WHERE _ra."model_id" = $${condParams.length} AND _ra."record_id" = "id")`;
      }
      const scoped = applyCompanyScope(childRuntime, companyId, {
        sql: condSql,
        params: condParams,
      });
      const res = await trx.executeQuery<Record<string, unknown>>(
        CompiledQuery.raw(
          `SELECT ${selectColumnsSql(childRuntime)} FROM ${tableRefSql(childRuntime)} WHERE ${scoped.sql} ORDER BY "created_at" ASC, "id" ASC LIMIT ${MAX_HYDRATED_CHILDREN}`,
          scoped.params,
        ),
      );
      const children = res.rows.map((r) => serializeRow(r, childRuntime));

      // Expand many_to_one labels on child rows
      if (children.length > 0) {
        await attachChildRelationLabels(
          trx,
          cache,
          childRuntime,
          children,
          companyId,
          authorizeRead,
        );
      }

      record[field.apiName] = children;
    } else if (field.type === "many_to_many") {
      const targetRuntime = await cache.getById(trx, field.relation.targetModelId);
      if (!targetRuntime) continue;

      const items = await fetchManyToManyItemsBatch(
        trx,
        runtime,
        field,
        targetRuntime,
        [record.id],
        companyId,
      );
      record[field.apiName] = items.get(record.id) ?? [];
    }
  }
}

async function attachChildRelationLabels(
  trx: DbExecutor,
  cache: ModelRuntimeCache,
  childRuntime: ModelRuntime,
  children: DataRecord[],
  companyId: string | null,
  authorizeRead?: (targetModelId: string) => Promise<void>,
): Promise<void> {
  const m2oFields = childRuntime.fields.filter(
    (f) => f.type === "many_to_one" && f.relation !== undefined,
  );
  if (m2oFields.length === 0) return;

  const labelsByRow = new Map<string, Record<string, string>>();
  for (const child of children) {
    labelsByRow.set(child.id, {});
  }

  for (const m2o of m2oFields) {
    if (!m2o.relation) continue;
    const readable = await canReadModel(m2o.relation.targetModelId, authorizeRead);
    if (!readable) continue;

    const targetRt = await cache.getById(trx, m2o.relation.targetModelId);
    if (!targetRt) continue;

    const ids = Array.from(
      new Set(
        children
          .map((c) => c[m2o.apiName])
          .filter((v): v is string => typeof v === "string" && v.length > 0),
      ),
    );
    if (ids.length === 0) continue;

    const df = getDisplayFieldColumn(targetRt);
    const selectExpr = df ? `"id", "${df.physicalColumn}"` : '"id"';
    const scoped = applyCompanyScope(targetRt, companyId, {
      sql: '"id" = ANY($1::uuid[])',
      params: [ids],
    });
    const res = await trx.executeQuery<Record<string, unknown>>(
      CompiledQuery.raw(
        `SELECT ${selectExpr} FROM ${tableRefSql(targetRt)} WHERE ${scoped.sql}`,
        scoped.params,
      ),
    );
    const labelMap = new Map<string, string>();
    for (const row of res.rows) {
      labelMap.set(String(row.id), extractDisplayLabel(row, targetRt));
    }

    for (const child of children) {
      const fkVal = child[m2o.apiName];
      if (typeof fkVal === "string") {
        const lbl = labelMap.get(fkVal);
        if (lbl !== undefined) {
          const map = labelsByRow.get(child.id);
          if (map) {
            map[m2o.apiName] = lbl;
          }
        }
      }
    }
  }

  for (const child of children) {
    const lbls = labelsByRow.get(child.id);
    if (lbls && Object.keys(lbls).length > 0) {
      child._labels = lbls;
    }
  }
}

async function fetchManyToManyItemsBatch(
  trx: DbExecutor,
  parentRuntime: ModelRuntime,
  field: RuntimeField,
  targetRuntime: ModelRuntime,
  parentIds: string[],
  companyId: string | null,
): Promise<Map<string, ManyToManyItem[]>> {
  const out = new Map<string, ManyToManyItem[]>();
  if (parentIds.length === 0) return out;

  const junctionRef = `"${parentRuntime.physicalSchema}"."${physicalJunctionTableName(field.id)}"`;
  const targetRef = tableRefSql(targetRuntime);
  const df = getDisplayFieldColumn(targetRuntime);
  const labelCol = df ? `t."${df.physicalColumn}"` : 't."id"::text';

  const whereParts: string[] = ['j."source_id" = ANY($1::uuid[])'];
  const params: unknown[] = [parentIds];
  if (parentRuntime.scope === "company") {
    params.push(companyId);
    whereParts.push(`j."company_id" = $${params.length}`);
  }
  if (targetRuntime.scope === "company") {
    params.push(companyId);
    whereParts.push(`t."company_id" = $${params.length}`);
  }
  if (targetRuntime.softDelete) {
    params.push(targetRuntime.modelId);
    whereParts.push(
      `NOT EXISTS (SELECT 1 FROM "_sys_record_archives" _ra WHERE _ra."model_id" = $${params.length} AND _ra."record_id" = t."id")`,
    );
  }

  const sqlText = `SELECT j."source_id" AS parent_id, t."id" AS target_id, ${labelCol} AS target_label FROM ${junctionRef} j INNER JOIN ${targetRef} t ON t."id" = j."target_id" WHERE ${whereParts.join(" AND ")} ORDER BY target_label ASC, t."id" ASC`;
  const res = await trx.executeQuery<{
    parent_id: string;
    target_id: string;
    target_label: unknown;
  }>(CompiledQuery.raw(sqlText, params));

  for (const row of res.rows) {
    const pid = String(row.parent_id);
    const tid = String(row.target_id);
    const lbl =
      row.target_label !== null &&
      row.target_label !== undefined &&
      String(row.target_label).trim().length > 0
        ? String(row.target_label)
        : tid;
    const list = out.get(pid) ?? [];
    list.push({ id: tid, label: lbl });
    out.set(pid, list);
  }

  return out;
}

export async function hydrateListRelations(params: {
  trx: DbExecutor;
  cache: ModelRuntimeCache;
  runtime: ModelRuntime;
  records: DataRecord[];
  companyId: string | null;
  authorizeRead?: (targetModelId: string) => Promise<void>;
  selectedFields?: Set<string> | null;
}): Promise<void> {
  const { trx, cache, runtime, records, companyId, authorizeRead, selectedFields } = params;
  if (records.length === 0) return;

  const parentIds = records.map((r) => r.id);

  for (const field of runtime.fields) {
    if (isPhysicalField(field)) continue;
    if (selectedFields && !selectedFields.has(field.apiName)) continue;
    if (!field.relation) continue;

    const readable = await canReadModel(field.relation.targetModelId, authorizeRead);
    if (!readable) {
      continue;
    }

    if (field.type === "one_to_many" && field.relation.inverseFieldId) {
      const childRuntime = await cache.getById(trx, field.relation.targetModelId);
      if (!childRuntime) continue;
      const inverseField = childRuntime.fieldsById.get(field.relation.inverseFieldId);
      if (!inverseField || !isPhysicalField(inverseField)) continue;

      let condSql = `"${inverseField.physicalColumn}" = ANY($1::uuid[])`;
      const condParams: unknown[] = [parentIds];
      if (childRuntime.softDelete) {
        condParams.push(childRuntime.modelId);
        condSql += ` AND NOT EXISTS (SELECT 1 FROM "_sys_record_archives" _ra WHERE _ra."model_id" = $${condParams.length} AND _ra."record_id" = "id")`;
      }
      const scoped = applyCompanyScope(childRuntime, companyId, {
        sql: condSql,
        params: condParams,
      });
      const res = await trx.executeQuery<{ parent_id: string; cnt: number }>(
        CompiledQuery.raw(
          `SELECT "${inverseField.physicalColumn}" AS parent_id, COUNT(*)::int AS cnt FROM ${tableRefSql(childRuntime)} WHERE ${scoped.sql} GROUP BY "${inverseField.physicalColumn}"`,
          scoped.params,
        ),
      );
      const countMap = new Map<string, number>();
      for (const row of res.rows) {
        countMap.set(String(row.parent_id), Number(row.cnt));
      }
      for (const rec of records) {
        rec[field.apiName] = countMap.get(rec.id) ?? 0;
      }
    } else if (field.type === "many_to_many") {
      const targetRuntime = await cache.getById(trx, field.relation.targetModelId);
      if (!targetRuntime) continue;

      const itemsMap = await fetchManyToManyItemsBatch(
        trx,
        runtime,
        field,
        targetRuntime,
        parentIds,
        companyId,
      );
      for (const rec of records) {
        rec[field.apiName] = itemsMap.get(rec.id) ?? [];
      }
    }
  }
}
