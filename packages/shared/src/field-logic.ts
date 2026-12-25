import { z } from "zod";
import { type FilterLeaf, type FilterNode, FilterNodeSchema } from "./data.js";
import { Decimal } from "./decimal.js";
import {
  type EvaluateOptions,
  type ExpressionAst,
  ExpressionSyntaxError,
  extractExpressionFieldRefs,
  isRollupFunction,
  MAX_EXPRESSION_LENGTH,
  parseExpression,
  evaluateExpression,
} from "./expression.js";
import type { FieldType } from "./metadata.js";

export const FORMULA_FIELD_TYPES = ["text", "number", "decimal", "boolean"] as const;
export type FormulaFieldType = (typeof FORMULA_FIELD_TYPES)[number];

export function supportsFormulaFieldType(type: FieldType): type is FormulaFieldType {
  return (FORMULA_FIELD_TYPES as readonly string[]).includes(type);
}

export const FieldFormulaSchema = z.string().trim().min(1).max(MAX_EXPRESSION_LENGTH);

export const FieldUiConditionsSchema = z
  .object({
    visibleWhen: FilterNodeSchema.nullable().optional(),
    readonlyWhen: FilterNodeSchema.nullable().optional(),
    requiredWhen: FilterNodeSchema.nullable().optional(),
  })
  .strict();

export type FieldUiConditions = z.infer<typeof FieldUiConditionsSchema>;

export interface FieldLogicDescriptor {
  apiName: string;
  type: FieldType;
  required?: boolean;
  config?: Record<string, unknown>;
}

export interface FormulaValidationIssue {
  fieldApiName: string;
  code: "SYNTAX_ERROR" | "UNKNOWN_FIELD" | "CYCLE" | "UNSUPPORTED_TYPE";
  message: string;
  ref?: string;
}

export interface FormulaValidationResult {
  valid: boolean;
  issues: FormulaValidationIssue[];
  /** Topological evaluation order for valid formula fields. */
  order: string[];
}

export function getFieldFormula(field: { config?: Record<string, unknown> }): string | null {
  const raw = field.config?.formula;
  if (typeof raw !== "string") {
    return null;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function isFormulaField(field: { config?: Record<string, unknown> }): boolean {
  return getFieldFormula(field) !== null;
}

export function getFieldUiConditions(field: {
  config?: Record<string, unknown>;
}): FieldUiConditions | null {
  const raw = field.config?.uiConditions;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  const parsed = FieldUiConditionsSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export interface FormulaLineRef {
  o2mField: string;
  childField?: string;
  fn: string;
}

const LINE_REF_IDENT_RE = /^[a-z][a-z0-9_]*$/;

function getAstIdentArg(node: ExpressionAst | undefined): string | null {
  if (!node) return null;
  if (node.type === "field") return node.name;
  if (node.type === "string" && LINE_REF_IDENT_RE.test(node.value)) return node.value;
  return null;
}

/**
 * Extracts cross-line rollup references (`sumLines`, `countLines`, `avgLines`, `minLines`, `maxLines`)
 * from a formula expression or parsed AST.
 */
export function extractFormulaLineRefs(sourceOrAst: string | ExpressionAst): FormulaLineRef[] {
  const ast = typeof sourceOrAst === "string" ? parseExpression(sourceOrAst) : sourceOrAst;
  const refs: FormulaLineRef[] = [];

  function walk(node: ExpressionAst): void {
    switch (node.type) {
      case "number":
      case "string":
      case "boolean":
      case "null":
      case "field":
        return;
      case "unary":
        walk(node.arg);
        return;
      case "binary":
        walk(node.left);
        walk(node.right);
        return;
      case "ternary":
        walk(node.cond);
        walk(node.whenTrue);
        walk(node.whenFalse);
        return;
      case "call":
        if (isRollupFunction(node.name)) {
          const o2mField = getAstIdentArg(node.args[0]);
          if (o2mField) {
            const childField =
              node.name === "countLines" ? undefined : getAstIdentArg(node.args[1]);
            refs.push(
              childField ? { o2mField, childField, fn: node.name } : { o2mField, fn: node.name },
            );
          }
          return;
        }
        for (const arg of node.args) {
          walk(arg);
        }
        return;
    }
  }

  walk(ast);
  return refs;
}

/**
 * Validates all formula definitions in a model:
 * 1. Target field type must be one of `text`, `number`, `decimal`, `boolean`.
 * 2. Expression must parse cleanly via `parseExpression`.
 * 3. Every referenced field identifier must exist on the model.
 * 4. Every rollup function (`sumLines`, `countLines`, `avgLines`, `minLines`, `maxLines`)
 *    must reference an existing `one_to_many` field on the model.
 * 5. Dependency graph across formula fields must be acyclic.
 */
export function validateModelFormulas(
  fields: readonly FieldLogicDescriptor[],
): FormulaValidationResult {
  const issues: FormulaValidationIssue[] = [];
  const fieldByName = new Map(fields.map((f) => [f.apiName, f]));
  const allApiNames = new Set(fields.map((f) => f.apiName));
  const formulaFields: Array<{ apiName: string; formula: string; refs: string[] }> = [];
  const formulaNames = new Set<string>();

  for (const field of fields) {
    const formula = getFieldFormula(field);
    if (formula === null) {
      continue;
    }

    if (!supportsFormulaFieldType(field.type)) {
      issues.push({
        fieldApiName: field.apiName,
        code: "UNSUPPORTED_TYPE",
        message: `Formula is not supported for field type "${field.type}"`,
      });
      continue;
    }

    let refs: string[];
    let lineRefs: FormulaLineRef[];
    try {
      const ast = parseExpression(formula);
      refs = extractExpressionFieldRefs(ast);
      lineRefs = extractFormulaLineRefs(ast);
    } catch (err) {
      const msg =
        err instanceof ExpressionSyntaxError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Invalid formula expression";
      issues.push({
        fieldApiName: field.apiName,
        code: "SYNTAX_ERROR",
        message: `Invalid formula on "${field.apiName}": ${msg}`,
      });
      continue;
    }

    let hasUnknownRef = false;
    for (const ref of refs) {
      if (!allApiNames.has(ref)) {
        hasUnknownRef = true;
        issues.push({
          fieldApiName: field.apiName,
          code: "UNKNOWN_FIELD",
          ref,
          message: `Formula on "${field.apiName}" references unknown field "${ref}"`,
        });
      }
    }

    let hasInvalidRollup = false;
    for (const lineRef of lineRefs) {
      const target = fieldByName.get(lineRef.o2mField);
      if (target && target.type !== "one_to_many") {
        hasInvalidRollup = true;
        issues.push({
          fieldApiName: field.apiName,
          code: "UNSUPPORTED_TYPE",
          ref: lineRef.o2mField,
          message: `${lineRef.fn}() on "${field.apiName}" requires "${lineRef.o2mField}" to be a one_to_many field`,
        });
      }
    }

    if (refs.includes(field.apiName)) {
      issues.push({
        fieldApiName: field.apiName,
        code: "CYCLE",
        ref: field.apiName,
        message: `Formula on "${field.apiName}" has a circular self-dependency`,
      });
      continue;
    }

    if (!hasUnknownRef && !hasInvalidRollup) {
      formulaFields.push({ apiName: field.apiName, formula, refs });
      formulaNames.add(field.apiName);
    }
  }

  // Kahn's topological sort for dependency order & cycle detection
  const adj = new Map<string, Set<string>>();
  const inDegree = new Map<string, number>();

  for (const entry of formulaFields) {
    adj.set(entry.apiName, new Set());
    inDegree.set(entry.apiName, 0);
  }

  for (const entry of formulaFields) {
    for (const ref of entry.refs) {
      if (!formulaNames.has(ref)) {
        continue;
      }
      const dependents = adj.get(ref);
      if (dependents && !dependents.has(entry.apiName)) {
        dependents.add(entry.apiName);
        inDegree.set(entry.apiName, (inDegree.get(entry.apiName) ?? 0) + 1);
      }
    }
  }

  const ready: string[] = [];
  for (const [name, deg] of inDegree.entries()) {
    if (deg === 0) {
      ready.push(name);
    }
  }
  ready.sort();

  const order: string[] = [];
  while (ready.length > 0) {
    const current = ready.shift();
    if (current === undefined) break;
    order.push(current);

    const dependents = adj.get(current);
    if (!dependents) continue;
    for (const dep of dependents) {
      const nextDeg = (inDegree.get(dep) ?? 0) - 1;
      inDegree.set(dep, nextDeg);
      if (nextDeg === 0) {
        ready.push(dep);
      }
    }
    ready.sort();
  }

  if (order.length !== formulaFields.length) {
    const orderedSet = new Set(order);
    const cycleFields = formulaFields
      .filter((f) => !orderedSet.has(f.apiName))
      .map((f) => f.apiName)
      .sort();
    const primary = cycleFields[0] ?? "";
    issues.push({
      fieldApiName: primary,
      code: "CYCLE",
      message: `Circular formula dependency detected involving: ${cycleFields.join(", ")}`,
    });
  }

  return {
    valid: issues.length === 0,
    issues,
    order,
  };
}

const NUMERIC_STR_RE = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/;

function tryParseDecimal(raw: unknown): Decimal | null {
  if (raw instanceof Decimal) return raw;
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? new Decimal(raw) : null;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (NUMERIC_STR_RE.test(trimmed)) {
      return new Decimal(trimmed);
    }
  }
  return null;
}

function coerceFormulaResult(raw: string | boolean | null, field: FieldLogicDescriptor): unknown {
  if (raw === null) {
    return null;
  }

  switch (field.type) {
    case "boolean": {
      if (typeof raw === "boolean") return raw;
      if (raw === "true") return true;
      if (raw === "false") return false;
      const dec = tryParseDecimal(raw);
      if (dec !== null) return !dec.isZero();
      return raw.trim().length > 0;
    }
    case "number": {
      const dec = tryParseDecimal(raw);
      if (dec === null) return null;
      const rounded = dec.round(0, "HALF_UP").toString();
      const asNum = Number(rounded);
      return Number.isSafeInteger(asNum) ? asNum : rounded;
    }
    case "decimal": {
      const dec = tryParseDecimal(raw);
      if (dec === null) return null;
      const rawScale = field.config?.scale;
      const scale =
        typeof rawScale === "number" &&
        Number.isInteger(rawScale) &&
        rawScale >= 0 &&
        rawScale <= 38
          ? rawScale
          : 2;
      return dec.round(scale, "HALF_UP").toFixed(scale);
    }
    case "text": {
      if (typeof raw === "boolean") return raw ? "true" : "false";
      return raw;
    }
    default:
      return raw;
  }
}

/**
 * Evaluates all formula fields on a model in topological dependency order.
 * Returns a new record object containing the computed values.
 * Gracefully sets a formula field to `null` if inputs are missing/null or evaluation fails
 * (e.g. division by zero on a partial draft).
 */
export function evaluateModelFormulas(
  fields: readonly FieldLogicDescriptor[],
  record: Record<string, unknown>,
  options?: EvaluateOptions,
): Record<string, unknown> {
  const working: Record<string, unknown> = { ...record };
  const fieldByName = new Map<string, FieldLogicDescriptor>();
  const hasAnyFormula = fields.some((f) => isFormulaField(f));
  if (!hasAnyFormula) {
    return working;
  }

  for (const field of fields) {
    fieldByName.set(field.apiName, field);
  }

  const validation = validateModelFormulas(fields);
  const evalOrder = validation.order;

  for (const apiName of evalOrder) {
    const field = fieldByName.get(apiName);
    if (!field) continue;
    const formula = getFieldFormula(field);
    if (formula === null) continue;

    try {
      const rawResult = evaluateExpression(formula, working, options);
      working[apiName] = coerceFormulaResult(rawResult, field);
    } catch {
      working[apiName] = null;
    }
  }

  return working;
}

function isEmptyValue(val: unknown): boolean {
  return val === null || val === undefined || (typeof val === "string" && val.trim() === "");
}

function valuesEqual(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (left === null || left === undefined || right === null || right === undefined) {
    return (left === null || left === undefined) && (right === null || right === undefined);
  }
  if (typeof left === "boolean" || typeof right === "boolean") {
    const lBool = typeof left === "boolean" ? left : left === "true";
    const rBool = typeof right === "boolean" ? right : right === "true";
    return lBool === rBool;
  }
  const lDec = tryParseDecimal(left);
  const rDec = tryParseDecimal(right);
  if (lDec !== null && rDec !== null) {
    return lDec.eq(rDec);
  }
  return String(left) === String(right);
}

function compareOrdered(left: unknown, right: unknown): number | null {
  if (left === null || left === undefined || right === null || right === undefined) {
    return null;
  }
  const lDec = tryParseDecimal(left);
  const rDec = tryParseDecimal(right);
  if (lDec !== null && rDec !== null) {
    if (lDec.lt(rDec)) return -1;
    if (lDec.gt(rDec)) return 1;
    return 0;
  }
  const lStr = String(left);
  const rStr = String(right);
  if (lStr < rStr) return -1;
  if (lStr > rStr) return 1;
  return 0;
}

function evaluateLeaf(leaf: FilterLeaf, record: Record<string, unknown>): boolean {
  const actual = record[leaf.field];
  const expected = leaf.value;

  switch (leaf.op) {
    case "eq":
      return valuesEqual(actual, expected);
    case "ne":
      return !valuesEqual(actual, expected);
    case "isnull": {
      const empty = isEmptyValue(actual);
      return expected === false ? !empty : empty;
    }
    case "in": {
      if (!Array.isArray(expected)) return false;
      return expected.some((item) => valuesEqual(actual, item));
    }
    case "nin": {
      if (!Array.isArray(expected)) return true;
      return !expected.some((item) => valuesEqual(actual, item));
    }
    case "gt": {
      const cmp = compareOrdered(actual, expected);
      return cmp !== null && cmp > 0;
    }
    case "gte": {
      const cmp = compareOrdered(actual, expected);
      return cmp !== null && cmp >= 0;
    }
    case "lt": {
      const cmp = compareOrdered(actual, expected);
      return cmp !== null && cmp < 0;
    }
    case "lte": {
      const cmp = compareOrdered(actual, expected);
      return cmp !== null && cmp <= 0;
    }
    case "contains": {
      if (isEmptyValue(actual) || expected === null || expected === undefined) return false;
      return String(actual).toLowerCase().includes(String(expected).toLowerCase());
    }
    case "startswith": {
      if (isEmptyValue(actual) || expected === null || expected === undefined) return false;
      return String(actual).toLowerCase().startsWith(String(expected).toLowerCase());
    }
    case "endswith": {
      if (isEmptyValue(actual) || expected === null || expected === undefined) return false;
      return String(actual).toLowerCase().endsWith(String(expected).toLowerCase());
    }
  }
}

/**
 * Evaluates a canonical `FilterNode` AST locally against a record dictionary.
 */
export function evaluateFilterNodeOnRecord(
  node: FilterNode | null | undefined,
  record: Record<string, unknown>,
): boolean {
  if (!node) {
    return true;
  }
  if ("and" in node) {
    return node.and.every((child) => evaluateFilterNodeOnRecord(child, record));
  }
  if ("or" in node) {
    return node.or.some((child) => evaluateFilterNodeOnRecord(child, record));
  }
  if ("not" in node) {
    return !evaluateFilterNodeOnRecord(node.not, record);
  }
  return evaluateLeaf(node, record);
}

export interface EvaluatedFieldUiConditions {
  visible: boolean;
  readonly: boolean;
  required: boolean;
}

/**
 * Evaluates a field's conditional UI rules (`visibleWhen`, `readonlyWhen`, `requiredWhen`)
 * against the current record state. Formula fields are always treated as readonly.
 */
export function evaluateFieldUiConditions(
  field: FieldLogicDescriptor,
  record: Record<string, unknown>,
): EvaluatedFieldUiConditions {
  const conditions = getFieldUiConditions(field);
  const formulaReadonly = isFormulaField(field);

  const visible = conditions?.visibleWhen
    ? evaluateFilterNodeOnRecord(conditions.visibleWhen, record)
    : true;

  const readonly =
    formulaReadonly ||
    (conditions?.readonlyWhen
      ? evaluateFilterNodeOnRecord(conditions.readonlyWhen, record)
      : false);

  const required =
    Boolean(field.required) ||
    (conditions?.requiredWhen
      ? evaluateFilterNodeOnRecord(conditions.requiredWhen, record)
      : false);

  return { visible, readonly, required };
}
