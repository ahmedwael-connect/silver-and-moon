import { z } from "zod";
import { Decimal } from "./decimal.js";

export const FILTER_OPERATORS = [
  "eq",
  "ne",
  "in",
  "nin",
  "isnull",
  "gt",
  "gte",
  "lt",
  "lte",
  "contains",
  "startswith",
  "endswith",
] as const;

export const FilterOperatorSchema = z.enum(FILTER_OPERATORS);
export type FilterOperator = z.infer<typeof FilterOperatorSchema>;

export interface FilterLeaf {
  field: string;
  op: FilterOperator;
  value?: unknown;
}

export type FilterNode =
  { and: FilterNode[] } | { or: FilterNode[] } | { not: FilterNode } | FilterLeaf;

export const FilterLeafSchema: z.ZodType<FilterLeaf> = z.object({
  field: z.string().min(1),
  op: FilterOperatorSchema,
  value: z.unknown().optional(),
});

export const FilterNodeSchema: z.ZodType<FilterNode> = z.lazy(() =>
  z.union([
    z.object({ and: z.array(FilterNodeSchema) }).strict(),
    z.object({ or: z.array(FilterNodeSchema) }).strict(),
    z.object({ not: FilterNodeSchema }).strict(),
    FilterLeafSchema.pipe(
      z
        .object({ field: z.string(), op: FilterOperatorSchema, value: z.unknown().optional() })
        .strict(),
    ),
  ]),
);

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
