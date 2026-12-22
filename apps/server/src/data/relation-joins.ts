import type { AuthUser, FilterNode } from "@erp/shared";
import type { DbExecutor } from "../metadata/repository.js";
import { DataError } from "./errors.js";
import { canReadField } from "./field-acl.js";
import { collectDotPathRelations, type ResolvedRelationJoin } from "./filter.js";
import { PermissionService } from "./permissions.js";
import { compileRecordRuleCondition } from "./record-rules.js";
import {
  assertPhysicalIdentifier,
  type ModelRuntime,
  type ModelRuntimeCache,
  type RuntimeField,
} from "./runtime.js";

export interface BuiltRelationJoinSet {
  joins: ResolvedRelationJoin[];
  joinsByRelationName: Map<string, ResolvedRelationJoin>;
  joinSql: string;
  params: unknown[];
}

export interface EnsureRelationJoinParams {
  db: DbExecutor;
  cache: ModelRuntimeCache;
  runtime: ModelRuntime;
  companyId: string | null;
  user?: AuthUser;
  authorizeTargetModel?: (targetModelId: string) => Promise<void>;
  baseAlias?: string;
}

/**
 * Deterministic SQL builder for 1-hop many_to_one LEFT JOIN clauses (_rel_0, _rel_1, ...).
 * Enforces target model read permission, company scope, and M32 row-level read record rules.
 */
export class RelationJoinBuilder {
  private readonly joins: ResolvedRelationJoin[] = [];
  private readonly byName = new Map<string, ResolvedRelationJoin>();
  private readonly sqlParts: string[] = [];
  private readonly params: unknown[] = [];
  private readonly permissions: PermissionService;
  private readonly baseAlias: string;

  constructor(private readonly ctx: EnsureRelationJoinParams) {
    this.permissions = new PermissionService(ctx.db);
    this.baseAlias = ctx.baseAlias ?? "_base";
  }

  get hasJoins(): boolean {
    return this.joins.length > 0;
  }

  getParamCount(): number {
    return this.params.length;
  }

  getByName(): ReadonlyMap<string, ResolvedRelationJoin> {
    return this.byName;
  }

  build(): BuiltRelationJoinSet {
    return {
      joins: this.joins,
      joinsByRelationName: this.byName,
      joinSql: this.sqlParts.length > 0 ? ` ${this.sqlParts.join(" ")}` : "",
      params: this.params,
    };
  }

  /**
   * Registers a 1-hop M2O relation join. If `strict` is false and the actor cannot
   * read the target model, returns null instead of throwing (used for `?q=` search).
   */
  async ensureJoin(
    relationField: RuntimeField,
    options?: { strict?: boolean; checkTargetField?: string },
  ): Promise<ResolvedRelationJoin | null> {
    const strict = options?.strict ?? true;

    if (relationField.type !== "many_to_one" || !relationField.relation) {
      if (strict) {
        throw new DataError(
          "INVALID_QUERY",
          `Field "${relationField.apiName}" is not a many_to_one relation and cannot be joined.`,
        );
      }
      return null;
    }

    let entry = this.byName.get(relationField.apiName);
    if (!entry) {
      const targetRuntime = await this.ctx.cache.getById(
        this.ctx.db,
        relationField.relation.targetModelId,
      );
      if (!targetRuntime) {
        if (strict) {
          throw new DataError(
            "INVALID_QUERY",
            `Target model for relation "${relationField.apiName}" was not found.`,
          );
        }
        return null;
      }

      if (this.ctx.user) {
        if (this.ctx.authorizeTargetModel) {
          try {
            await this.ctx.authorizeTargetModel(targetRuntime.modelId);
          } catch (err) {
            if (!strict && err instanceof DataError && err.code === "PERMISSION_DENIED") {
              return null;
            }
            throw err;
          }
        } else {
          const canRead = await this.permissions.hasPermission(
            this.ctx.user,
            targetRuntime.modelId,
            "read",
          );
          if (!canRead) {
            if (strict) {
              throw new DataError(
                "PERMISSION_DENIED",
                `Read permission denied on related model "${targetRuntime.appApiName}.${targetRuntime.modelApiName}"`,
              );
            }
            return null;
          }
        }
      }

      if (targetRuntime.scope === "company" && !this.ctx.companyId) {
        if (strict) {
          throw new DataError(
            "NO_COMPANY_ACCESS",
            "An active company membership is required to access company-scoped related models",
          );
        }
        return null;
      }

      const alias = `_rel_${this.joins.length}`;
      const baseCol = assertPhysicalIdentifier(relationField.physicalColumn);
      const targetSchema = assertPhysicalIdentifier(targetRuntime.physicalSchema);
      const targetTable = assertPhysicalIdentifier(targetRuntime.physicalTable);

      const onParts: string[] = [`"${alias}"."id" = "${this.baseAlias}"."${baseCol}"`];

      if (targetRuntime.scope === "company" && this.ctx.companyId) {
        this.params.push(this.ctx.companyId);
        onParts.push(`"${alias}"."company_id" = $${this.params.length}`);
      }

      if (this.ctx.user) {
        const ruleCond = await compileRecordRuleCondition(
          this.ctx.db,
          targetRuntime,
          this.ctx.user,
          "read",
          this.ctx.companyId,
          this.params.length,
          alias,
        );
        if (ruleCond) {
          onParts.push(`(${ruleCond.sql})`);
          this.params.push(...ruleCond.params);
        }
      }

      this.sqlParts.push(
        `LEFT JOIN "${targetSchema}"."${targetTable}" AS "${alias}" ON ${onParts.join(" AND ")}`,
      );

      entry = { alias, relationField, targetRuntime };
      this.joins.push(entry);
      this.byName.set(relationField.apiName, entry);
    }

    if (options?.checkTargetField && this.ctx.user) {
      const targetField = entry.targetRuntime.fieldsByApiName.get(options.checkTargetField);
      if (targetField && !canReadField(this.ctx.user, targetField)) {
        throw new DataError(
          "FIELD_ACCESS_DENIED",
          `Read access denied for filter field "${relationField.apiName}.${options.checkTargetField}"`,
          [
            {
              field: `${relationField.apiName}.${options.checkTargetField}`,
              code: "FIELD_ACCESS_DENIED",
              message: "Field is not readable",
            },
          ],
        );
      }
    }

    return entry;
  }

  /**
   * Registers all 1-hop M2O relations referenced by dot-paths in a FilterNode AST.
   */
  async registerFromFilterAst(ast: FilterNode): Promise<void> {
    const refs = collectDotPathRelations(ast);
    for (const ref of refs) {
      const relField = this.ctx.runtime.fieldsByApiName.get(ref.relationField);
      if (!relField) {
        throw new DataError(
          "INVALID_QUERY",
          `Unknown relation field "${ref.relationField}" in filter path "${ref.full}".`,
        );
      }
      if (relField.type !== "many_to_one" || !relField.relation) {
        throw new DataError(
          "INVALID_QUERY",
          `Field "${ref.relationField}" is not a many_to_one relation and cannot be filtered with "${ref.full}".`,
        );
      }
      if (this.ctx.user && !canReadField(this.ctx.user, relField)) {
        throw new DataError(
          "FIELD_ACCESS_DENIED",
          `Read access denied for filter field "${ref.relationField}"`,
          [
            {
              field: ref.full,
              code: "FIELD_ACCESS_DENIED",
              message: "Relation field is not readable",
            },
          ],
        );
      }
      await this.ensureJoin(relField, { strict: true, checkTargetField: ref.targetField });
    }
  }
}

/**
 * Picks the readable text display field(s) on a target runtime for 1-hop `?q=` search.
 */
export function getReadableTargetSearchField(
  targetRuntime: ModelRuntime,
  user?: AuthUser,
): RuntimeField | null {
  const isReadable = (f: RuntimeField): boolean => !user || canReadField(user, f);

  if (targetRuntime.displayFieldId) {
    const explicit = targetRuntime.fieldsById.get(targetRuntime.displayFieldId);
    if (explicit && explicit.type === "text" && isReadable(explicit)) {
      return explicit;
    }
  }

  const textFields = targetRuntime.fields
    .filter((f) => f.type === "text" && isReadable(f))
    .slice()
    .sort((a, b) =>
      a.position !== b.position ? a.position - b.position : a.apiName.localeCompare(b.apiName),
    );

  const exactName = textFields.find((f) => f.apiName === "name");
  if (exactName) {
    return exactName;
  }

  const firstRequired = textFields.find((f) => f.required);
  if (firstRequired) {
    return firstRequired;
  }

  return textFields[0] ?? null;
}
