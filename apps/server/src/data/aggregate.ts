import {
  AggregateQueryInputSchema,
  type AggregateCellValue,
  type AggregateResult,
  type AggregateRow,
  type DateBucket,
} from "@erp/shared";
import { CompiledQuery } from "kysely";
import type { DbClient } from "../db/client.js";
import { withCompanyDbContext } from "../db/rls.js";
import type { DbExecutor } from "../metadata/repository.js";
import { DataError } from "./errors.js";
import { compileFilterAst } from "./filter.js";
import type { ModelRuntime } from "./runtime.js";
import { applyCompanyScope } from "./scope.js";

const DATE_BUCKET_FORMAT: Record<DateBucket, string> = {
  day: "YYYY-MM-DD",
  month: "YYYY-MM",
  year: "YYYY",
};

const NUMERIC_TYPES = new Set(["number", "decimal"]);
const MIN_MAX_TYPES = new Set(["number", "decimal", "date", "datetime", "text"]);

function toAggregateCell(
  val: unknown,
  kind: "int_text" | "float" | "date" | "raw",
): AggregateCellValue {
  if (val === null || val === undefined) {
    return null;
  }
  if (val instanceof Date) {
    return val.toISOString();
  }
  if (kind === "int_text" && typeof val === "string") {
    const n = Number(val);
    return Number.isSafeInteger(n) ? n : val;
  }
  if (kind === "float" && typeof val === "string") {
    const n = Number(val);
    return Number.isFinite(n) ? n : val;
  }
  if (typeof val === "string" || typeof val === "number" || typeof val === "boolean") {
    return val;
  }
  return String(val);
}

export class AggregateService {
  constructor(
    private readonly db: DbClient,
    private readonly dataDb?: DbClient,
  ) {}

  async aggregate(
    rt: ModelRuntime,
    companyId: string | null,
    rawInput: unknown,
  ): Promise<AggregateResult> {
    return withCompanyDbContext(
      {
        db: this.db,
        dataDb: this.dataDb,
        companyId: rt.scope === "company" ? companyId : null,
      },
      (trx) => this.aggregateInExecutor(trx, rt, companyId, rawInput),
    );
  }

  async aggregateInExecutor(
    trx: DbExecutor,
    rt: ModelRuntime,
    companyId: string | null,
    rawInput: unknown,
  ): Promise<AggregateResult> {
    const parsed = AggregateQueryInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new DataError(
        "VALIDATION_FAILED",
        parsed.error.issues[0]?.message ?? "Invalid aggregate query.",
      );
    }
    const input = parsed.data;

    const selectParts: string[] = [];
    const groupByExprs: string[] = [];
    const cellKinds = new Map<string, "int_text" | "float" | "date" | "raw">();
    const orderExprByAlias = new Map<string, string>();
    const validSortAliases = new Set<string>();

    for (const g of input.groupBy) {
      const field = rt.fieldsByApiName.get(g.field);
      if (!field) {
        throw new DataError(
          "INVALID_QUERY",
          `Unknown groupBy field "${g.field}" on model "${rt.modelApiName}".`,
        );
      }

      const col = `"${field.physicalColumn}"`;
      validSortAliases.add(g.field);

      if (g.dateBucket !== undefined) {
        if (field.type !== "date" && field.type !== "datetime") {
          throw new DataError(
            "INVALID_QUERY",
            `dateBucket is only supported on date and datetime fields (got "${field.type}" for "${g.field}").`,
          );
        }
        const mask = DATE_BUCKET_FORMAT[g.dateBucket];
        const truncExpr =
          field.type === "datetime"
            ? `to_char(date_trunc('${g.dateBucket}', ${col} AT TIME ZONE 'UTC'), '${mask}')`
            : `to_char(date_trunc('${g.dateBucket}', ${col}::timestamp), '${mask}')`;
        selectParts.push(`${truncExpr} AS "${g.field}"`);
        groupByExprs.push(truncExpr);
        orderExprByAlias.set(g.field, truncExpr);
        cellKinds.set(g.field, "raw");
      } else if (field.type === "decimal" || field.type === "date") {
        selectParts.push(`${col}::text AS "${g.field}"`);
        groupByExprs.push(col);
        orderExprByAlias.set(g.field, col);
        cellKinds.set(g.field, "raw");
      } else if (field.type === "number") {
        selectParts.push(`${col}::text AS "${g.field}"`);
        groupByExprs.push(col);
        orderExprByAlias.set(g.field, col);
        cellKinds.set(g.field, "int_text");
      } else if (field.type === "datetime") {
        selectParts.push(`${col} AS "${g.field}"`);
        groupByExprs.push(col);
        orderExprByAlias.set(g.field, col);
        cellKinds.set(g.field, "date");
      } else {
        selectParts.push(`${col} AS "${g.field}"`);
        groupByExprs.push(col);
        orderExprByAlias.set(g.field, col);
        cellKinds.set(g.field, "raw");
      }
    }

    for (const m of input.metrics) {
      if (validSortAliases.has(m.alias)) {
        throw new DataError(
          "INVALID_QUERY",
          `Metric alias "${m.alias}" conflicts with a groupBy field name.`,
        );
      }
      validSortAliases.add(m.alias);

      if (m.fn === "count") {
        if (m.field === undefined) {
          selectParts.push(`COUNT(*)::int AS "${m.alias}"`);
          orderExprByAlias.set(m.alias, "COUNT(*)");
        } else {
          const field = rt.fieldsByApiName.get(m.field);
          if (!field) {
            throw new DataError(
              "INVALID_QUERY",
              `Unknown metric field "${m.field}" on model "${rt.modelApiName}".`,
            );
          }
          selectParts.push(`COUNT("${field.physicalColumn}")::int AS "${m.alias}"`);
          orderExprByAlias.set(m.alias, `COUNT("${field.physicalColumn}")`);
        }
        cellKinds.set(m.alias, "raw");
        continue;
      }

      if (m.field === undefined) {
        throw new DataError("INVALID_QUERY", `Field is required for aggregate function "${m.fn}".`);
      }
      const field = rt.fieldsByApiName.get(m.field);
      if (!field) {
        throw new DataError(
          "INVALID_QUERY",
          `Unknown metric field "${m.field}" on model "${rt.modelApiName}".`,
        );
      }

      const col = `"${field.physicalColumn}"`;
      if (m.fn === "sum" || m.fn === "avg") {
        if (!NUMERIC_TYPES.has(field.type)) {
          throw new DataError(
            "INVALID_QUERY",
            `"${m.fn}" is only supported on number and decimal fields (got "${field.type}" for "${m.field}").`,
          );
        }
        if (field.type === "decimal") {
          const fnSql = m.fn === "sum" ? "SUM" : "AVG";
          selectParts.push(`${fnSql}(${col})::text AS "${m.alias}"`);
          orderExprByAlias.set(m.alias, `${fnSql}(${col})`);
          cellKinds.set(m.alias, "raw");
        } else if (m.fn === "sum") {
          selectParts.push(`SUM(${col})::text AS "${m.alias}"`);
          orderExprByAlias.set(m.alias, `SUM(${col})`);
          cellKinds.set(m.alias, "int_text");
        } else {
          selectParts.push(`AVG(${col})::float8 AS "${m.alias}"`);
          orderExprByAlias.set(m.alias, `AVG(${col})`);
          cellKinds.set(m.alias, "float");
        }
      } else {
        if (!MIN_MAX_TYPES.has(field.type)) {
          throw new DataError(
            "INVALID_QUERY",
            `"${m.fn}" is not supported on "${field.type}" fields (got "${m.field}").`,
          );
        }
        const fnSql = m.fn === "min" ? "MIN" : "MAX";
        orderExprByAlias.set(m.alias, `${fnSql}(${col})`);
        if (field.type === "decimal" || field.type === "date") {
          selectParts.push(`${fnSql}(${col})::text AS "${m.alias}"`);
          cellKinds.set(m.alias, "raw");
        } else if (field.type === "number") {
          selectParts.push(`${fnSql}(${col})::text AS "${m.alias}"`);
          cellKinds.set(m.alias, "int_text");
        } else if (field.type === "datetime") {
          selectParts.push(`${fnSql}(${col}) AS "${m.alias}"`);
          cellKinds.set(m.alias, "date");
        } else {
          selectParts.push(`${fnSql}(${col}) AS "${m.alias}"`);
          cellKinds.set(m.alias, "raw");
        }
      }
    }

    let baseCondition = input.filter !== undefined ? compileFilterAst(rt, input.filter) : undefined;

    if (rt.softDelete && input.archived !== "all") {
      const nextParamIdx = (baseCondition?.params.length ?? 0) + 1;
      const existsPrefix = input.archived === "only" ? "EXISTS" : "NOT EXISTS";
      const archiveSql = `${existsPrefix} (SELECT 1 FROM "_sys_record_archives" _ra WHERE _ra."model_id" = $${nextParamIdx} AND _ra."record_id" = "id")`;
      baseCondition = baseCondition
        ? {
            sql: `(${baseCondition.sql}) AND ${archiveSql}`,
            params: [...baseCondition.params, rt.modelId],
          }
        : {
            sql: archiveSql,
            params: [rt.modelId],
          };
    }

    const scoped = applyCompanyScope(rt, companyId, baseCondition);
    const whereSql = scoped.sql.length > 0 ? ` WHERE ${scoped.sql}` : "";
    const groupBySql = groupByExprs.length > 0 ? ` GROUP BY ${groupByExprs.join(", ")}` : "";

    let orderBySql = "";
    if (input.sort && input.sort.length > 0) {
      for (const s of input.sort) {
        if (!validSortAliases.has(s.by)) {
          throw new DataError(
            "INVALID_QUERY",
            `Sort key "${s.by}" must be one of the groupBy fields or metric aliases.`,
          );
        }
      }
      orderBySql = ` ORDER BY ${input.sort.map((s) => `${orderExprByAlias.get(s.by) ?? `"${s.by}"`} ${s.dir.toUpperCase()}`).join(", ")}`;
    } else if (input.groupBy.length > 0) {
      orderBySql = ` ORDER BY ${input.groupBy.map((g) => `${orderExprByAlias.get(g.field) ?? `"${g.field}"`} ASC`).join(", ")}`;
    }

    const queryParams = [...scoped.params, input.limit];
    const limitPlaceholder = `$${queryParams.length}`;
    const sqlText = `SELECT ${selectParts.join(", ")} FROM "${rt.physicalSchema}"."${rt.physicalTable}"${whereSql}${groupBySql}${orderBySql} LIMIT ${limitPlaceholder}`;

    const result = await trx.executeQuery<Record<string, unknown>>(
      CompiledQuery.raw(sqlText, queryParams),
    );

    const rows: AggregateRow[] = result.rows.map((rawRow) => {
      const normalized: AggregateRow = {};
      for (const [key, val] of Object.entries(rawRow)) {
        normalized[key] = toAggregateCell(val, cellKinds.get(key) ?? "raw");
      }
      return normalized;
    });

    let totalGroups = rows.length;
    if (groupByExprs.length > 0 && rows.length === input.limit) {
      const countSql = `SELECT COUNT(*)::int AS total FROM (SELECT 1 FROM "${rt.physicalSchema}"."${rt.physicalTable}"${whereSql}${groupBySql}) _agg`;
      const countRes = await trx.executeQuery<{ total: number }>(
        CompiledQuery.raw(countSql, [...scoped.params]),
      );
      totalGroups = countRes.rows[0]?.total ?? rows.length;
    }

    return {
      rows,
      totalGroups,
    };
  }
}
