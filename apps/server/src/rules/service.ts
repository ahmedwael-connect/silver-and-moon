import {
  type CreateRuleInput,
  ExpressionSyntaxError,
  extractExpressionFieldRefs,
  parseExpression,
  RuleCycleError,
  type RuleDto,
  type RuleKind,
  topologicalSortRules,
  type UiRuleEffect,
  type UpdateRuleInput,
} from "@erp/shared";
import type { DbClient } from "../db/client.js";
import { generateId } from "../metadata/ids.js";
import { assertPackageItemUnlocked } from "../packages/locks.js";
import { RuleError } from "./errors.js";

const SYSTEM_FIELD_NAMES = new Set([
  "id",
  "company_id",
  "companyId",
  "created_at",
  "createdAt",
  "updated_at",
  "updatedAt",
  "created_by",
  "createdBy",
  "updated_by",
  "updatedBy",
]);

function mapPgCode(err: unknown): string | undefined {
  if (typeof err === "object" && err !== null && "code" in err) {
    const code = (err as { code?: unknown }).code;
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
}

export interface ListRulesQuery {
  modelId?: string;
  kind?: RuleKind;
  enabled?: boolean;
  limit: number;
  offset: number;
  withTotal: boolean;
}

function toRuleDto(row: {
  id: string;
  app_id: string;
  model_id: string;
  name: string;
  label: string;
  kind: RuleKind;
  target_field: string | null;
  watch_field: string | null;
  expression: string;
  condition_expr: string | null;
  message: string | null;
  ui_effect: UiRuleEffect | null;
  package_managed?: boolean;
  enabled: boolean;
  revision: number;
  created_by: string | null;
  updated_by: string | null;
  created_at: Date;
  updated_at: Date;
}): RuleDto {
  return {
    id: row.id,
    appId: row.app_id,
    modelId: row.model_id,
    name: row.name,
    label: row.label,
    kind: row.kind,
    targetField: row.target_field,
    watchField: row.watch_field,
    expression: row.expression,
    conditionExpr: row.condition_expr,
    message: row.message,
    uiEffect: row.ui_effect,
    packageManaged: row.package_managed ?? false,
    enabled: row.enabled,
    revision: row.revision,
    createdBy: row.created_by,
    updatedBy: row.updated_by,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export class RuleService {
  constructor(private readonly db: DbClient) {}

  private async getActiveModelAndFields(modelId: string): Promise<{
    appId: string;
    activeFieldNames: Set<string>;
  }> {
    const model = await this.db
      .selectFrom("_sys_models")
      .select(["id", "app_id", "status"])
      .where("id", "=", modelId)
      .where("status", "=", "active")
      .executeTakeFirst();

    if (!model) {
      throw new RuleError("MODEL_NOT_FOUND", `Model "${modelId}" was not found`, 404);
    }

    const fields = await this.db
      .selectFrom("_sys_fields")
      .select(["api_name"])
      .where("model_id", "=", modelId)
      .where("status", "=", "active")
      .execute();

    return {
      appId: model.app_id,
      activeFieldNames: new Set(fields.map((f) => f.api_name)),
    };
  }

  private validateRuleDefinition(params: {
    activeFieldNames: Set<string>;
    kind: RuleKind;
    targetField: string | null;
    watchField: string | null;
    expression: string;
    conditionExpr: string | null;
    message: string | null;
    uiEffect: UiRuleEffect | null;
  }): void {
    const {
      activeFieldNames,
      kind,
      targetField,
      watchField,
      expression,
      conditionExpr,
      message,
      uiEffect,
    } = params;

    if (
      (kind === "default" ||
        kind === "computed" ||
        kind === "on_change" ||
        kind === "ui_condition") &&
      !targetField
    ) {
      throw new RuleError("INVALID_INPUT", `targetField is required for ${kind} rules`, 400);
    }
    if (kind === "on_change" && !watchField) {
      throw new RuleError("INVALID_INPUT", "watchField is required for on_change rules", 400);
    }
    if (kind === "validation" && !message) {
      throw new RuleError("INVALID_INPUT", "message is required for validation rules", 400);
    }
    if (kind === "ui_condition" && !uiEffect) {
      throw new RuleError("INVALID_INPUT", "uiEffect is required for ui_condition rules", 400);
    }

    if (targetField !== null) {
      if (SYSTEM_FIELD_NAMES.has(targetField)) {
        throw new RuleError(
          "INVALID_INPUT",
          `Rule cannot target system field "${targetField}"`,
          400,
        );
      }
      if (!activeFieldNames.has(targetField)) {
        throw new RuleError(
          "INVALID_INPUT",
          `Target field "${targetField}" does not exist on this model`,
          400,
        );
      }
    }

    if (watchField !== null) {
      if (SYSTEM_FIELD_NAMES.has(watchField)) {
        throw new RuleError("INVALID_INPUT", `Rule cannot watch system field "${watchField}"`, 400);
      }
      if (!activeFieldNames.has(watchField)) {
        throw new RuleError(
          "INVALID_INPUT",
          `Watch field "${watchField}" does not exist on this model`,
          400,
        );
      }
    }

    const validateExprAndRefs = (expr: string, label: string): void => {
      let ast;
      try {
        ast = parseExpression(expr);
      } catch (err) {
        if (err instanceof ExpressionSyntaxError) {
          throw new RuleError("RULE_EXPRESSION_INVALID", `${label}: ${err.message}`, 400);
        }
        throw err;
      }

      const refs = extractExpressionFieldRefs(ast);
      for (const ref of refs) {
        if (SYSTEM_FIELD_NAMES.has(ref)) {
          throw new RuleError(
            "RULE_EXPRESSION_INVALID",
            `${label}: expression cannot reference system field "${ref}"`,
            400,
          );
        }
        if (!activeFieldNames.has(ref)) {
          throw new RuleError("RULE_EXPRESSION_INVALID", `${label}: unknown field "${ref}"`, 400);
        }
      }
    };

    validateExprAndRefs(expression, "expression");
    if (conditionExpr !== null) {
      validateExprAndRefs(conditionExpr, "conditionExpr");
    }
  }

  private async assertNoCycle(params: {
    modelId: string;
    excludeRuleId?: string;
    candidate: {
      name: string;
      kind: RuleKind;
      targetField: string | null;
      watchField: string | null;
      expression: string;
      conditionExpr: string | null;
      enabled: boolean;
    };
  }): Promise<void> {
    if (
      !params.candidate.enabled ||
      (params.candidate.kind !== "computed" && params.candidate.kind !== "on_change")
    ) {
      return;
    }

    const existing = await this.db
      .selectFrom("_sys_rules")
      .select(["id", "name", "target_field", "watch_field", "expression", "condition_expr"])
      .where("model_id", "=", params.modelId)
      .where("enabled", "=", true)
      .where("kind", "in", ["computed", "on_change"])
      .execute();

    const rulesToCheck = existing
      .filter((r) => r.id !== params.excludeRuleId)
      .map((r) => ({
        name: r.name,
        targetField: r.target_field,
        watchField: r.watch_field,
        expression: r.expression,
        conditionExpr: r.condition_expr,
      }));

    rulesToCheck.push({
      name: params.candidate.name,
      targetField: params.candidate.targetField,
      watchField: params.candidate.watchField,
      expression: params.candidate.expression,
      conditionExpr: params.candidate.conditionExpr,
    });

    try {
      topologicalSortRules(rulesToCheck);
    } catch (err) {
      if (err instanceof RuleCycleError) {
        throw new RuleError("RULE_CYCLE_DETECTED", err.message, 400);
      }
      throw err;
    }
  }

  async listRules(
    query: ListRulesQuery,
  ): Promise<{ data: RuleDto[]; paging: { limit: number; offset: number; total?: number } }> {
    let base = this.db.selectFrom("_sys_rules");
    if (query.modelId !== undefined) {
      base = base.where("model_id", "=", query.modelId);
    }
    if (query.kind !== undefined) {
      base = base.where("kind", "=", query.kind);
    }
    if (query.enabled !== undefined) {
      base = base.where("enabled", "=", query.enabled);
    }

    const rows = await base
      .selectAll()
      .orderBy("name", "asc")
      .limit(query.limit)
      .offset(query.offset)
      .execute();

    let total: number | undefined;
    if (query.withTotal) {
      const countRow = await base
        .select((eb) => eb.fn.countAll<string>().as("count"))
        .executeTakeFirst();
      total = Number(countRow?.count ?? "0");
    }

    return {
      data: rows.map(toRuleDto),
      paging: {
        limit: query.limit,
        offset: query.offset,
        ...(total !== undefined ? { total } : {}),
      },
    };
  }

  async getRule(ruleId: string): Promise<RuleDto> {
    const row = await this.db
      .selectFrom("_sys_rules")
      .selectAll()
      .where("id", "=", ruleId)
      .executeTakeFirst();

    if (!row) {
      throw new RuleError("RULE_NOT_FOUND", `Rule "${ruleId}" was not found`, 404);
    }
    return toRuleDto(row);
  }

  async createRule(input: CreateRuleInput, actorId: string | null): Promise<RuleDto> {
    const { appId, activeFieldNames } = await this.getActiveModelAndFields(input.modelId);
    const targetField = input.targetField ?? null;
    const watchField = input.watchField ?? null;
    const conditionExpr = input.conditionExpr ?? null;
    const message = input.message ?? null;
    const uiEffect = input.uiEffect ?? null;
    const enabled = input.enabled ?? true;

    this.validateRuleDefinition({
      activeFieldNames,
      kind: input.kind,
      targetField,
      watchField,
      expression: input.expression,
      conditionExpr,
      message,
      uiEffect,
    });

    await this.assertNoCycle({
      modelId: input.modelId,
      candidate: {
        name: input.name,
        kind: input.kind,
        targetField,
        watchField,
        expression: input.expression,
        conditionExpr,
        enabled,
      },
    });

    const id = generateId();
    try {
      const inserted = await this.db
        .insertInto("_sys_rules")
        .values({
          id,
          app_id: appId,
          model_id: input.modelId,
          name: input.name,
          label: input.label,
          kind: input.kind,
          target_field: targetField,
          watch_field: watchField,
          expression: input.expression,
          condition_expr: conditionExpr,
          message,
          ui_effect: uiEffect,
          enabled,
          revision: 1,
          created_by: actorId,
          updated_by: actorId,
        })
        .returningAll()
        .executeTakeFirstOrThrow();

      return toRuleDto(inserted);
    } catch (err) {
      if (mapPgCode(err) === "23505") {
        throw new RuleError(
          "RULE_NAME_TAKEN",
          `A rule named "${input.name}" already exists on this model`,
          409,
        );
      }
      throw err;
    }
  }

  async updateRule(
    ruleId: string,
    input: UpdateRuleInput,
    actorId: string | null,
  ): Promise<RuleDto> {
    const existing = await this.db
      .selectFrom("_sys_rules")
      .selectAll()
      .where("id", "=", ruleId)
      .executeTakeFirst();

    if (!existing) {
      throw new RuleError("RULE_NOT_FOUND", `Rule "${ruleId}" was not found`, 404);
    }

    assertPackageItemUnlocked(existing.package_managed, "rule");

    if (existing.revision !== input.baseRevision) {
      throw new RuleError(
        "PLAN_STALE",
        `Rule "${existing.name}" was modified by another request (expected revision ${input.baseRevision}, current ${existing.revision})`,
        409,
      );
    }

    const { activeFieldNames } = await this.getActiveModelAndFields(existing.model_id);
    const nextLabel = input.label ?? existing.label;
    const nextTargetField =
      input.targetField !== undefined ? input.targetField : existing.target_field;
    const nextWatchField = input.watchField !== undefined ? input.watchField : existing.watch_field;
    const nextExpression = input.expression ?? existing.expression;
    const nextConditionExpr =
      input.conditionExpr !== undefined ? input.conditionExpr : existing.condition_expr;
    const nextMessage = input.message !== undefined ? input.message : existing.message;
    const nextUiEffect = input.uiEffect !== undefined ? input.uiEffect : existing.ui_effect;
    const nextEnabled = input.enabled ?? existing.enabled;

    this.validateRuleDefinition({
      activeFieldNames,
      kind: existing.kind,
      targetField: nextTargetField,
      watchField: nextWatchField,
      expression: nextExpression,
      conditionExpr: nextConditionExpr,
      message: nextMessage,
      uiEffect: nextUiEffect,
    });

    await this.assertNoCycle({
      modelId: existing.model_id,
      excludeRuleId: existing.id,
      candidate: {
        name: existing.name,
        kind: existing.kind,
        targetField: nextTargetField,
        watchField: nextWatchField,
        expression: nextExpression,
        conditionExpr: nextConditionExpr,
        enabled: nextEnabled,
      },
    });

    const updated = await this.db
      .updateTable("_sys_rules")
      .set({
        label: nextLabel,
        target_field: nextTargetField,
        watch_field: nextWatchField,
        expression: nextExpression,
        condition_expr: nextConditionExpr,
        message: nextMessage,
        ui_effect: nextUiEffect,
        enabled: nextEnabled,
        revision: existing.revision + 1,
        updated_by: actorId,
        updated_at: new Date(),
      })
      .where("id", "=", ruleId)
      .where("revision", "=", input.baseRevision)
      .returningAll()
      .executeTakeFirst();

    if (!updated) {
      throw new RuleError("PLAN_STALE", `Rule "${existing.name}" revision conflict`, 409);
    }

    return toRuleDto(updated);
  }

  async deleteRule(ruleId: string): Promise<void> {
    const existing = await this.db
      .selectFrom("_sys_rules")
      .select(["id", "package_managed"])
      .where("id", "=", ruleId)
      .executeTakeFirst();

    if (!existing) {
      throw new RuleError("RULE_NOT_FOUND", `Rule "${ruleId}" was not found`, 404);
    }

    assertPackageItemUnlocked(existing.package_managed, "rule");

    await this.db.deleteFrom("_sys_rules").where("id", "=", ruleId).execute();
  }
}
