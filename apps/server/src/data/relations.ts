import {
  type AuthUser,
  type DataRecord,
  type FilterNode,
  FilterNodeSchema,
  type OneToManyMutation,
  type RelationOptionsRequest,
  type RelationOptionsResponse,
} from "@erp/shared";
import { CompiledQuery } from "kysely";
import type { DbExecutor } from "../metadata/repository.js";
import { physicalJunctionTableName } from "../metadata/ids.js";
import { DataError } from "./errors.js";
import { assertFilterFieldsReadable, canReadField, stripUnreadableRecord } from "./field-acl.js";
import { compileFilterAst } from "./filter.js";
import { compileRecordRuleCondition } from "./record-rules.js";
import {
  isPhysicalField,
  type ModelRuntime,
  type ModelRuntimeCache,
  type RuntimeField,
} from "./runtime.js";
import { applyCompanyScope } from "./scope.js";
import { buildTextSearchClause } from "./search.js";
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

export function resolveEffectiveRelationDomain(
  staticDomain: FilterNode | null | undefined,
  dynamicDomain: FilterNode | null | undefined,
): FilterNode | null {
  if (staticDomain && dynamicDomain) {
    return { and: [staticDomain, dynamicDomain] };
  }
  return staticDomain ?? dynamicDomain ?? null;
}

export function parseStaticDomain(field: RuntimeField): FilterNode | null {
  const raw = field.config.domain;
  if (raw === undefined || raw === null) {
    return null;
  }
  const parsed = FilterNodeSchema.safeParse(raw);
  if (!parsed.success) {
    throw new DataError(
      "FILTER_INVALID",
      `Invalid static domain configured on field "${field.apiName}"`,
    );
  }
  return parsed.data;
}

export async function assertIdsSatisfyDomain(params: {
  trx: DbExecutor;
  targetRuntime: ModelRuntime;
  ids: readonly string[];
  domain: FilterNode;
  companyId: string | null;
  fieldApiName: string;
}): Promise<void> {
  const { trx, targetRuntime, ids, domain, companyId, fieldApiName } = params;
  const deduped = Array.from(new Set(ids));
  if (deduped.length === 0) return;

  const compiled = compileFilterAst(targetRuntime, domain, 1);
  let condSql = `"id" = ANY($1::uuid[]) AND (${compiled.sql})`;
  const condParams: unknown[] = [deduped, ...compiled.params];
  if (targetRuntime.softDelete) {
    condParams.push(targetRuntime.modelId);
    condSql += ` AND NOT EXISTS (SELECT 1 FROM "_sys_record_archives" _ra WHERE _ra."model_id" = $${condParams.length} AND _ra."record_id" = "id")`;
  }
  const scoped = applyCompanyScope(targetRuntime, companyId, {
    sql: condSql,
    params: condParams,
  });
  const res = await trx.executeQuery<{ id: string }>(
    CompiledQuery.raw(
      `SELECT "id" FROM ${tableRefSql(targetRuntime)} WHERE ${scoped.sql}`,
      scoped.params,
    ),
  );
  if (res.rows.length !== deduped.length) {
    throw new DataError(
      "RELATION_DOMAIN_VIOLATION",
      `One or more selected records for "${fieldApiName}" do not satisfy the configured relation domain`,
    );
  }
}

export function getDisplayFieldColumn(
  runtime: ModelRuntime,
  user?: AuthUser,
): { apiName: string; physicalColumn: string } | null {
  if (runtime.displayFieldId) {
    const df = runtime.fieldsById.get(runtime.displayFieldId);
    if (df && isPhysicalField(df) && (!user || canReadField(user, df))) {
      return { apiName: df.apiName, physicalColumn: df.physicalColumn };
    }
  }
  const firstText = runtime.fields.find(
    (f) => f.type === "text" && isPhysicalField(f) && (!user || canReadField(user, f)),
  );
  if (firstText) {
    return { apiName: firstText.apiName, physicalColumn: firstText.physicalColumn };
  }
  return null;
}

export function extractDisplayLabel(
  row: Record<string, unknown>,
  runtime: ModelRuntime,
  user?: AuthUser,
): string {
  const df = getDisplayFieldColumn(runtime, user);
  if (df) {
    const val = row[df.physicalColumn];
    if (val !== null && val !== undefined && String(val).trim().length > 0) {
      return String(val);
    }
  }
  const fallbackName = runtime.fields.find(
    (f) =>
      f.apiName === "name" &&
      f.type === "text" &&
      isPhysicalField(f) &&
      (!user || canReadField(user, f)),
  );
  if (fallbackName) {
    const val = row[fallbackName.physicalColumn];
    if (val !== null && val !== undefined && String(val).trim().length > 0) {
      return String(val);
    }
  }
  return String(row.id);
}

function extractDisplaySubtitle(
  row: Record<string, unknown>,
  runtime: ModelRuntime,
  label: string,
  user?: AuthUser,
): string | undefined {
  for (const candidateName of ["name", "title"] as const) {
    const field = runtime.fields.find(
      (f) =>
        f.apiName === candidateName &&
        f.type === "text" &&
        isPhysicalField(f) &&
        (!user || canReadField(user, f)),
    );
    if (!field) continue;
    const raw = row[field.physicalColumn];
    if (typeof raw === "string") {
      const trimmed = raw.trim();
      if (trimmed.length > 0 && trimmed !== label.trim()) {
        return trimmed;
      }
    }
  }
  return undefined;
}

export async function applyRelationMutations(params: {
  trx: DbExecutor;
  cache: ModelRuntimeCache;
  runtime: ModelRuntime;
  parentId: string;
  rawBody: unknown;
  companyId: string | null;
  actor?: RelationActorContext;
}): Promise<boolean> {
  const { trx, cache, runtime, parentId, rawBody, companyId, actor } = params;
  if (typeof rawBody !== "object" || rawBody === null || Array.isArray(rawBody)) {
    return false;
  }
  const body = rawBody as Record<string, unknown>;
  let hasO2mMutation = false;

  for (const field of runtime.fields) {
    if (isPhysicalField(field)) continue;
    if (!(field.apiName in body)) continue;
    const rawVal = body[field.apiName];
    if (rawVal === undefined || rawVal === null) continue;
    if (!field.relation) continue;

    if (field.type === "one_to_many") {
      const mutation = rawVal as OneToManyMutation;
      const mutated =
        (mutation.create?.length ?? 0) > 0 ||
        (mutation.update?.length ?? 0) > 0 ||
        (mutation.delete?.length ?? 0) > 0 ||
        (mutation.link?.length ?? 0) > 0 ||
        (mutation.unlink?.length ?? 0) > 0;
      await applyOneToManyMutation({
        trx,
        cache,
        parentRuntime: runtime,
        field,
        parentId,
        mutation,
        companyId,
        actor,
      });
      if (mutated) {
        hasO2mMutation = true;
      }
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

  return hasO2mMutation;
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
  const links = mutation.link ?? [];
  const unlinks = mutation.unlink ?? [];

  if (creates.length > 0 && actor?.authorizeModel) {
    await actor.authorizeModel(childRuntime.modelId, "create");
  }
  if ((updates.length > 0 || links.length > 0 || unlinks.length > 0) && actor?.authorizeModel) {
    await actor.authorizeModel(childRuntime.modelId, "update");
  }
  if (deletes.length > 0 && actor?.authorizeModel) {
    await actor.authorizeModel(childRuntime.modelId, "delete");
  }

  // Unlink first (set inverse FK to NULL if nullable)
  if (unlinks.length > 0) {
    if (inverseField.required) {
      throw new DataError(
        "RELATION_UNLINK_NOT_NULLABLE",
        `Cannot unlink records from "${field.apiName}" because inverse field "${inverseField.apiName}" is required`,
      );
    }
    const dedupedUnlinks = Array.from(new Set(unlinks));
    for (const childId of dedupedUnlinks) {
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
      const patchBody = { [inverseField.apiName]: null };
      if (actor?.updateChild) {
        await actor.updateChild({
          appApiName: childRuntime.appApiName,
          modelApiName: childRuntime.modelApiName,
          id: childId,
          body: patchBody,
          trx,
        });
      } else {
        const { RecordService } = await import("./service.js");
        await new RecordService(trx, cache).updateRecord(
          childRuntime.appApiName,
          childRuntime.modelApiName,
          childId,
          patchBody,
          actor?.userId ?? "system",
          childRuntime,
          companyId,
        );
      }
    }
  }

  // Link existing child records (set inverse FK = parentId)
  if (links.length > 0) {
    const dedupedLinks = Array.from(new Set(links));
    let existCond = `"id" = ANY($1::uuid[])`;
    const existParams: unknown[] = [dedupedLinks];
    if (childRuntime.softDelete) {
      existParams.push(childRuntime.modelId);
      existCond += ` AND NOT EXISTS (SELECT 1 FROM "_sys_record_archives" _ra WHERE _ra."model_id" = $${existParams.length} AND _ra."record_id" = "id")`;
    }
    const existScope = applyCompanyScope(childRuntime, companyId, {
      sql: existCond,
      params: existParams,
    });
    const existRes = await trx.executeQuery<{ id: string; parent_fk: string | null }>(
      CompiledQuery.raw(
        `SELECT "id", "${inverseField.physicalColumn}" AS parent_fk FROM ${tableRefSql(childRuntime)} WHERE ${existScope.sql}`,
        existScope.params,
      ),
    );
    if (existRes.rows.length !== dedupedLinks.length) {
      throw new DataError(
        "RECORD_NOT_FOUND",
        `One or more target records in "${field.apiName}.link" were not found`,
      );
    }

    const allowReassign = field.config.allowReassign === true;
    if (!allowReassign) {
      for (const row of existRes.rows) {
        if (row.parent_fk !== null && row.parent_fk !== parentId) {
          throw new DataError(
            "VALIDATION_FAILED",
            `Record "${row.id}" in "${field.apiName}.link" is already assigned to another parent`,
          );
        }
      }
    }

    const staticDomain = parseStaticDomain(field);
    if (staticDomain) {
      await assertIdsSatisfyDomain({
        trx,
        targetRuntime: childRuntime,
        ids: dedupedLinks,
        domain: staticDomain,
        companyId,
        fieldApiName: field.apiName,
      });
    }

    for (const childId of dedupedLinks) {
      const patchBody = { [inverseField.apiName]: parentId };
      if (actor?.updateChild) {
        await actor.updateChild({
          appApiName: childRuntime.appApiName,
          modelApiName: childRuntime.modelApiName,
          id: childId,
          body: patchBody,
          trx,
        });
      } else {
        const { RecordService } = await import("./service.js");
        await new RecordService(trx, cache).updateRecord(
          childRuntime.appApiName,
          childRuntime.modelApiName,
          childId,
          patchBody,
          actor?.userId ?? "system",
          childRuntime,
          companyId,
        );
      }
    }
  }

  // Delete, then update, then create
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

    const staticDomain = parseStaticDomain(field);
    if (staticDomain) {
      await assertIdsSatisfyDomain({
        trx,
        targetRuntime,
        ids: deduped,
        domain: staticDomain,
        companyId,
        fieldApiName: field.apiName,
      });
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
  user?: AuthUser;
}): Promise<void> {
  const { trx, cache, runtime, record, companyId, authorizeRead, selectedFields, user } = params;

  for (const field of runtime.fields) {
    if (isPhysicalField(field)) continue;
    if (selectedFields && !selectedFields.has(field.apiName)) continue;
    if (!field.relation) continue;
    if (user && !canReadField(user, field)) continue;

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
      if (user) {
        const ruleCond = await compileRecordRuleCondition(
          trx,
          childRuntime,
          user,
          "read",
          companyId,
          condParams.length,
        );
        if (ruleCond) {
          condSql += ` AND (${ruleCond.sql})`;
          condParams.push(...ruleCond.params);
        }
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
      const children = res.rows.map((r) => {
        const serialized = serializeRow(r, childRuntime);
        return user ? stripUnreadableRecord(user, childRuntime, serialized) : serialized;
      });

      // Expand many_to_one labels on child rows
      if (children.length > 0) {
        await attachChildRelationLabels(
          trx,
          cache,
          childRuntime,
          children,
          companyId,
          authorizeRead,
          user,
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
        user,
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
  user?: AuthUser,
): Promise<void> {
  const m2oFields = childRuntime.fields.filter(
    (f) => f.type === "many_to_one" && f.relation !== undefined && (!user || canReadField(user, f)),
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

    const df = getDisplayFieldColumn(targetRt, user);
    const nameField = targetRt.fields.find(
      (f) =>
        f.apiName === "name" &&
        f.type === "text" &&
        isPhysicalField(f) &&
        (!user || canReadField(user, f)),
    );
    const selectCols = new Set<string>(['"id"']);
    if (df) selectCols.add(`"${df.physicalColumn}"`);
    if (nameField) selectCols.add(`"${nameField.physicalColumn}"`);
    const selectExpr = Array.from(selectCols).join(", ");
    let condSql = '"id" = ANY($1::uuid[])';
    const condParams: unknown[] = [ids];
    if (user) {
      const ruleCond = await compileRecordRuleCondition(
        trx,
        targetRt,
        user,
        "read",
        companyId,
        condParams.length,
      );
      if (ruleCond) {
        condSql += ` AND (${ruleCond.sql})`;
        condParams.push(...ruleCond.params);
      }
    }
    const scoped = applyCompanyScope(targetRt, companyId, {
      sql: condSql,
      params: condParams,
    });
    const res = await trx.executeQuery<Record<string, unknown>>(
      CompiledQuery.raw(
        `SELECT ${selectExpr} FROM ${tableRefSql(targetRt)} WHERE ${scoped.sql}`,
        scoped.params,
      ),
    );
    const labelMap = new Map<string, string>();
    for (const row of res.rows) {
      labelMap.set(String(row.id), extractDisplayLabel(row, targetRt, user));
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
  user?: AuthUser,
): Promise<Map<string, ManyToManyItem[]>> {
  const out = new Map<string, ManyToManyItem[]>();
  if (parentIds.length === 0) return out;

  const junctionRef = `"${parentRuntime.physicalSchema}"."${physicalJunctionTableName(field.id)}"`;
  const targetRef = tableRefSql(targetRuntime);
  const df = getDisplayFieldColumn(targetRuntime, user);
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
  if (user) {
    const ruleCond = await compileRecordRuleCondition(
      trx,
      targetRuntime,
      user,
      "read",
      companyId,
      params.length,
      "t",
    );
    if (ruleCond) {
      whereParts.push(`(${ruleCond.sql})`);
      params.push(...ruleCond.params);
    }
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
  user?: AuthUser;
}): Promise<void> {
  const { trx, cache, runtime, records, companyId, authorizeRead, selectedFields, user } = params;
  if (records.length === 0) return;

  const parentIds = records.map((r) => r.id);

  for (const field of runtime.fields) {
    if (isPhysicalField(field)) continue;
    if (selectedFields && !selectedFields.has(field.apiName)) continue;
    if (!field.relation) continue;
    if (user && !canReadField(user, field)) continue;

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
      if (user) {
        const ruleCond = await compileRecordRuleCondition(
          trx,
          childRuntime,
          user,
          "read",
          companyId,
          condParams.length,
        );
        if (ruleCond) {
          condSql += ` AND (${ruleCond.sql})`;
          condParams.push(...ruleCond.params);
        }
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
        user,
      );
      for (const rec of records) {
        rec[field.apiName] = itemsMap.get(rec.id) ?? [];
      }
    }
  }
}

export async function queryRelationOptions(params: {
  db: DbExecutor;
  cache: ModelRuntimeCache;
  runtime: ModelRuntime;
  fieldApiName: string;
  request: RelationOptionsRequest;
  companyId: string | null;
  authorizeModel: (
    modelId: string,
    action: "read" | "create" | "update" | "delete",
  ) => Promise<void>;
  user?: AuthUser;
}): Promise<RelationOptionsResponse> {
  const { db, cache, runtime, fieldApiName, request, companyId, authorizeModel, user } = params;
  const field = runtime.fields.find((f) => f.apiName === fieldApiName);
  if (
    !field ||
    !field.relation ||
    (field.type !== "many_to_one" && field.type !== "one_to_many" && field.type !== "many_to_many")
  ) {
    throw new DataError(
      "INVALID_QUERY",
      `Field "${fieldApiName}" is not a relation field on "${runtime.modelApiName}"`,
    );
  }

  if (user && !canReadField(user, field)) {
    throw new DataError(
      "FIELD_ACCESS_DENIED",
      `You do not have read access to relation field "${fieldApiName}"`,
    );
  }

  const targetRuntime = await cache.getById(db, field.relation.targetModelId);
  if (!targetRuntime) {
    throw new DataError("MODEL_NOT_FOUND", `Target model for "${field.apiName}" not found`);
  }

  await authorizeModel(targetRuntime.modelId, "read");
  if (targetRuntime.scope === "company" && !companyId) {
    throw new DataError(
      "NO_COMPANY_ACCESS",
      "An active company membership is required to query relation options",
    );
  }

  const staticDomain = parseStaticDomain(field);
  const dynamicDomain =
    request.dynamicDomain === undefined || request.dynamicDomain === null
      ? null
      : (request.dynamicDomain as FilterNode);
  if (user && dynamicDomain) {
    assertFilterFieldsReadable(user, targetRuntime, dynamicDomain);
  }
  const effectiveDomain = resolveEffectiveRelationDomain(staticDomain, dynamicDomain);

  const condParts: string[] = [];
  const condParams: unknown[] = [];

  if (targetRuntime.softDelete) {
    condParams.push(targetRuntime.modelId);
    condParts.push(
      `NOT EXISTS (SELECT 1 FROM "_sys_record_archives" _ra WHERE _ra."model_id" = $${condParams.length} AND _ra."record_id" = "id")`,
    );
  }

  if (effectiveDomain) {
    const compiled = compileFilterAst(targetRuntime, effectiveDomain, condParams.length);
    condParts.push(`(${compiled.sql})`);
    condParams.push(...compiled.params);
  }

  if (request.q && request.q.trim().length > 0) {
    const textSearch = buildTextSearchClause(
      targetRuntime,
      request.q.trim(),
      condParams.length,
      undefined,
      undefined,
      user,
    );
    if (textSearch) {
      condParts.push(`(${textSearch.sql})`);
      condParams.push(...textSearch.params);
    }
  }

  if (user) {
    const ruleCond = await compileRecordRuleCondition(
      db,
      targetRuntime,
      user,
      "read",
      companyId,
      condParams.length,
    );
    if (ruleCond) {
      condParts.push(`(${ruleCond.sql})`);
      condParams.push(...ruleCond.params);
    }
  }

  if (field.type === "one_to_many" && field.relation.inverseFieldId) {
    const inverseField = targetRuntime.fieldsById.get(field.relation.inverseFieldId);
    if (inverseField && isPhysicalField(inverseField)) {
      const allowReassign = field.config.allowReassign === true;
      if (!allowReassign) {
        condParts.push(`"${inverseField.physicalColumn}" IS NULL`);
      } else if (request.parentId) {
        condParams.push(request.parentId);
        condParts.push(
          `("${inverseField.physicalColumn}" IS NULL OR "${inverseField.physicalColumn}" <> $${condParams.length})`,
        );
      }
    }
  }

  const baseCond =
    condParts.length > 0
      ? { sql: condParts.join(" AND "), params: condParams }
      : { sql: "TRUE", params: [] };
  const scoped = applyCompanyScope(targetRuntime, companyId, baseCond);

  const tableRef = tableRefSql(targetRuntime);
  const countRes = await db.executeQuery<{ cnt: string | number }>(
    CompiledQuery.raw(
      `SELECT COUNT(*)::int AS cnt FROM ${tableRef} WHERE ${scoped.sql}`,
      scoped.params,
    ),
  );
  const total = Number(countRes.rows[0]?.cnt ?? 0);

  const limit = request.limit ?? 20;
  const offset = request.offset ?? 0;
  const limitParam = `$${scoped.params.length + 1}`;
  const offsetParam = `$${scoped.params.length + 2}`;

  const dataRes = await db.executeQuery<Record<string, unknown>>(
    CompiledQuery.raw(
      `SELECT ${selectColumnsSql(targetRuntime)} FROM ${tableRef} WHERE ${scoped.sql} ORDER BY "created_at" DESC, "id" ASC LIMIT ${limitParam} OFFSET ${offsetParam}`,
      [...scoped.params, limit, offset],
    ),
  );

  const items = dataRes.rows.map((row) => {
    const serialized = serializeRow(row, targetRuntime);
    const label = extractDisplayLabel(row, targetRuntime, user);
    const subtitle = extractDisplaySubtitle(row, targetRuntime, label, user);
    return {
      id: String(row.id),
      label,
      ...(subtitle !== undefined ? { subtitle } : {}),
      record: user ? stripUnreadableRecord(user, targetRuntime, serialized) : serialized,
    };
  });

  return {
    items,
    total,
    hasMore: offset + items.length < total,
  };
}

export async function hydrateOrmIncludes(params: {
  trx: DbExecutor;
  cache: ModelRuntimeCache;
  runtime: ModelRuntime;
  records: DataRecord[];
  nonPhysicalIncludes: readonly RuntimeField[];
  companyId: string | null;
  isSingleGet: boolean;
}): Promise<void> {
  const { trx, cache, runtime, records, nonPhysicalIncludes, companyId, isSingleGet } = params;
  if (records.length === 0 || nonPhysicalIncludes.length === 0) {
    return;
  }
  const parentIds = records.map((r) => r.id);

  for (const field of nonPhysicalIncludes) {
    if (!field.relation) continue;

    if (field.type === "one_to_many" && field.relation.inverseFieldId) {
      if (isSingleGet) continue;

      const childRuntime = await cache.getById(trx, field.relation.targetModelId);
      if (!childRuntime) continue;
      if (childRuntime.scope === "company" && !companyId) {
        throw new DataError(
          "NO_COMPANY_ACCESS",
          "An active company membership is required to access this model",
        );
      }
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
      const res = await trx.executeQuery<Record<string, unknown>>(
        CompiledQuery.raw(
          `SELECT ${selectColumnsSql(childRuntime)} FROM ${tableRefSql(childRuntime)} WHERE ${scoped.sql} ORDER BY "created_at" ASC, "id" ASC`,
          scoped.params,
        ),
      );
      const grouped = new Map<string, DataRecord[]>();
      for (const row of res.rows) {
        const parentId = row[inverseField.physicalColumn];
        if (typeof parentId !== "string") continue;
        const bucket = grouped.get(parentId) ?? [];
        if (bucket.length < MAX_HYDRATED_CHILDREN) {
          bucket.push(serializeRow(row, childRuntime));
          grouped.set(parentId, bucket);
        }
      }
      for (const rec of records) {
        rec[field.apiName] = grouped.get(rec.id) ?? [];
      }
    } else if (field.type === "many_to_many") {
      const targetRuntime = await cache.getById(trx, field.relation.targetModelId);
      if (!targetRuntime) continue;
      if (targetRuntime.scope === "company" && !companyId) {
        throw new DataError(
          "NO_COMPANY_ACCESS",
          "An active company membership is required to access this model",
        );
      }
      const junctionRef = `"${runtime.physicalSchema}"."${physicalJunctionTableName(field.id)}"`;
      const targetRef = tableRefSql(targetRuntime);
      const targetCols = [
        `t."id"`,
        targetRuntime.scope === "company" ? `t."company_id"` : null,
        `t."created_at"`,
        `t."updated_at"`,
        `t."created_by"`,
        `t."updated_by"`,
        ...targetRuntime.fields
          .filter((f) => isPhysicalField(f))
          .map((f) =>
            f.type === "number" || f.type === "date"
              ? `t."${f.physicalColumn}"::text AS "${f.physicalColumn}"`
              : `t."${f.physicalColumn}"`,
          ),
      ]
        .filter((c): c is string => c !== null)
        .join(", ");

      const paramsList: unknown[] = [parentIds];
      const whereParts = [`j."source_id" = ANY($1::uuid[])`];
      if (runtime.scope === "company" && companyId) {
        paramsList.push(companyId);
        whereParts.push(`j."company_id" = $${paramsList.length}`);
      }
      if (targetRuntime.scope === "company" && companyId) {
        paramsList.push(companyId);
        whereParts.push(`t."company_id" = $${paramsList.length}`);
      }
      if (targetRuntime.softDelete) {
        paramsList.push(targetRuntime.modelId);
        whereParts.push(
          `NOT EXISTS (SELECT 1 FROM "_sys_record_archives" _ra WHERE _ra."model_id" = $${paramsList.length} AND _ra."record_id" = t."id")`,
        );
      }
      const res = await trx.executeQuery<Record<string, unknown>>(
        CompiledQuery.raw(
          `SELECT j."source_id" AS "_sm_source_id", ${targetCols} FROM ${junctionRef} j INNER JOIN ${targetRef} t ON t."id" = j."target_id" WHERE ${whereParts.join(" AND ")} ORDER BY t."id" ASC`,
          paramsList,
        ),
      );
      const grouped = new Map<string, DataRecord[]>();
      for (const row of res.rows) {
        const sourceId = row._sm_source_id;
        if (typeof sourceId !== "string") continue;
        const bucket = grouped.get(sourceId) ?? [];
        if (bucket.length < MAX_HYDRATED_CHILDREN) {
          bucket.push(serializeRow(row, targetRuntime));
          grouped.set(sourceId, bucket);
        }
      }
      for (const rec of records) {
        rec[field.apiName] = grouped.get(rec.id) ?? [];
      }
    }
  }
}

const HISTORY_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function resolveHistoryM2oLabels(params: {
  db: DbExecutor;
  cache: ModelRuntimeCache;
  runtime: ModelRuntime;
  historyRows: ReadonlyArray<{ changes: unknown }>;
  actor: AuthUser;
  companyId: string | null;
  canAccessModel: (modelId: string) => Promise<boolean>;
}): Promise<Map<string, Map<string, string>>> {
  const { db, cache, runtime, historyRows, actor, companyId, canAccessModel } = params;
  const result = new Map<string, Map<string, string>>();
  const m2oFields = runtime.fields.filter(
    (f) => f.type === "many_to_one" && f.relation !== undefined && canReadField(actor, f),
  );
  if (m2oFields.length === 0 || historyRows.length === 0) {
    return result;
  }

  for (const field of m2oFields) {
    if (!field.relation) continue;

    const ids = new Set<string>();
    for (const h of historyRows) {
      if (!isPlainRecord(h.changes)) continue;
      const entry = h.changes[field.apiName];
      if (!isPlainRecord(entry)) continue;
      if (typeof entry.old === "string" && HISTORY_UUID_RE.test(entry.old)) {
        ids.add(entry.old);
      }
      if (typeof entry.new === "string" && HISTORY_UUID_RE.test(entry.new)) {
        ids.add(entry.new);
      }
    }
    if (ids.size === 0) continue;

    if (!(await canAccessModel(field.relation.targetModelId))) {
      continue;
    }

    const targetRt = await cache.getById(db, field.relation.targetModelId);
    if (!targetRt) continue;
    if (targetRt.scope === "company" && !companyId) continue;

    const df = getDisplayFieldColumn(targetRt, actor);
    const selectExpr = df ? `"id", "${df.physicalColumn}"` : '"id"';
    let condSql = '"id" = ANY($1::uuid[])';
    const condParams: unknown[] = [Array.from(ids)];

    const ruleCond = await compileRecordRuleCondition(
      db,
      targetRt,
      actor,
      "read",
      companyId,
      condParams.length,
    );
    if (ruleCond) {
      condSql += ` AND (${ruleCond.sql})`;
      condParams.push(...ruleCond.params);
    }

    const scoped = applyCompanyScope(targetRt, companyId, {
      sql: condSql,
      params: condParams,
    });

    const res = await db.executeQuery<Record<string, unknown>>(
      CompiledQuery.raw(
        `SELECT ${selectExpr} FROM ${tableRefSql(targetRt)} WHERE ${scoped.sql}`,
        scoped.params,
      ),
    );

    const labelMap = new Map<string, string>();
    for (const row of res.rows) {
      const idVal = row.id;
      if (typeof idVal === "string") {
        labelMap.set(idVal, extractDisplayLabel(row, targetRt, actor));
      }
    }
    if (labelMap.size > 0) {
      result.set(field.apiName, labelMap);
    }
  }

  return result;
}
