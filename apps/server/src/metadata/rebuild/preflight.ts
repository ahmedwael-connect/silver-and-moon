import type { FieldType, PreflightResult } from "@erp/shared";
import { type RawBuilder, sql } from "kysely";
import type { DbExecutor } from "../repository.js";

export interface TableRef {
  schema: string;
  table: string;
}

function qualifiedTable(ref: TableRef): RawBuilder<unknown> {
  return sql`${sql.id(ref.schema)}.${sql.id(ref.table)}`;
}

async function runConditionPreflight(
  db: DbExecutor,
  ref: TableRef,
  check: string,
  whereExpr: RawBuilder<unknown>,
  blockOnMatch: boolean,
): Promise<PreflightResult> {
  const table = qualifiedTable(ref);

  const countRes = await sql<{ count: string }>`
    SELECT count(*)::text AS count
    FROM ${table}
    WHERE ${whereExpr}
  `.execute(db);

  const affectedRows = Number(countRes.rows[0]?.count ?? "0");
  if (affectedRows === 0) {
    return { check, passed: true, affectedRows: 0, sampleRecordIds: [] };
  }

  const sampleRes = await sql<{ id: string }>`
    SELECT id::text AS id
    FROM ${table}
    WHERE ${whereExpr}
    ORDER BY created_at ASC, id ASC
    LIMIT 5
  `.execute(db);

  return {
    check,
    passed: blockOnMatch ? false : true,
    affectedRows,
    sampleRecordIds: sampleRes.rows.map((r) => r.id),
  };
}

export async function checkTableNonEmpty(db: DbExecutor, ref: TableRef): Promise<PreflightResult> {
  return runConditionPreflight(db, ref, "table_non_empty", sql`true`, true);
}

export async function checkNullRows(
  db: DbExecutor,
  ref: TableRef,
  columnName: string,
): Promise<PreflightResult> {
  return runConditionPreflight(db, ref, "null_rows", sql`${sql.id(columnName)} IS NULL`, true);
}

export async function checkDuplicateValues(
  db: DbExecutor,
  ref: TableRef,
  columnName: string,
  isCompanyScoped: boolean = false,
): Promise<PreflightResult> {
  const table = qualifiedTable(ref);
  const col = sql.id(columnName);

  const countRes = isCompanyScoped
    ? await sql<{ count: string }>`
        SELECT COALESCE(sum(dup_count), 0)::text AS count
        FROM (
          SELECT count(*) AS dup_count
          FROM ${table}
          WHERE ${col} IS NOT NULL
          GROUP BY company_id, ${col}
          HAVING count(*) > 1
        ) sub
      `.execute(db)
    : await sql<{ count: string }>`
        SELECT COALESCE(sum(dup_count), 0)::text AS count
        FROM (
          SELECT count(*) AS dup_count
          FROM ${table}
          WHERE ${col} IS NOT NULL
          GROUP BY ${col}
          HAVING count(*) > 1
        ) sub
      `.execute(db);

  const affectedRows = Number(countRes.rows[0]?.count ?? "0");
  if (affectedRows === 0) {
    return { check: "duplicate_values", passed: true, affectedRows: 0, sampleRecordIds: [] };
  }

  const sampleRes = isCompanyScoped
    ? await sql<{ id: string }>`
        SELECT t.id::text AS id
        FROM ${table} t
        WHERE (t.company_id, t.${col}) IN (
          SELECT company_id, ${col}
          FROM ${table}
          WHERE ${col} IS NOT NULL
          GROUP BY company_id, ${col}
          HAVING count(*) > 1
        )
        ORDER BY t.created_at ASC, t.id ASC
        LIMIT 5
      `.execute(db)
    : await sql<{ id: string }>`
        SELECT t.id::text AS id
        FROM ${table} t
        WHERE t.${col} IN (
          SELECT ${col}
          FROM ${table}
          WHERE ${col} IS NOT NULL
          GROUP BY ${col}
          HAVING count(*) > 1
        )
        ORDER BY t.created_at ASC, t.id ASC
        LIMIT 5
      `.execute(db);

  return {
    check: "duplicate_values",
    passed: false,
    affectedRows,
    sampleRecordIds: sampleRes.rows.map((r) => r.id),
  };
}

export async function checkDuplicateCastValues(
  db: DbExecutor,
  ref: TableRef,
  columnName: string,
  castExpr: RawBuilder<unknown>,
  isCompanyScoped: boolean = false,
): Promise<PreflightResult> {
  const table = qualifiedTable(ref);
  const col = sql.id(columnName);

  const countRes = isCompanyScoped
    ? await sql<{ count: string }>`
        SELECT COALESCE(sum(dup_count), 0)::text AS count
        FROM (
          SELECT count(*) AS dup_count
          FROM ${table}
          WHERE ${col} IS NOT NULL
          GROUP BY company_id, (${castExpr})
          HAVING count(*) > 1
        ) sub
      `.execute(db)
    : await sql<{ count: string }>`
        SELECT COALESCE(sum(dup_count), 0)::text AS count
        FROM (
          SELECT count(*) AS dup_count
          FROM ${table}
          WHERE ${col} IS NOT NULL
          GROUP BY (${castExpr})
          HAVING count(*) > 1
        ) sub
      `.execute(db);

  const affectedRows = Number(countRes.rows[0]?.count ?? "0");
  if (affectedRows === 0) {
    return { check: "duplicate_values", passed: true, affectedRows: 0, sampleRecordIds: [] };
  }

  const sampleRes = isCompanyScoped
    ? await sql<{ id: string }>`
        SELECT t.id::text AS id
        FROM ${table} t
        WHERE (t.company_id, (${castExpr})) IN (
          SELECT company_id, (${castExpr})
          FROM ${table}
          WHERE ${col} IS NOT NULL
          GROUP BY company_id, (${castExpr})
          HAVING count(*) > 1
        )
        ORDER BY t.created_at ASC, t.id ASC
        LIMIT 5
      `.execute(db)
    : await sql<{ id: string }>`
        SELECT t.id::text AS id
        FROM ${table} t
        WHERE (${castExpr}) IN (
          SELECT (${castExpr})
          FROM ${table}
          WHERE ${col} IS NOT NULL
          GROUP BY (${castExpr})
          HAVING count(*) > 1
        )
        ORDER BY t.created_at ASC, t.id ASC
        LIMIT 5
      `.execute(db);

  return {
    check: "duplicate_values",
    passed: false,
    affectedRows,
    sampleRecordIds: sampleRes.rows.map((r) => r.id),
  };
}

export async function checkNonNullRows(
  db: DbExecutor,
  ref: TableRef,
  columnName: string,
): Promise<PreflightResult> {
  return runConditionPreflight(
    db,
    ref,
    "non_null_references",
    sql`${sql.id(columnName)} IS NOT NULL`,
    true,
  );
}

export async function checkRemovedSelectOptionsInUse(
  db: DbExecutor,
  ref: TableRef,
  columnName: string,
  removedValues: string[],
  blockOnMatch: boolean,
): Promise<PreflightResult> {
  if (removedValues.length === 0) {
    return {
      check: "removed_select_options_in_use",
      passed: true,
      affectedRows: 0,
      sampleRecordIds: [],
    };
  }

  const col = sql.id(columnName);
  const valueParams = removedValues.map((v) => sql`${v}`);
  return runConditionPreflight(
    db,
    ref,
    "removed_select_options_in_use",
    sql`${col} IN (${sql.join(valueParams, sql`, `)})`,
    blockOnMatch,
  );
}

export async function checkValidBigintText(
  db: DbExecutor,
  ref: TableRef,
  columnName: string,
): Promise<PreflightResult> {
  const col = sql.id(columnName);
  return runConditionPreflight(
    db,
    ref,
    "valid_bigint_text",
    sql`${col} IS NOT NULL AND NOT pg_input_is_valid(trim(${col}), 'bigint')`,
    true,
  );
}

export async function checkValidNumeric(
  db: DbExecutor,
  ref: TableRef,
  columnName: string,
  fromType: FieldType,
  precision: number,
  scale: number,
): Promise<PreflightResult> {
  const col = sql.id(columnName);
  const pgType = `numeric(${precision},${scale})`;
  const expr =
    fromType === "text"
      ? sql`${col} IS NOT NULL AND NOT pg_input_is_valid(trim(${col}), ${pgType})`
      : sql`${col} IS NOT NULL AND NOT pg_input_is_valid(${col}::text, ${pgType})`;

  return runConditionPreflight(db, ref, "valid_numeric", expr, true);
}

export async function checkValidBooleanText(
  db: DbExecutor,
  ref: TableRef,
  columnName: string,
): Promise<PreflightResult> {
  const col = sql.id(columnName);
  return runConditionPreflight(
    db,
    ref,
    "valid_boolean_text",
    sql`${col} IS NOT NULL AND lower(trim(${col})) NOT IN ('true', 't', '1', 'yes', 'false', 'f', '0', 'no')`,
    true,
  );
}

export async function checkValidIsoDateText(
  db: DbExecutor,
  ref: TableRef,
  columnName: string,
): Promise<PreflightResult> {
  const col = sql.id(columnName);
  return runConditionPreflight(
    db,
    ref,
    "valid_iso_date_text",
    sql`${col} IS NOT NULL AND (trim(${col}) !~ '^\\d{4}-\\d{2}-\\d{2}$' OR NOT pg_input_is_valid(trim(${col}), 'date'))`,
    true,
  );
}

export async function checkValidIsoDatetimeText(
  db: DbExecutor,
  ref: TableRef,
  columnName: string,
): Promise<PreflightResult> {
  const col = sql.id(columnName);
  return runConditionPreflight(
    db,
    ref,
    "valid_iso_datetime_text",
    sql`${col} IS NOT NULL AND (trim(${col}) !~ '^\\d{4}-\\d{2}-\\d{2}([T ]\\d{2}:\\d{2}(:\\d{2}(\\.\\d+)?)?(Z|[+-]\\d{2}:?\\d{2})?)?$' OR NOT pg_input_is_valid(trim(${col}), 'timestamptz'))`,
    true,
  );
}

export async function checkDecimalToBigint(
  db: DbExecutor,
  ref: TableRef,
  columnName: string,
): Promise<PreflightResult> {
  const col = sql.id(columnName);
  // First check overflow against bigint range.
  const overflow = await runConditionPreflight(
    db,
    ref,
    "decimal_to_bigint_overflow",
    sql`${col} IS NOT NULL AND NOT pg_input_is_valid(round(${col})::text, 'bigint')`,
    true,
  );
  if (!overflow.passed) {
    return overflow;
  }

  // Report rows with fractional parts that will be rounded (informational, passed = true).
  return runConditionPreflight(
    db,
    ref,
    "decimal_to_bigint_rounding",
    sql`${col} IS NOT NULL AND ${col} <> trunc(${col})`,
    false,
  );
}

export async function checkDatetimeToDateTruncation(
  db: DbExecutor,
  ref: TableRef,
  columnName: string,
): Promise<PreflightResult> {
  const col = sql.id(columnName);
  return runConditionPreflight(
    db,
    ref,
    "datetime_to_date_truncation",
    sql`${col} IS NOT NULL AND (${col} AT TIME ZONE 'UTC')::time <> '00:00:00'::time`,
    false,
  );
}

export async function checkValuesInAllowedSet(
  db: DbExecutor,
  ref: TableRef,
  columnName: string,
  allowedValues: string[],
): Promise<PreflightResult> {
  if (allowedValues.length === 0) {
    return checkNonNullRows(db, ref, columnName);
  }

  const col = sql.id(columnName);
  const valueParams = allowedValues.map((v) => sql`${v}`);
  return runConditionPreflight(
    db,
    ref,
    "select_options_coverage",
    sql`${col} IS NOT NULL AND ${col} NOT IN (${sql.join(valueParams, sql`, `)})`,
    true,
  );
}

export async function findReferencingFields(
  db: DbExecutor,
  targetModelId: string,
): Promise<Array<{ modelId: string; modelApiName: string; fieldApiName: string }>> {
  const rows = await db
    .selectFrom("_sys_relations as r")
    .innerJoin("_sys_fields as f", "f.id", "r.field_id")
    .innerJoin("_sys_models as m", "m.id", "f.model_id")
    .select(["m.id as modelId", "m.api_name as modelApiName", "f.api_name as fieldApiName"])
    .where("r.target_model_id", "=", targetModelId)
    .where("f.status", "=", "active")
    .where("m.status", "=", "active")
    .where("f.model_id", "!=", targetModelId)
    .execute();

  return rows;
}

export async function estimateTableRows(db: DbExecutor, ref: TableRef): Promise<number> {
  const res = await sql<{ reltuples: number }>`
    SELECT c.reltuples::float8 AS reltuples
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = ${ref.schema}
      AND c.relname = ${ref.table}
  `.execute(db);

  return Math.max(0, Math.round(res.rows[0]?.reltuples ?? 0));
}
