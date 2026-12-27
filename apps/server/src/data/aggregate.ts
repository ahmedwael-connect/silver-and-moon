import {
  AggregateQueryInputSchema,
  type AggregateCellValue,
  type AggregateResult,
  type AggregateRow,
  type AuthUser,
  type DateBucket,
  formatDisplayTemplate,
  type PivotAxisItem,
  type PivotCell,
  type PivotDimension,
  PivotQueryInputSchema,
  type PivotResult,
} from "@erp/shared";
import { CompiledQuery } from "kysely";
import type { DbClient } from "../db/client.js";
import { withCompanyDbContext } from "../db/rls.js";
import type { DbExecutor } from "../metadata/repository.js";
import { DataError } from "./errors.js";
import { assertFilterFieldsReadable, canReadField, stripUnreadableRecord } from "./field-acl.js";
import { compileFilterAst } from "./filter.js";
import { PermissionService } from "./permissions.js";
import { compileRecordRuleCondition } from "./record-rules.js";
import { RelationJoinBuilder } from "./relation-joins.js";
import {
  isPhysicalField,
  type ModelRuntime,
  type ModelRuntimeCache,
  type RuntimeField,
} from "./runtime.js";
import { applyCompanyScope } from "./scope.js";
import { selectColumnsSql, serializeRow, tableRefSql } from "./service.js";

const DATE_BUCKET_FORMAT: Record<DateBucket, string> = {
  day: "YYYY-MM-DD",
  month: "YYYY-MM",
  year: "YYYY",
};

const NUMERIC_TYPES = new Set(["number", "decimal"]);
const MIN_MAX_TYPES = new Set(["number", "decimal", "date", "datetime", "text"]);
const UNASSIGNED_KEY = "__null__";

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

function toFiniteNumber(val: unknown): number | null {
  if (val === null || val === undefined) return null;
  if (typeof val === "number") return Number.isFinite(val) ? val : null;
  if (typeof val === "string" && val.trim().length > 0) {
    const n = Number(val);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function buildDimensionExpr(
  colRef: string,
  field: RuntimeField,
  dim: PivotDimension,
): { selectExpr: string; groupExpr: string; kind: "int_text" | "float" | "date" | "raw" } {
  if (dim.dateBucket !== undefined) {
    if (field.type !== "date" && field.type !== "datetime") {
      throw new DataError(
        "INVALID_QUERY",
        `dateBucket is only supported on date and datetime fields (got "${field.type}" for "${dim.field}").`,
      );
    }
    const mask = DATE_BUCKET_FORMAT[dim.dateBucket];
    const truncExpr =
      field.type === "datetime"
        ? `to_char(date_trunc('${dim.dateBucket}', ${colRef} AT TIME ZONE 'UTC'), '${mask}')`
        : `to_char(date_trunc('${dim.dateBucket}', ${colRef}::timestamp), '${mask}')`;
    return { selectExpr: truncExpr, groupExpr: truncExpr, kind: "raw" };
  }
  if (field.type === "decimal" || field.type === "date") {
    return { selectExpr: `${colRef}::text`, groupExpr: colRef, kind: "raw" };
  }
  if (field.type === "number") {
    return { selectExpr: `${colRef}::text`, groupExpr: colRef, kind: "int_text" };
  }
  if (field.type === "datetime") {
    return { selectExpr: colRef, groupExpr: colRef, kind: "date" };
  }
  return { selectExpr: colRef, groupExpr: colRef, kind: "raw" };
}

function assertFieldReadable(user: AuthUser | undefined, field: RuntimeField, role: string): void {
  if (user && !canReadField(user, field)) {
    throw new DataError(
      "FIELD_ACCESS_DENIED",
      `Read access denied for ${role} field "${field.apiName}"`,
      [{ field: field.apiName, code: "FIELD_ACCESS_DENIED", message: "Field is not readable" }],
    );
  }
}

export class AggregateService {
  private readonly permissions: PermissionService;

  constructor(
    private readonly db: DbClient,
    private readonly dataDb?: DbClient,
    private readonly cache?: ModelRuntimeCache,
  ) {
    this.permissions = new PermissionService(db);
  }

  async aggregate(
    rt: ModelRuntime,
    companyId: string | null,
    rawInput: unknown,
    user?: AuthUser,
  ): Promise<AggregateResult> {
    return withCompanyDbContext(
      {
        db: this.db,
        dataDb: this.dataDb,
        companyId: rt.scope === "company" ? companyId : null,
      },
      (trx) => this.aggregateInExecutor(trx, rt, companyId, rawInput, user),
    );
  }

  async aggregateInExecutor(
    trx: DbExecutor,
    rt: ModelRuntime,
    companyId: string | null,
    rawInput: unknown,
    user?: AuthUser,
  ): Promise<AggregateResult> {
    const parsed = AggregateQueryInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new DataError(
        "VALIDATION_FAILED",
        parsed.error.issues[0]?.message ?? "Invalid aggregate query.",
      );
    }
    const input = parsed.data;

    if (user && input.filter) {
      assertFilterFieldsReadable(user, rt, input.filter);
    }

    const joinBuilder =
      input.filter && this.cache
        ? new RelationJoinBuilder({
            db: this.db,
            cache: this.cache,
            runtime: rt,
            companyId,
            ...(user ? { user } : {}),
            baseAlias: "_base",
          })
        : null;

    if (joinBuilder && input.filter) {
      await joinBuilder.registerFromFilterAst(input.filter);
    }

    const joinSet = joinBuilder?.build();
    const hasJoins = Boolean(joinSet && joinSet.joins.length > 0);
    const baseAlias = hasJoins ? "_base" : undefined;
    const colOf = (physicalColumn: string): string =>
      baseAlias ? `"${baseAlias}"."${physicalColumn}"` : `"${physicalColumn}"`;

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
      if (!isPhysicalField(field)) {
        throw new DataError(
          "INVALID_QUERY",
          `Virtual relation field "${g.field}" (${field.type}) cannot be used in groupBy.`,
        );
      }
      assertFieldReadable(user, field, "groupBy");

      const col = colOf(field.physicalColumn);
      validSortAliases.add(g.field);
      const dimExpr = buildDimensionExpr(col, field, g);
      selectParts.push(`${dimExpr.selectExpr} AS "${g.field}"`);
      if (dimExpr.groupExpr) {
        groupByExprs.push(dimExpr.groupExpr);
      }
      orderExprByAlias.set(g.field, dimExpr.groupExpr);
      cellKinds.set(g.field, dimExpr.kind);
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
          if (!isPhysicalField(field)) {
            throw new DataError(
              "INVALID_QUERY",
              `Virtual relation field "${m.field}" (${field.type}) cannot be used in aggregate metric.`,
            );
          }
          assertFieldReadable(user, field, "metric");
          const col = colOf(field.physicalColumn);
          selectParts.push(`COUNT(${col})::int AS "${m.alias}"`);
          orderExprByAlias.set(m.alias, `COUNT(${col})`);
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
      if (!isPhysicalField(field)) {
        throw new DataError(
          "INVALID_QUERY",
          `Virtual relation field "${m.field}" (${field.type}) cannot be used in aggregate metric.`,
        );
      }
      assertFieldReadable(user, field, "metric");

      const col = colOf(field.physicalColumn);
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

    const joinParams = joinSet?.params ?? [];
    const compiledFilter =
      input.filter !== undefined
        ? compileFilterAst(
            rt,
            input.filter,
            joinParams.length,
            hasJoins && joinSet
              ? { tableAlias: "_base", relationJoins: joinSet.joinsByRelationName }
              : undefined,
          )
        : undefined;

    let baseCondition: { sql: string; params: unknown[] } | undefined = compiledFilter
      ? { sql: compiledFilter.sql, params: [...joinParams, ...compiledFilter.params] }
      : joinParams.length > 0
        ? { sql: "", params: [...joinParams] }
        : undefined;

    if (rt.softDelete && input.archived !== "all") {
      const nextParamIdx = (baseCondition?.params.length ?? 0) + 1;
      const existsPrefix = input.archived === "only" ? "EXISTS" : "NOT EXISTS";
      const archiveSql = `${existsPrefix} (SELECT 1 FROM "_sys_record_archives" _ra WHERE _ra."model_id" = $${nextParamIdx} AND _ra."record_id" = ${colOf("id")})`;
      baseCondition =
        baseCondition && baseCondition.sql.length > 0
          ? {
              sql: `(${baseCondition.sql}) AND ${archiveSql}`,
              params: [...baseCondition.params, rt.modelId],
            }
          : {
              sql: archiveSql,
              params: [...(baseCondition?.params ?? []), rt.modelId],
            };
    }

    if (user) {
      const ruleCond = await compileRecordRuleCondition(
        this.db,
        rt,
        user,
        "read",
        companyId,
        baseCondition?.params.length ?? 0,
        baseAlias,
      );
      if (ruleCond) {
        baseCondition =
          baseCondition && baseCondition.sql.length > 0
            ? {
                sql: `(${baseCondition.sql}) AND (${ruleCond.sql})`,
                params: [...baseCondition.params, ...ruleCond.params],
              }
            : {
                sql: `(${ruleCond.sql})`,
                params: [...(baseCondition?.params ?? []), ...ruleCond.params],
              };
      }
    }

    const scoped = applyCompanyScope(rt, companyId, baseCondition, baseAlias);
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

    const fromSql =
      baseAlias && joinSet
        ? `"${rt.physicalSchema}"."${rt.physicalTable}" AS "${baseAlias}"${joinSet.joinSql}`
        : `"${rt.physicalSchema}"."${rt.physicalTable}"`;

    const queryParams = [...scoped.params, input.limit];
    const limitPlaceholder = `$${queryParams.length}`;
    const sqlText = `SELECT ${selectParts.join(", ")} FROM ${fromSql}${whereSql}${groupBySql}${orderBySql} LIMIT ${limitPlaceholder}`;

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
      const countSql = `SELECT COUNT(*)::int AS total FROM (SELECT 1 FROM ${fromSql}${whereSql}${groupBySql}) _agg`;
      const countRes = await trx.executeQuery<{ total: number }>(
        CompiledQuery.raw(countSql, [...scoped.params]),
      );
      totalGroups = countRes.rows[0]?.total ?? rows.length;
    }

    // Resolve human-readable display labels for any many_to_one groupBy dimensions.
    let groupLabels: Record<string, Record<string, string>> | undefined;
    const m2oGroupFields = input.groupBy
      .map((g) => rt.fieldsByApiName.get(g.field))
      .filter((f): f is RuntimeField => Boolean(f && f.type === "many_to_one"));

    if (m2oGroupFields.length > 0 && rows.length > 0) {
      const resolvedMap: Record<string, Record<string, string>> = {};
      for (const field of m2oGroupFields) {
        const keys = new Set<string>();
        for (const row of rows) {
          const val = row[field.apiName];
          if (typeof val === "string" && val.length > 0) {
            keys.add(val);
          }
        }
        if (keys.size === 0) continue;
        const labels = await this.resolveDimensionLabels(field, Array.from(keys), companyId, user);
        if (labels.size > 0) {
          resolvedMap[field.apiName] = Object.fromEntries(labels.entries());
        }
      }
      if (Object.keys(resolvedMap).length > 0) {
        groupLabels = resolvedMap;
      }
    }

    return {
      rows,
      totalGroups,
      ...(groupLabels ? { groupLabels } : {}),
    };
  }

  /**
   * Computes a 1D or 2D pivot matrix with row totals, column totals, grand total,
   * date buckets, M2O dimension label resolution, and full M32 enforcement.
   */
  async pivot(
    rt: ModelRuntime,
    companyId: string | null,
    rawInput: unknown,
    user?: AuthUser,
  ): Promise<PivotResult> {
    const parsed = PivotQueryInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new DataError(
        "VALIDATION_FAILED",
        parsed.error.issues[0]?.message ?? "Invalid pivot query.",
      );
    }
    const input = parsed.data;

    const rowField = rt.fieldsByApiName.get(input.row.field);
    if (!rowField) {
      throw new DataError(
        "INVALID_QUERY",
        `Unknown pivot row field "${input.row.field}" on model "${rt.modelApiName}".`,
      );
    }
    if (!isPhysicalField(rowField)) {
      throw new DataError(
        "INVALID_QUERY",
        `Virtual relation field "${input.row.field}" (${rowField.type}) cannot be used as pivot row.`,
      );
    }
    assertFieldReadable(user, rowField, "row");

    let colField: RuntimeField | undefined;
    if (input.col) {
      colField = rt.fieldsByApiName.get(input.col.field);
      if (!colField) {
        throw new DataError(
          "INVALID_QUERY",
          `Unknown pivot column field "${input.col.field}" on model "${rt.modelApiName}".`,
        );
      }
      if (!isPhysicalField(colField)) {
        throw new DataError(
          "INVALID_QUERY",
          `Virtual relation field "${input.col.field}" (${colField.type}) cannot be used as pivot column.`,
        );
      }
      assertFieldReadable(user, colField, "column");
    }

    const measureField = input.measure.field
      ? rt.fieldsByApiName.get(input.measure.field)
      : undefined;
    if (input.measure.field && !measureField) {
      throw new DataError(
        "INVALID_QUERY",
        `Unknown pivot measure field "${input.measure.field}" on model "${rt.modelApiName}".`,
      );
    }
    if (measureField && !isPhysicalField(measureField)) {
      throw new DataError(
        "INVALID_QUERY",
        `Virtual relation field "${input.measure.field}" (${measureField.type}) cannot be used as pivot measure.`,
      );
    }
    if (measureField) {
      assertFieldReadable(user, measureField, "measure");
    }

    if (user && input.filter) {
      assertFilterFieldsReadable(user, rt, input.filter);
    }

    const groupByItems = input.col ? [input.row, input.col] : [input.row];
    const measureMetrics = [
      {
        fn: input.measure.fn,
        ...(input.measure.field ? { field: input.measure.field } : {}),
        alias: "pivot_val",
      },
      { fn: "count" as const, alias: "pivot_cnt" },
    ];

    const distinctCol = Boolean(input.col && input.col.field !== input.row.field);

    const [matrixAgg, rowTotalAgg, colTotalAgg, grandTotalAgg] = await withCompanyDbContext(
      {
        db: this.db,
        dataDb: this.dataDb,
        companyId: rt.scope === "company" ? companyId : null,
      },
      async (trx) => {
        const baseGroupBy = distinctCol ? groupByItems : [input.row];
        const m = await this.aggregateInExecutor(
          trx,
          rt,
          companyId,
          {
            groupBy: baseGroupBy,
            metrics: measureMetrics,
            ...(input.filter ? { filter: input.filter } : {}),
            archived: input.archived,
            limit: Math.min(input.limit, 200),
          },
          user,
        );
        const rTot = await this.aggregateInExecutor(
          trx,
          rt,
          companyId,
          {
            groupBy: [input.row],
            metrics: measureMetrics,
            ...(input.filter ? { filter: input.filter } : {}),
            archived: input.archived,
            limit: Math.min(input.limit, 200),
          },
          user,
        );
        const cTot =
          distinctCol && input.col
            ? await this.aggregateInExecutor(
                trx,
                rt,
                companyId,
                {
                  groupBy: [input.col],
                  metrics: measureMetrics,
                  ...(input.filter ? { filter: input.filter } : {}),
                  archived: input.archived,
                  limit: Math.min(input.limit, 200),
                },
                user,
              )
            : null;
        const gTot = await this.aggregateInExecutor(
          trx,
          rt,
          companyId,
          {
            groupBy: [],
            metrics: measureMetrics,
            ...(input.filter ? { filter: input.filter } : {}),
            archived: input.archived,
            limit: 1,
          },
          user,
        );
        return [m, rTot, cTot, gTot] as const;
      },
    );

    const toKey = (raw: unknown): string => {
      if (raw === null || raw === undefined || raw === "") {
        return UNASSIGNED_KEY;
      }
      return String(raw);
    };

    const rowKeysSet = new Set<string>();
    const colKeysSet = new Set<string>();
    const cells: PivotCell[] = [];

    for (const row of matrixAgg.rows) {
      const rKey = toKey(row[input.row.field]);
      const cKey = input.col ? toKey(row[input.col.field]) : null;
      rowKeysSet.add(rKey);
      if (cKey !== null) {
        colKeysSet.add(cKey);
      }
      cells.push({
        rowKey: rKey,
        colKey: cKey,
        value: toFiniteNumber(row.pivot_val),
        count: toFiniteNumber(row.pivot_cnt) ?? 0,
      });
    }

    const rowTotals: Record<string, number | null> = {};
    for (const r of rowTotalAgg.rows) {
      const rKey = toKey(r[input.row.field]);
      rowKeysSet.add(rKey);
      rowTotals[rKey] = toFiniteNumber(r.pivot_val);
    }

    const colTotals: Record<string, number | null> = {};
    if (colTotalAgg && input.col) {
      for (const c of colTotalAgg.rows) {
        const cKey = toKey(c[input.col.field]);
        colKeysSet.add(cKey);
        colTotals[cKey] = toFiniteNumber(c.pivot_val);
      }
    }

    const grandRow = grandTotalAgg.rows[0];
    const grandTotal = grandRow ? toFiniteNumber(grandRow.pivot_val) : null;
    const totalCount = grandRow ? (toFiniteNumber(grandRow.pivot_cnt) ?? 0) : 0;

    const rowLabels = await this.resolveDimensionLabels(
      rowField,
      Array.from(rowKeysSet),
      companyId,
      user,
    );
    const colLabels = colField
      ? await this.resolveDimensionLabels(colField, Array.from(colKeysSet), companyId, user)
      : new Map<string, string>();

    const rows: PivotAxisItem[] = Array.from(rowKeysSet)
      .sort((a, b) => a.localeCompare(b))
      .map((key) => ({ key, label: rowLabels.get(key) ?? (key === UNASSIGNED_KEY ? "" : key) }));

    const cols: PivotAxisItem[] = input.col
      ? Array.from(colKeysSet)
          .sort((a, b) => a.localeCompare(b))
          .map((key) => ({
            key,
            label: colLabels.get(key) ?? (key === UNASSIGNED_KEY ? "" : key),
          }))
      : [];

    return {
      rows,
      cols,
      cells,
      rowTotals,
      colTotals,
      grandTotal,
      totalCount,
    };
  }

  private async resolveDimensionLabels(
    field: RuntimeField,
    keys: readonly string[],
    companyId: string | null,
    user?: AuthUser,
  ): Promise<Map<string, string>> {
    const labels = new Map<string, string>();
    const nonNullKeys = keys.filter((k) => k !== UNASSIGNED_KEY);
    if (nonNullKeys.length === 0) {
      return labels;
    }

    if (field.type === "select") {
      const options = Array.isArray(field.config.options) ? field.config.options : [];
      for (const opt of options) {
        if (typeof opt === "object" && opt !== null && "value" in opt && "label" in opt) {
          const val = (opt as { value?: unknown; label?: unknown }).value;
          const lbl = (opt as { value?: unknown; label?: unknown }).label;
          if (typeof val === "string" && typeof lbl === "string") {
            labels.set(val, lbl);
          }
        }
      }
      return labels;
    }

    if (field.type !== "many_to_one" || !field.relation || !this.cache) {
      return labels;
    }

    const targetRt = await this.cache.getById(this.db, field.relation.targetModelId);
    if (!targetRt) {
      return labels;
    }

    if (user) {
      const allowed = await this.permissions.hasPermission(user, targetRt.modelId, "read");
      if (!allowed) {
        return labels;
      }
    }

    if (targetRt.scope === "company" && !companyId) {
      return labels;
    }

    const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const validIds = nonNullKeys.filter((k) => uuidRe.test(k));
    if (validIds.length === 0) {
      return labels;
    }

    let condSql = '"id" = ANY($1::uuid[])';
    const condParams: unknown[] = [validIds];
    if (user) {
      const ruleCond = await compileRecordRuleCondition(
        this.db,
        targetRt,
        user,
        "read",
        companyId,
        condParams.length,
      );
      if (ruleCond) {
        condSql = `${condSql} AND (${ruleCond.sql})`;
        condParams.push(...ruleCond.params);
      }
    }

    const scoped = applyCompanyScope(targetRt, companyId, { sql: condSql, params: condParams });
    const sqlText = `SELECT ${selectColumnsSql(targetRt)} FROM ${tableRefSql(targetRt)} WHERE ${scoped.sql}`;

    const res = await withCompanyDbContext(
      {
        db: this.db,
        dataDb: this.dataDb,
        companyId: targetRt.scope === "company" ? companyId : null,
      },
      (trx) => trx.executeQuery<Record<string, unknown>>(CompiledQuery.raw(sqlText, scoped.params)),
    );

    const displayField = targetRt.displayFieldId
      ? targetRt.fieldsById.get(targetRt.displayFieldId)
      : (targetRt.fields.find((f) => f.apiName === "name" && f.type === "text") ??
        targetRt.fields.find((f) => f.type === "text"));

    for (const rawRow of res.rows) {
      const serialized = serializeRow(rawRow, targetRt);
      const safe = user ? stripUnreadableRecord(user, targetRt, serialized) : serialized;
      let label: string | null = null;
      if (targetRt.displayTemplate) {
        label = formatDisplayTemplate(
          targetRt.displayTemplate,
          safe,
          targetRt.fields.map((f) => ({ apiName: f.apiName, type: f.type })),
        );
      }
      if (!label && displayField) {
        const v = safe[displayField.apiName];
        if (typeof v === "string" && v.trim().length > 0) {
          label = v.trim();
        }
      }
      if (label) {
        labels.set(serialized.id, label);
      }
    }

    return labels;
  }
}
