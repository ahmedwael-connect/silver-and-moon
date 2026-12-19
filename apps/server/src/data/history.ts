import type {
  AuthUser,
  DataPageMeta,
  RecordHistoryAction,
  RecordHistoryChange,
  RecordHistoryEntry,
  RecordHistoryListResponse,
} from "@erp/shared";
import { CompiledQuery } from "kysely";
import type { DbExecutor } from "../metadata/repository.js";
import { DataError } from "./errors.js";
import { stripUnreadableHistoryChanges } from "./field-acl.js";
import { parsePagination } from "./filter.js";
import { compileRecordRuleCondition } from "./record-rules.js";
import type { ModelRuntime, RuntimeField } from "./runtime.js";
import { applyCompanyScope } from "./scope.js";
import { assertValidUuid, tableRefSql } from "./service.js";

/**
 * Computes field-level diffs keyed by logical `apiName` (never physical column names).
 * - On create (`before === null`): records every non-null user field as `{ old: null, new: val }`.
 * - On update (`before !== null && after !== null`): records only fields whose value changed.
 */
export function computeFieldDiff(
  fields: readonly RuntimeField[],
  before: Record<string, unknown> | null,
  after: Record<string, unknown> | null,
): Record<string, RecordHistoryChange> {
  const changes: Record<string, RecordHistoryChange> = {};

  if (before === null && after !== null) {
    for (const field of fields) {
      const nextVal = after[field.apiName] ?? null;
      if (nextVal !== null && nextVal !== undefined) {
        changes[field.apiName] = { old: null, new: nextVal };
      }
    }
    return changes;
  }

  if (before !== null && after !== null) {
    for (const field of fields) {
      const oldVal = before[field.apiName] ?? null;
      const newVal = after[field.apiName] ?? null;
      if (!Object.is(oldVal, newVal)) {
        changes[field.apiName] = { old: oldVal, new: newVal };
      }
    }
  }

  return changes;
}

export interface InsertRecordHistoryParams {
  appId: string;
  modelId: string;
  recordId: string;
  companyId: string | null;
  action: RecordHistoryAction;
  actorId: string | null;
  changes: Record<string, RecordHistoryChange>;
}

export async function insertRecordHistory(
  executor: DbExecutor,
  params: InsertRecordHistoryParams,
): Promise<void> {
  await executor
    .insertInto("_sys_record_history")
    .values({
      app_id: params.appId,
      model_id: params.modelId,
      record_id: params.recordId,
      company_id: params.companyId,
      action: params.action,
      actor_id: params.actorId,
      changes: params.changes,
    })
    .execute();
}

export interface ListHistoryQueryInput {
  limit?: unknown;
  offset?: unknown;
}

export async function listRecordHistory(
  db: DbExecutor,
  runtime: ModelRuntime,
  companyId: string | null,
  recordId: string,
  query: ListHistoryQueryInput,
  user?: AuthUser,
): Promise<RecordHistoryListResponse> {
  assertValidUuid(recordId);

  if (runtime.scope === "company" && !companyId) {
    throw new DataError(
      "NO_COMPANY_ACCESS",
      "An active company membership is required to access this model",
    );
  }

  const paging = parsePagination({
    limit: query.limit ?? 50,
    offset: query.offset ?? 0,
  });

  // Verify record exists in the active company OR has history in the active company
  // (preserves audit trail after hard delete while returning 404 for cross-company or unknown IDs).
  let liveCondSql = '"id" = $1';
  const liveCondParams: unknown[] = [recordId];
  if (user) {
    const ruleCond = await compileRecordRuleCondition(
      db,
      runtime,
      user,
      "read",
      companyId,
      liveCondParams.length,
    );
    if (ruleCond) {
      liveCondSql = `${liveCondSql} AND (${ruleCond.sql})`;
      liveCondParams.push(...ruleCond.params);
    }
  }
  const scoped = applyCompanyScope(runtime, companyId, {
    sql: liveCondSql,
    params: liveCondParams,
  });
  const liveCheck = await db.executeQuery<{ id: string }>(
    CompiledQuery.raw(
      `SELECT "id" FROM ${tableRefSql(runtime)} WHERE ${scoped.sql}`,
      scoped.params,
    ),
  );
  if (user && liveCheck.rows.length === 0) {
    const ruleCond = await compileRecordRuleCondition(db, runtime, user, "read", companyId, 0);
    if (ruleCond) {
      throw new DataError("RECORD_NOT_FOUND", `Record "${recordId}" not found`);
    }
  }

  let historyQuery = db
    .selectFrom("_sys_record_history")
    .select(["id", "action", "actor_id", "changes", "created_at"])
    .where("model_id", "=", runtime.modelId)
    .where("record_id", "=", recordId);

  if (runtime.scope === "company") {
    historyQuery = historyQuery.where("company_id", "=", companyId);
  } else {
    historyQuery = historyQuery.where("company_id", "is", null);
  }

  const rows = await historyQuery
    .orderBy("created_at", "desc")
    .orderBy("id", "desc")
    .limit(paging.limit + 1)
    .offset(paging.offset)
    .execute();

  if (liveCheck.rows.length === 0 && rows.length === 0) {
    throw new DataError("RECORD_NOT_FOUND", `Record "${recordId}" not found`);
  }

  const hasMore = rows.length > paging.limit;
  const pageRows = hasMore ? rows.slice(0, paging.limit) : rows;

  const data: RecordHistoryEntry[] = pageRows.map((row) => ({
    id: row.id,
    action: row.action as RecordHistoryAction,
    actorId: row.actor_id,
    changes: user
      ? stripUnreadableHistoryChanges(user, runtime, row.changes ?? {})
      : (row.changes ?? {}),
    createdAt:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : new Date(String(row.created_at)).toISOString(),
  }));

  const page: DataPageMeta = {
    limit: paging.limit,
    offset: paging.offset,
    hasMore,
  };

  return { data, page };
}
