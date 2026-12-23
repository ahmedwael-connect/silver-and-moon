import {
  type AuthUser,
  type GlobalSearchHit,
  type GlobalSearchResponse,
  MAX_SEARCH_QUERY_LENGTH,
  normalizeSearchText,
} from "@erp/shared";
import { type DbExecutor, parseStoredSettings } from "../metadata/repository.js";
import { DataError } from "./errors.js";
import { canReadField } from "./field-acl.js";
import { PermissionService } from "./permissions.js";
import type { QueryService } from "./query.js";
import {
  assertPhysicalIdentifier,
  type ModelRuntime,
  type ModelRuntimeCache,
  type RuntimeField,
} from "./runtime.js";

export interface CompiledTextSearch {
  sql: string;
  params: unknown[];
  scoreSql: string | null;
}

export interface ExtraSearchTarget {
  alias: string;
  field: RuntimeField;
}

/**
 * Builds a parameterized SQL WHERE predicate and relevance score expression
 * across all active `text` fields on `runtime` (and optional 1-hop M2O display fields)
 * using `public.sm_normalize_search` and `pg_trgm` `public.word_similarity`.
 */
export function buildTextSearchClause(
  runtime: ModelRuntime,
  rawQuery: string,
  startParamIndex: number,
  tableAlias?: string,
  extraTargets?: readonly ExtraSearchTarget[],
  user?: AuthUser,
): CompiledTextSearch | null {
  const norm = normalizeSearchText(rawQuery);
  if (norm.length === 0) {
    return null;
  }

  const textFields = runtime.fields.filter(
    (f) => f.type === "text" && (!user || canReadField(user, f)),
  );
  const extra = extraTargets ?? [];
  if (textFields.length === 0 && extra.length === 0) {
    return {
      sql: "1 = 0",
      params: [],
      scoreSql: null,
    };
  }

  const escaped = norm.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
  const likePattern = `%${escaped}%`;

  const likeIdx = startParamIndex + 1;
  // Disable fuzzy trigram matching for queries containing digits (e.g. SKU-001, E2E-AR-01)
  // so code/ID searches do not fuzzy-match sibling numbers like SKU-002 or E2E-EN-02.
  const useFuzzy = norm.length >= 3 && !/\d/.test(norm);
  const normIdx = startParamIndex + 2;
  const params: unknown[] = useFuzzy ? [likePattern, norm] : [likePattern];

  const fieldPredicates: string[] = [];
  const likePredicates: string[] = [];
  const simExprs: string[] = [];

  const allTargets: Array<{ alias?: string; col: string }> = [
    ...textFields.map((field) => ({
      ...(tableAlias ? { alias: tableAlias } : {}),
      col: assertPhysicalIdentifier(field.physicalColumn),
    })),
    ...extra.map((t) => ({
      alias: t.alias,
      col: assertPhysicalIdentifier(t.field.physicalColumn),
    })),
  ];

  for (const target of allTargets) {
    const colRef = target.alias ? `"${target.alias}"."${target.col}"` : `"${target.col}"`;
    const normCol = `public.sm_normalize_search(COALESCE(${colRef}, ''))`;
    const likeExpr = `${normCol} LIKE $${likeIdx} ESCAPE '\\'`;
    likePredicates.push(likeExpr);

    if (useFuzzy) {
      const simExpr = `public.word_similarity($${normIdx}, ${normCol})`;
      simExprs.push(simExpr);
      fieldPredicates.push(`(${likeExpr} OR ${simExpr} >= 0.35)`);
    } else {
      fieldPredicates.push(likeExpr);
    }
  }

  const likeOrs = likePredicates.join(" OR ");
  const scoreSql = useFuzzy
    ? `CASE WHEN (${likeOrs}) THEN 2.0 ELSE GREATEST(0.0, ${simExprs.join(", ")}) END`
    : `CASE WHEN (${likeOrs}) THEN 2.0 ELSE 0.0 END`;

  return {
    sql: `(${fieldPredicates.join(" OR ")})`,
    params,
    scoreSql,
  };
}

function trigrams(text: string): Set<string> {
  const padded = `  ${text} `;
  const set = new Set<string>();
  for (let i = 0; i <= padded.length - 3; i += 1) {
    set.add(padded.slice(i, i + 3));
  }
  return set;
}

function approxWordSimilarity(queryNorm: string, valueNorm: string): number {
  const qSet = trigrams(queryNorm);
  if (qSet.size === 0) return 0;
  let best = 0;
  for (const word of valueNorm.split(" ")) {
    if (!word) continue;
    const wSet = trigrams(word);
    let intersection = 0;
    for (const g of qSet) {
      if (wSet.has(g)) intersection += 1;
    }
    const union = qSet.size + wSet.size - intersection;
    const sim = union > 0 ? intersection / union : 0;
    if (sim > best) best = sim;
  }
  return best;
}

export class GlobalSearchService {
  private readonly permissions: PermissionService;

  constructor(
    private readonly db: DbExecutor,
    private readonly cache: ModelRuntimeCache,
    private readonly queries: QueryService,
  ) {
    this.permissions = new PermissionService(db);
  }

  async search(
    user: AuthUser,
    companyId: string | null,
    rawQuery: string,
    limit = 20,
  ): Promise<GlobalSearchResponse> {
    if (
      typeof rawQuery !== "string" ||
      rawQuery.trim().length === 0 ||
      rawQuery.length > MAX_SEARCH_QUERY_LENGTH
    ) {
      throw new DataError(
        "VALIDATION_FAILED",
        `Search query must be between 1 and ${MAX_SEARCH_QUERY_LENGTH} characters`,
      );
    }

    const normQuery = normalizeSearchText(rawQuery);
    if (normQuery.length === 0) {
      throw new DataError("VALIDATION_FAILED", "Search query must contain searchable characters");
    }

    const clampedLimit = Math.min(Math.max(1, Math.floor(Number.isFinite(limit) ? limit : 20)), 50);

    const isAdmin = this.permissions.isAdmin(user);
    let readableModelIds: string[] | null = null;
    if (!isAdmin) {
      if (user.roles.length === 0) {
        return { query: rawQuery, data: [] };
      }
      const permRows = await this.db
        .selectFrom("_sys_permissions")
        .select("model_id")
        .where("role", "in", user.roles)
        .where("can_read", "=", true)
        .execute();
      readableModelIds = Array.from(new Set(permRows.map((r) => r.model_id)));
      if (readableModelIds.length === 0) {
        return { query: rawQuery, data: [] };
      }
    }

    let modelQuery = this.db
      .selectFrom("_sys_models as m")
      .innerJoin("_sys_apps as a", "a.id", "m.app_id")
      .select([
        "m.id as model_id",
        "m.api_name as model_api_name",
        "m.label as model_label",
        "m.scope as scope",
        "m.settings as settings",
        "a.api_name as app_api_name",
        "a.label as app_label",
      ])
      .where("m.status", "=", "active")
      .where("a.installed_state", "=", "installed")
      .orderBy("a.api_name", "asc")
      .orderBy("m.api_name", "asc");

    if (readableModelIds !== null) {
      modelQuery = modelQuery.where("m.id", "in", readableModelIds);
    }

    const models = await modelQuery.execute();
    const hits: GlobalSearchHit[] = [];

    for (const model of models) {
      if (model.scope === "company" && !companyId) {
        continue;
      }

      const runtime = await this.cache.resolveByApiName(
        this.db,
        model.app_api_name,
        model.model_api_name,
      );
      if (!runtime) {
        continue;
      }

      const textFields = runtime.fields.filter((f) => f.type === "text" && canReadField(user, f));
      if (textFields.length === 0) {
        continue;
      }

      let result: Awaited<ReturnType<QueryService["listRecords"]>>;
      try {
        result = await this.queries.listRecords(
          model.app_api_name,
          model.model_api_name,
          { q: rawQuery, limit: 5, archived: "active" },
          undefined,
          runtime,
          companyId,
          user,
        );
      } catch (err) {
        if (
          err instanceof DataError &&
          (err.code === "MODEL_CHANGED" ||
            err.code === "MODEL_NOT_FOUND" ||
            err.code === "NO_COMPANY_ACCESS" ||
            err.code === "PERMISSION_DENIED")
        ) {
          continue;
        }
        throw err;
      }

      const settings = parseStoredSettings(model.settings);
      const displayFieldRuntime = settings.displayFieldId
        ? runtime.fieldsById.get(settings.displayFieldId)
        : undefined;
      const displayField =
        displayFieldRuntime && canReadField(user, displayFieldRuntime)
          ? displayFieldRuntime.apiName
          : undefined;

      for (const record of result.data) {
        let displayLabel = record.id;
        if (displayField && record[displayField] !== null && record[displayField] !== undefined) {
          const val = String(record[displayField]).trim();
          if (val.length > 0) {
            displayLabel = val;
          }
        } else {
          for (const tf of textFields) {
            const raw = record[tf.apiName];
            if (typeof raw === "string" && raw.trim().length > 0) {
              displayLabel = raw.trim();
              break;
            }
          }
        }

        let matchedField = textFields[0]?.apiName ?? "id";
        let matchedValue = displayLabel;
        let bestScore = -1;

        for (const tf of textFields) {
          const rawVal = record[tf.apiName];
          if (typeof rawVal !== "string" || rawVal.length === 0) {
            continue;
          }
          const normVal = normalizeSearchText(rawVal);
          let score = 0;
          if (normVal.includes(normQuery)) {
            score = 2.0;
          } else if (normQuery.length >= 3) {
            score = Math.max(0.35, approxWordSimilarity(normQuery, normVal));
          }
          if (score > bestScore) {
            bestScore = score;
            matchedField = tf.apiName;
            matchedValue = rawVal;
          }
        }

        hits.push({
          appApiName: model.app_api_name,
          appLabel: model.app_label,
          modelApiName: model.model_api_name,
          modelLabel: model.model_label,
          recordId: record.id,
          displayLabel,
          matchedField,
          matchedValue,
          score: bestScore > 0 ? bestScore : 0.35,
        });
      }
    }

    hits.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const appCmp = a.appApiName.localeCompare(b.appApiName);
      if (appCmp !== 0) return appCmp;
      const modelCmp = a.modelApiName.localeCompare(b.modelApiName);
      if (modelCmp !== 0) return modelCmp;
      return a.recordId.localeCompare(b.recordId);
    });

    return {
      query: rawQuery,
      data: hits.slice(0, clampedLimit),
    };
  }
}
