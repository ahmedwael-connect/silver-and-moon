import { randomUUID } from "node:crypto";
import type { DataRecord } from "@erp/shared";
import { CompiledQuery } from "kysely";
import type { DbExecutor } from "../metadata/repository.js";
import { DataError, isUndefinedSchemaError, mapPgError } from "./errors.js";
import { FIELD_RUNTIME_REGISTRY } from "./field-runtime.js";
import type { ModelRuntime, ModelRuntimeCache } from "./runtime.js";
import { validateCreatePayload, validatePatchPayload } from "./validate.js";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function assertValidUuid(id: string): void {
  if (!UUID_PATTERN.test(id)) {
    throw new DataError("INVALID_QUERY", `Invalid record ID "${id}"`);
  }
}

export function selectColumnsSql(runtime: ModelRuntime): string {
  const cols = ['"id"', '"created_at"', '"updated_at"', '"created_by"', '"updated_by"'];
  for (const field of runtime.fields) {
    cols.push(FIELD_RUNTIME_REGISTRY[field.type].selectExpr(field.physicalColumn));
  }
  return cols.join(", ");
}

export function tableRefSql(runtime: ModelRuntime): string {
  return `"${runtime.physicalSchema}"."${runtime.physicalTable}"`;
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
    createdAt: toIsoTimestamp(row.created_at),
    updatedAt: toIsoTimestamp(row.updated_at),
    createdBy:
      row.created_by === null || row.created_by === undefined ? null : String(row.created_by),
    updatedBy:
      row.updated_by === null || row.updated_by === undefined ? null : String(row.updated_by),
  };

  for (const field of runtime.fields) {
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
    if (key !== "id" && selectedFields.has(key)) {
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
      throw mapPgError(retryErr, fresh, operation, logError);
    }
  }
}

export class RecordService {
  constructor(
    private readonly db: DbExecutor,
    private readonly cache: ModelRuntimeCache,
    private readonly logError?: (err: unknown) => void,
  ) {}

  async resolveRuntime(appApiName: string, modelApiName: string): Promise<ModelRuntime> {
    const runtime = await this.cache.resolveByApiName(this.db, appApiName, modelApiName);
    if (!runtime) {
      throw new DataError("MODEL_NOT_FOUND", `Model "${appApiName}.${modelApiName}" not found`);
    }
    return runtime;
  }

  async createRecord(
    appApiName: string,
    modelApiName: string,
    body: unknown,
    userId: string,
    preResolvedRuntime?: ModelRuntime,
  ): Promise<DataRecord> {
    const runtime = preResolvedRuntime ?? (await this.resolveRuntime(appApiName, modelApiName));

    return withRebuildRetry(
      this.db,
      this.cache,
      runtime,
      "insert",
      async (rt) => {
        const validation = validateCreatePayload(rt, body);
        if (!validation.ok) {
          throw new DataError("VALIDATION_FAILED", "Validation failed", validation.errors);
        }

        const id = randomUUID();
        const cols = ['"id"', '"created_at"', '"updated_at"', '"created_by"', '"updated_by"'];
        const placeholders = ["$1", "now()", "now()", "$2", "$2"];
        const params: unknown[] = [id, userId];

        for (const [field, val] of validation.dbValues.entries()) {
          cols.push(`"${field.physicalColumn}"`);
          params.push(val);
          placeholders.push(`$${params.length}`);
        }

        const sqlText = `INSERT INTO ${tableRefSql(rt)} (${cols.join(", ")}) VALUES (${placeholders.join(", ")}) RETURNING ${selectColumnsSql(rt)}`;
        const result = await this.db.executeQuery<Record<string, unknown>>(
          CompiledQuery.raw(sqlText, params),
        );
        const row = result.rows[0];
        if (!row) {
          throw new DataError("INTERNAL_ERROR", "Insert did not return a row");
        }
        return serializeRow(row, rt);
      },
      this.logError,
    );
  }

  async getRecord(
    appApiName: string,
    modelApiName: string,
    id: string,
    preResolvedRuntime?: ModelRuntime,
  ): Promise<DataRecord> {
    assertValidUuid(id);
    const runtime = preResolvedRuntime ?? (await this.resolveRuntime(appApiName, modelApiName));

    return withRebuildRetry(
      this.db,
      this.cache,
      runtime,
      "read",
      async (rt) => {
        const sqlText = `SELECT ${selectColumnsSql(rt)} FROM ${tableRefSql(rt)} WHERE "id" = $1`;
        const result = await this.db.executeQuery<Record<string, unknown>>(
          CompiledQuery.raw(sqlText, [id]),
        );
        const row = result.rows[0];
        if (!row) {
          throw new DataError("RECORD_NOT_FOUND", `Record "${id}" not found`);
        }
        return serializeRow(row, rt);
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
  ): Promise<DataRecord> {
    assertValidUuid(id);
    const runtime = preResolvedRuntime ?? (await this.resolveRuntime(appApiName, modelApiName));

    return withRebuildRetry(
      this.db,
      this.cache,
      runtime,
      "update",
      async (rt) => {
        const validation = validatePatchPayload(rt, body);
        if (!validation.ok) {
          throw new DataError("VALIDATION_FAILED", "Validation failed", validation.errors);
        }

        const params: unknown[] = [userId];
        const sets = ['"updated_at" = now()', '"updated_by" = $1'];

        for (const [field, val] of validation.dbValues.entries()) {
          params.push(val);
          sets.push(`"${field.physicalColumn}" = $${params.length}`);
        }

        params.push(id);
        const idParam = `$${params.length}`;
        const sqlText = `UPDATE ${tableRefSql(rt)} SET ${sets.join(", ")} WHERE "id" = ${idParam} RETURNING ${selectColumnsSql(rt)}`;
        const result = await this.db.executeQuery<Record<string, unknown>>(
          CompiledQuery.raw(sqlText, params),
        );
        const row = result.rows[0];
        if (!row) {
          throw new DataError("RECORD_NOT_FOUND", `Record "${id}" not found`);
        }
        return serializeRow(row, rt);
      },
      this.logError,
    );
  }

  async deleteRecord(
    appApiName: string,
    modelApiName: string,
    id: string,
    preResolvedRuntime?: ModelRuntime,
  ): Promise<void> {
    assertValidUuid(id);
    const runtime = preResolvedRuntime ?? (await this.resolveRuntime(appApiName, modelApiName));

    await withRebuildRetry(
      this.db,
      this.cache,
      runtime,
      "delete",
      async (rt) => {
        const sqlText = `DELETE FROM ${tableRefSql(rt)} WHERE "id" = $1 RETURNING "id"`;
        const result = await this.db.executeQuery<{ id: string }>(CompiledQuery.raw(sqlText, [id]));
        if (result.rows.length === 0) {
          throw new DataError("RECORD_NOT_FOUND", `Record "${id}" not found`);
        }
      },
      this.logError,
    );
  }
}
