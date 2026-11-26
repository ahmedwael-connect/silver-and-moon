import {
  type DataRecord,
  type ErrorDetail,
  evaluateExpression,
  type ExpressionResult,
  ExpressionEvaluationError,
  ExpressionSyntaxError,
  topologicalSortRules,
} from "@erp/shared";
import { DataError } from "../data/errors.js";
import type { ModelRuntime } from "../data/runtime.js";
import type { DbExecutor } from "../metadata/repository.js";
import { RuleError } from "./errors.js";

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isRuleTruthy(value: ExpressionResult): boolean {
  if (value === null) return false;
  if (typeof value === "boolean") return value;
  if (value === "" || value === "0") return false;
  return true;
}

function coerceForField(
  runtime: ModelRuntime,
  fieldName: string,
  value: ExpressionResult,
): unknown {
  if (value === null) {
    return null;
  }
  const field = runtime.fieldsByApiName.get(fieldName);
  if (!field) {
    return value;
  }
  if (field.type === "number") {
    if (typeof value === "string" && /^[+-]?\d+(?:\.\d+)?$/.test(value)) {
      const parsed = Number(value);
      if (Number.isSafeInteger(parsed)) {
        return parsed;
      }
    }
    return value;
  }
  if (field.type === "boolean") {
    return isRuleTruthy(value);
  }
  if (typeof value === "boolean") {
    return value ? "true" : "false";
  }
  return value;
}

function evalRuleExpr(
  expression: string,
  ctx: Record<string, unknown>,
  ruleName: string,
): ExpressionResult {
  try {
    return evaluateExpression(expression, ctx);
  } catch (err) {
    if (err instanceof ExpressionSyntaxError || err instanceof ExpressionEvaluationError) {
      throw new RuleError(
        "RULE_EXPRESSION_INVALID",
        `Rule "${ruleName}" evaluation failed: ${err.message}`,
        400,
      );
    }
    throw err;
  }
}

export interface EvaluateModelRulesParams {
  trx: DbExecutor;
  runtime: ModelRuntime;
  mode: "create" | "update";
  payload: unknown;
  previous?: DataRecord | null;
}

export async function evaluateModelRules(params: EvaluateModelRulesParams): Promise<unknown> {
  const { trx, runtime, mode, payload, previous } = params;

  const rules = await trx
    .selectFrom("_sys_rules")
    .select([
      "id",
      "name",
      "kind",
      "target_field",
      "watch_field",
      "expression",
      "condition_expr",
      "message",
    ])
    .where("model_id", "=", runtime.modelId)
    .where("enabled", "=", true)
    .orderBy("name", "asc")
    .execute();

  if (rules.length === 0 || !isPlainObject(payload)) {
    return payload;
  }

  const nextPayload: Record<string, unknown> = { ...payload };
  const evalCtx: Record<string, unknown> = {};

  for (const field of runtime.fields) {
    evalCtx[field.apiName] = null;
  }
  if (previous) {
    for (const [k, v] of Object.entries(previous)) {
      evalCtx[k] = v;
    }
  }
  for (const [k, v] of Object.entries(nextPayload)) {
    evalCtx[k] = v;
  }

  // Phase 1: default rules (create only, when target field is not provided)
  if (mode === "create") {
    for (const rule of rules) {
      if (rule.kind !== "default" || !rule.target_field) {
        continue;
      }
      if (nextPayload[rule.target_field] !== undefined) {
        continue;
      }
      const res = evalRuleExpr(rule.expression, evalCtx, rule.name);
      const coerced = coerceForField(runtime, rule.target_field, res);
      nextPayload[rule.target_field] = coerced;
      evalCtx[rule.target_field] = coerced;
    }
  }

  // Phase 2: computed & on_change rules in topological dependency order
  const reactiveRules = rules
    .filter((r) => r.kind === "computed" || r.kind === "on_change")
    .map((r) => ({
      ...r,
      targetField: r.target_field,
      watchField: r.watch_field,
      conditionExpr: r.condition_expr,
    }));

  const sortedReactive = topologicalSortRules(reactiveRules);

  for (const rule of sortedReactive) {
    if (!rule.target_field) {
      continue;
    }
    if (rule.kind === "on_change") {
      if (!rule.watch_field) {
        continue;
      }
      const hasWatchInPayload =
        Object.hasOwn(nextPayload, rule.watch_field) && nextPayload[rule.watch_field] !== undefined;
      if (!hasWatchInPayload) {
        continue;
      }
      if (mode === "update" && nextPayload[rule.watch_field] === previous?.[rule.watch_field]) {
        continue;
      }
    }

    if (rule.condition_expr && rule.condition_expr.trim().length > 0) {
      const condRes = evalRuleExpr(rule.condition_expr, evalCtx, rule.name);
      if (!isRuleTruthy(condRes)) {
        continue;
      }
    }

    const res = evalRuleExpr(rule.expression, evalCtx, rule.name);
    const coerced = coerceForField(runtime, rule.target_field, res);
    nextPayload[rule.target_field] = coerced;
    evalCtx[rule.target_field] = coerced;
  }

  // Phase 3: validation rules against final updated record
  const validationErrors: ErrorDetail[] = [];
  for (const rule of rules) {
    if (rule.kind !== "validation") {
      continue;
    }
    if (rule.condition_expr && rule.condition_expr.trim().length > 0) {
      const condRes = evalRuleExpr(rule.condition_expr, evalCtx, rule.name);
      if (!isRuleTruthy(condRes)) {
        continue;
      }
    }
    const res = evalRuleExpr(rule.expression, evalCtx, rule.name);
    if (!isRuleTruthy(res)) {
      validationErrors.push({
        ...(rule.target_field ? { field: rule.target_field } : {}),
        code: "RULE_VALIDATION_FAILED",
        message: rule.message ?? "Validation rule failed",
      });
    }
  }

  if (validationErrors.length > 0) {
    throw new DataError("VALIDATION_FAILED", "Validation failed", validationErrors);
  }

  return nextPayload;
}
