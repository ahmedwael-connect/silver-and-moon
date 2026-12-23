import {
  ARCHIVED_FILTER_VALUES,
  type ArchivedFilter,
  type AuthUser,
  type DataPageMeta,
  type DataRecord,
  FilterNodeSchema,
  type ListDataResponse,
  MAX_SEARCH_QUERY_LENGTH,
} from "@erp/shared";
import { CompiledQuery } from "kysely";
import type { DbClient } from "../db/client.js";
import { withCompanyDbContext } from "../db/rls.js";
import type { DbExecutor } from "../metadata/repository.js";
import { DataError } from "./errors.js";
import {
  parseAndCompileFilter,
  parseExpand,
  parseFieldsProjection,
  parsePagination,
  parseSort,
} from "./filter.js";
import {
  assertFilterFieldsReadable,
  assertSortFieldsReadable,
  canReadField,
  stripUnreadableRecord,
} from "./field-acl.js";
import { compileRecordRuleCondition } from "./record-rules.js";
import { getReadableTargetSearchField, RelationJoinBuilder } from "./relation-joins.js";
import { hydrateListRelations, hydrateRecordRelations } from "./relations.js";
import {
  isPhysicalField,
  type ModelRuntime,
  type ModelRuntimeCache,
  type RuntimeField,
} from "./runtime.js";
import { applyCompanyScope } from "./scope.js";
import { buildTextSearchClause, type ExtraSearchTarget } from "./search.js";
import {
  assertValidUuid,
  selectColumnsSql,
  serializeRow,
  tableRefSql,
  withRebuildRetry,
} from "./service.js";

export interface ListQueryInput {
  filter?: string;
  sort?: string;
  limit?: unknown;
  offset?: unknown;
  withTotal?: unknown;
  fields?: string;
  expand?: string;
  archived?: string;
  q?: string;
}

function parseArchivedFilter(raw: unknown): ArchivedFilter {
  if (raw === undefined || raw === null || raw === "") {
    return "active";
  }
  if (typeof raw === "string" && (ARCHIVED_FILTER_VALUES as readonly string[]).includes(raw)) {
    return raw as ArchivedFilter;
  }
  throw new DataError(
    "INVALID_QUERY",
    `Invalid archived filter "${String(raw)}". Expected one of: ${ARCHIVED_FILTER_VALUES.join(", ")}`,
  );
}

export type ExpandAuthorizer = (targetModelId: string) => Promise<void>;

export class QueryService {
  constructor(
    private readonly db: DbExecutor,
    private readonly cache: ModelRuntimeCache,
    private readonly logError?: (err: unknown) => void,
    private readonly dataDb?: DbClient,
  ) {}

  async listRecords(
    appApiName: string,
    modelApiName: string,
    query: ListQueryInput,
    authorizeExpandTarget?: ExpandAuthorizer,
    preResolvedRuntime?: ModelRuntime,
    companyId: string | null = null,
    user?: AuthUser,
  ): Promise<ListDataResponse> {
    if (query.q !== undefined && query.q.length > MAX_SEARCH_QUERY_LENGTH) {
      throw new DataError(
        "VALIDATION_FAILED",
        `Search query must be at most ${MAX_SEARCH_QUERY_LENGTH} characters`,
      );
    }

    const runtime = preResolvedRuntime ?? (await this.resolveRuntime(appApiName, modelApiName));

    const { rows, total, limit, offset, selectedFields, expandFields, activeRuntime } =
      await withRebuildRetry(
        this.db,
        this.cache,
        runtime,
        "read",
        async (rt) => {
          let parsedFilterAst = null as
            ReturnType<typeof FilterNodeSchema.safeParse>["data"] | null;
          if (query.filter !== undefined && query.filter !== "") {
            try {
              const parsedJson = JSON.parse(query.filter) as unknown;
              const parsedAst = FilterNodeSchema.safeParse(parsedJson);
              if (parsedAst.success) {
                parsedFilterAst = parsedAst.data;
                if (user) {
                  assertFilterFieldsReadable(user, rt, parsedAst.data);
                }
              }
            } catch (err) {
              if (err instanceof DataError) {
                throw err;
              }
            }
          }
          if (user) {
            assertSortFieldsReadable(user, rt, query.sort);
          }

          const sortKeys = parseSort(rt, query.sort);
          const paging = parsePagination(query);
          const selected = parseFieldsProjection(rt, query.fields);
          const expand = parseExpand(rt, query.expand);
          const archivedFilter = parseArchivedFilter(query.archived);

          if (authorizeExpandTarget) {
            for (const expField of expand) {
              if (expField.relation) {
                await authorizeExpandTarget(expField.relation.targetModelId);
              }
            }
          }

          const joinBuilder = new RelationJoinBuilder({
            db: this.db,
            cache: this.cache,
            runtime: rt,
            companyId,
            ...(user ? { user } : {}),
            ...(authorizeExpandTarget ? { authorizeTargetModel: authorizeExpandTarget } : {}),
            baseAlias: "_base",
          });

          if (parsedFilterAst) {
            await joinBuilder.registerFromFilterAst(parsedFilterAst);
          }

          const extraSearchTargets: ExtraSearchTarget[] = [];
          if (query.q !== undefined && query.q.trim().length > 0) {
            const m2oFields = rt.fields.filter(
              (f) => f.type === "many_to_one" && f.relation && (!user || canReadField(user, f)),
            );
            for (const m2o of m2oFields) {
              const joined = await joinBuilder.ensureJoin(m2o, { strict: false });
              if (!joined) continue;
              const searchField = getReadableTargetSearchField(joined.targetRuntime, user);
              if (searchField) {
                extraSearchTargets.push({ alias: joined.alias, field: searchField });
              }
            }
          }

          const joinSet = joinBuilder.build();
          const hasJoins = joinSet.joins.length > 0;
          const baseAlias = hasJoins ? "_base" : undefined;

          const compiledFilter = parseAndCompileFilter(
            rt,
            query.filter,
            joinSet.params.length,
            hasJoins
              ? { tableAlias: "_base", relationJoins: joinSet.joinsByRelationName }
              : undefined,
          );

          let baseCondition: { sql: string; params: unknown[] } | undefined = compiledFilter
            ? { sql: compiledFilter.sql, params: [...joinSet.params, ...compiledFilter.params] }
            : joinSet.params.length > 0
              ? { sql: "", params: [...joinSet.params] }
              : undefined;

          const searchClause =
            query.q !== undefined
              ? buildTextSearchClause(
                  rt,
                  query.q,
                  baseCondition?.params.length ?? 0,
                  baseAlias,
                  extraSearchTargets,
                  user,
                )
              : null;

          if (searchClause) {
            baseCondition =
              baseCondition && baseCondition.sql.length > 0
                ? {
                    sql: `(${baseCondition.sql}) AND ${searchClause.sql}`,
                    params: [...baseCondition.params, ...searchClause.params],
                  }
                : {
                    sql: searchClause.sql,
                    params: [...(baseCondition?.params ?? []), ...searchClause.params],
                  };
          }

          if (rt.softDelete && archivedFilter !== "all") {
            const nextParamIdx = (baseCondition?.params.length ?? 0) + 1;
            const existsPrefix = archivedFilter === "only" ? "EXISTS" : "NOT EXISTS";
            const idRef = baseAlias ? `"${baseAlias}"."id"` : '"id"';
            const archiveSql = `${existsPrefix} (SELECT 1 FROM "_sys_record_archives" _ra WHERE _ra."model_id" = $${nextParamIdx} AND _ra."record_id" = ${idRef})`;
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
          const baseOrderSql = sortKeys
            .map((k) => {
              const colRef = baseAlias
                ? `"${baseAlias}"."${k.physicalColumn}"`
                : `"${k.physicalColumn}"`;
              return `${colRef} ${k.direction.toUpperCase()}`;
            })
            .join(", ");
          const hasExplicitSort = query.sort !== undefined && query.sort.trim().length > 0;
          const orderSql =
            searchClause?.scoreSql && !hasExplicitSort
              ? `${searchClause.scoreSql} DESC, ${baseOrderSql}`
              : baseOrderSql;

          const fromSql = baseAlias
            ? `${tableRefSql(rt)} AS "${baseAlias}"${joinSet.joinSql}`
            : tableRefSql(rt);

          const listParams = [...scoped.params];
          listParams.push(paging.limit + 1);
          const limitPlaceholder = `$${listParams.length}`;
          listParams.push(paging.offset);
          const offsetPlaceholder = `$${listParams.length}`;

          return withCompanyDbContext(
            {
              db: this.db,
              dataDb: this.dataDb,
              companyId: rt.scope === "company" ? companyId : null,
            },
            async (trx) => {
              const listSql = `SELECT ${selectColumnsSql(rt, baseAlias)} FROM ${fromSql}${whereSql} ORDER BY ${orderSql} LIMIT ${limitPlaceholder} OFFSET ${offsetPlaceholder}`;
              const listRes = await trx.executeQuery<Record<string, unknown>>(
                CompiledQuery.raw(listSql, listParams),
              );

              let totalCount: number | undefined;
              if (paging.withTotal) {
                const countSql = `SELECT count(*)::int as total FROM ${fromSql}${whereSql}`;
                const countRes = await trx.executeQuery<{ total: number }>(
                  CompiledQuery.raw(countSql, scoped.params),
                );
                totalCount = countRes.rows[0]?.total ?? 0;
              }

              return {
                rows: listRes.rows,
                total: totalCount,
                limit: paging.limit,
                offset: paging.offset,
                selectedFields: selected,
                expandFields: expand,
                activeRuntime: rt,
              };
            },
          );
        },
        this.logError,
      );

    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;

    let archiveDatesById: Map<string, Date> | null = null;
    if (activeRuntime.softDelete && pageRows.length > 0) {
      const ids = pageRows.map((r) => String(r.id));
      const archiveRows = await this.db
        .selectFrom("_sys_record_archives")
        .select(["record_id", "archived_at"])
        .where("model_id", "=", activeRuntime.modelId)
        .where("record_id", "in", ids)
        .execute();
      archiveDatesById = new Map(archiveRows.map((a) => [a.record_id, a.archived_at]));
    }

    const rawRecords = pageRows.map((row) =>
      serializeRow(
        archiveDatesById
          ? { ...row, archived_at: archiveDatesById.get(String(row.id)) ?? null }
          : row,
        activeRuntime,
        selectedFields,
      ),
    );
    const records = user
      ? rawRecords.map((rec) => stripUnreadableRecord(user, activeRuntime, rec))
      : rawRecords;

    if (expandFields.length > 0 && records.length > 0) {
      await this.applyExpand(records, expandFields, selectedFields, companyId, user);
    }

    if (records.length > 0 && activeRuntime.fields.some((f) => !isPhysicalField(f))) {
      await withCompanyDbContext(
        {
          db: this.db,
          dataDb: this.dataDb,
          companyId: activeRuntime.scope === "company" ? companyId : null,
        },
        (trx) =>
          hydrateListRelations({
            trx,
            cache: this.cache,
            runtime: activeRuntime,
            records,
            companyId,
            authorizeRead: authorizeExpandTarget,
            selectedFields,
            user,
          }),
      );
    }

    const page: DataPageMeta = {
      limit,
      offset,
      hasMore,
      ...(total !== undefined ? { total } : {}),
    };

    return { data: records, page };
  }

  async getRecord(
    appApiName: string,
    modelApiName: string,
    id: string,
    options?: { fields?: string; expand?: string },
    authorizeExpandTarget?: ExpandAuthorizer,
    preResolvedRuntime?: ModelRuntime,
    companyId: string | null = null,
    user?: AuthUser,
  ): Promise<DataRecord> {
    assertValidUuid(id);
    const runtime = preResolvedRuntime ?? (await this.resolveRuntime(appApiName, modelApiName));

    const { row, selectedFields, expandFields, activeRuntime } = await withRebuildRetry(
      this.db,
      this.cache,
      runtime,
      "read",
      async (rt) => {
        const selected = parseFieldsProjection(rt, options?.fields);
        const expand = parseExpand(rt, options?.expand);

        if (authorizeExpandTarget) {
          for (const expField of expand) {
            if (expField.relation) {
              await authorizeExpandTarget(expField.relation.targetModelId);
            }
          }
        }

        return withCompanyDbContext(
          {
            db: this.db,
            dataDb: this.dataDb,
            companyId: rt.scope === "company" ? companyId : null,
          },
          async (trx) => {
            let condSql = '"id" = $1';
            const condParams: unknown[] = [id];
            if (user) {
              const ruleCond = await compileRecordRuleCondition(
                this.db,
                rt,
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
            const scoped = applyCompanyScope(rt, companyId, { sql: condSql, params: condParams });
            const sqlText = `SELECT ${selectColumnsSql(rt)} FROM ${tableRefSql(rt)} WHERE ${scoped.sql}`;
            const result = await trx.executeQuery<Record<string, unknown>>(
              CompiledQuery.raw(sqlText, scoped.params),
            );
            const found = result.rows[0];
            if (!found) {
              throw new DataError("RECORD_NOT_FOUND", `Record "${id}" not found`);
            }

            return {
              row: found,
              selectedFields: selected,
              expandFields: expand,
              activeRuntime: rt,
            };
          },
        );
      },
      this.logError,
    );

    let rowWithArchive = row;
    if (activeRuntime.softDelete) {
      const archiveRow = await this.db
        .selectFrom("_sys_record_archives")
        .select("archived_at")
        .where("model_id", "=", activeRuntime.modelId)
        .where("record_id", "=", id)
        .executeTakeFirst();
      rowWithArchive = { ...row, archived_at: archiveRow?.archived_at ?? null };
    }

    const rawRecord = serializeRow(rowWithArchive, activeRuntime, selectedFields);
    const record = user ? stripUnreadableRecord(user, activeRuntime, rawRecord) : rawRecord;
    if (expandFields.length > 0) {
      await this.applyExpand([record], expandFields, selectedFields, companyId, user);
    }

    if (activeRuntime.fields.some((f) => !isPhysicalField(f))) {
      await withCompanyDbContext(
        {
          db: this.db,
          dataDb: this.dataDb,
          companyId: activeRuntime.scope === "company" ? companyId : null,
        },
        (trx) =>
          hydrateRecordRelations({
            trx,
            cache: this.cache,
            runtime: activeRuntime,
            record,
            companyId,
            authorizeRead: authorizeExpandTarget,
            selectedFields,
            user,
          }),
      );
    }
    return record;
  }

  private async resolveRuntime(appApiName: string, modelApiName: string): Promise<ModelRuntime> {
    const runtime = await this.cache.resolveByApiName(this.db, appApiName, modelApiName);
    if (!runtime) {
      throw new DataError("MODEL_NOT_FOUND", `Model "${appApiName}.${modelApiName}" not found`);
    }
    return runtime;
  }

  private async applyExpand(
    records: DataRecord[],
    expandFields: readonly RuntimeField[],
    selectedFields: Set<string> | null,
    companyId: string | null = null,
    user?: AuthUser,
  ): Promise<void> {
    for (const expField of expandFields) {
      if (selectedFields && !selectedFields.has(expField.apiName)) {
        continue;
      }
      if (!expField.relation) {
        continue;
      }

      const targetRt = await this.cache.getById(this.db, expField.relation.targetModelId);
      if (!targetRt) {
        for (const rec of records) {
          rec[expField.apiName] = null;
        }
        continue;
      }

      const idSet = new Set<string>();
      for (const rec of records) {
        const val = rec[expField.apiName];
        if (typeof val === "string") {
          idSet.add(val);
        }
      }

      if (idSet.size === 0) {
        continue;
      }

      const ids = Array.from(idSet);
      let condSql = '"id" = ANY($1::uuid[])';
      const condParams: unknown[] = [ids];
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
      const scoped = applyCompanyScope(targetRt, companyId, {
        sql: condSql,
        params: condParams,
      });
      const batchSql = `SELECT ${selectColumnsSql(targetRt)} FROM ${tableRefSql(targetRt)} WHERE ${scoped.sql}`;
      const batchRes = await withCompanyDbContext(
        {
          db: this.db,
          dataDb: this.dataDb,
          companyId: targetRt.scope === "company" ? companyId : null,
        },
        (trx) =>
          trx.executeQuery<Record<string, unknown>>(CompiledQuery.raw(batchSql, scoped.params)),
      );

      const targetById = new Map<string, DataRecord>();
      for (const row of batchRes.rows) {
        const serialized = serializeRow(row, targetRt);
        targetById.set(
          serialized.id,
          user ? stripUnreadableRecord(user, targetRt, serialized) : serialized,
        );
      }

      for (const rec of records) {
        const rawId = rec[expField.apiName];
        if (typeof rawId === "string") {
          rec[expField.apiName] = targetById.get(rawId) ?? null;
        } else {
          rec[expField.apiName] = null;
        }
      }
    }
  }
}
