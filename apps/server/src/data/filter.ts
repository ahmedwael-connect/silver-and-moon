import {
  type ErrorDetail,
  type FilterLeaf,
  type FilterNode,
  FilterNodeSchema,
  type FilterOperator,
  SYSTEM_COLUMN_FILTER_OPERATORS,
  type SystemColumnName,
} from "@erp/shared";
import { DataError } from "./errors.js";
import { FIELD_RUNTIME_REGISTRY } from "./field-runtime.js";
import { isPhysicalField, type ModelRuntime, type RuntimeField } from "./runtime.js";

export const MAX_FILTER_DEPTH = 5;
export const MAX_FILTER_NODES = 50;
export const MAX_IN_ITEMS = 100;
export const MAX_SORT_KEYS = 3;
export const DEFAULT_LIMIT = 50;
export const MAX_LIMIT = 200;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface SystemColumnSpec {
  physicalColumn: string;
  allowedOps: readonly FilterOperator[];
  validateValue: (value: unknown) => string | null;
  toParam: (value: unknown) => unknown;
}

export const SYSTEM_COLUMNS: Record<SystemColumnName, SystemColumnSpec> = {
  id: {
    physicalColumn: "id",
    allowedOps: SYSTEM_COLUMN_FILTER_OPERATORS.id,
    validateValue(value) {
      return typeof value === "string" && UUID_PATTERN.test(value)
        ? null
        : "Expected a valid UUID string";
    },
    toParam: (v) => v,
  },
  createdAt: {
    physicalColumn: "created_at",
    allowedOps: SYSTEM_COLUMN_FILTER_OPERATORS.createdAt,
    validateValue(value) {
      const dummyField = {
        id: "createdAt",
        apiName: "createdAt",
        label: "Created At",
        type: "datetime" as const,
        required: true,
        unique: false,
        config: {},
        position: 0,
        physicalColumn: "created_at",
      };
      const fail = FIELD_RUNTIME_REGISTRY.datetime.validateInput(value, dummyField);
      return fail ? fail.message : null;
    },
    toParam: (v) => new Date(String(v)),
  },
  updatedAt: {
    physicalColumn: "updated_at",
    allowedOps: SYSTEM_COLUMN_FILTER_OPERATORS.updatedAt,
    validateValue(value) {
      const dummyField = {
        id: "updatedAt",
        apiName: "updatedAt",
        label: "Updated At",
        type: "datetime" as const,
        required: true,
        unique: false,
        config: {},
        position: 0,
        physicalColumn: "updated_at",
      };
      const fail = FIELD_RUNTIME_REGISTRY.datetime.validateInput(value, dummyField);
      return fail ? fail.message : null;
    },
    toParam: (v) => new Date(String(v)),
  },
  createdBy: {
    physicalColumn: "created_by",
    allowedOps: SYSTEM_COLUMN_FILTER_OPERATORS.createdBy,
    validateValue(value) {
      return typeof value === "string" ? null : "Expected a string";
    },
    toParam: (v) => v,
  },
  updatedBy: {
    physicalColumn: "updated_by",
    allowedOps: SYSTEM_COLUMN_FILTER_OPERATORS.updatedBy,
    validateValue(value) {
      return typeof value === "string" ? null : "Expected a string";
    },
    toParam: (v) => v,
  },
};

const SYSTEM_COLUMN_ALIASES: Record<string, SystemColumnName> = {
  created_by: "createdBy",
  updated_by: "updatedBy",
  created_at: "createdAt",
  updated_at: "updatedAt",
};

function getSystemColumn(fieldName: string): SystemColumnSpec | undefined {
  const canonical = SYSTEM_COLUMN_ALIASES[fieldName] ?? fieldName;
  return (SYSTEM_COLUMNS as Record<string, SystemColumnSpec | undefined>)[canonical];
}

export interface CompiledFilter {
  sql: string;
  params: unknown[];
}

export interface DotPathRef {
  full: string;
  relationField: string;
  targetField: string;
}

export interface ResolvedRelationJoin {
  alias: string;
  relationField: RuntimeField;
  targetRuntime: ModelRuntime;
}

export interface CompileFilterOptions {
  tableAlias?: string;
  relationJoins?: ReadonlyMap<string, ResolvedRelationJoin>;
}

/**
 * Extracts all dot-path filter references from a FilterNode AST.
 * Throws DataError("INVALID_QUERY") on >1 hop paths (e.g. "a.b.c") or empty segments.
 */
export function collectDotPathRelations(ast: FilterNode): DotPathRef[] {
  const refs: DotPathRef[] = [];
  const seen = new Set<string>();
  const visit = (node: FilterNode): void => {
    if ("and" in node) {
      for (const c of node.and) visit(c);
      return;
    }
    if ("or" in node) {
      for (const c of node.or) visit(c);
      return;
    }
    if ("not" in node) {
      visit(node.not);
      return;
    }
    if (!node.field.includes(".")) {
      return;
    }
    const parts = node.field.split(".");
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      throw new DataError(
        "INVALID_QUERY",
        `Invalid relational filter path "${node.field}". Only 1-hop many_to_one paths (relation.field) are supported.`,
      );
    }
    if (!seen.has(node.field)) {
      seen.add(node.field);
      refs.push({ full: node.field, relationField: parts[0], targetField: parts[1] });
    }
  };
  visit(ast);
  return refs;
}

export interface SortKey {
  physicalColumn: string;
  direction: "asc" | "desc";
}

export interface PaginationParams {
  limit: number;
  offset: number;
  withTotal: boolean;
}

function escapeLikeValue(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
}

interface TargetColumn {
  tableAlias?: string;
  physicalColumn: string;
  allowedOps: readonly FilterOperator[];
  validateSingle: (value: unknown) => string | null;
  toParam: (value: unknown) => unknown;
}

function resolveFilterTarget(
  runtime: ModelRuntime,
  fieldName: string,
  options?: CompileFilterOptions,
): TargetColumn | null {
  if (fieldName.includes(".")) {
    const parts = fieldName.split(".");
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      throw new DataError(
        "INVALID_QUERY",
        `Invalid relational filter path "${fieldName}". Only 1-hop many_to_one paths (relation.field) are supported.`,
      );
    }
    const [relName, targetName] = parts;
    const joinInfo = options?.relationJoins?.get(relName);
    if (!joinInfo) {
      const localField = runtime.fieldsByApiName.get(relName);
      if (localField && localField.type !== "many_to_one") {
        throw new DataError(
          "INVALID_QUERY",
          `Field "${relName}" is not a many_to_one relation and cannot be traversed with dot-path filtering.`,
        );
      }
      return null;
    }
    const targetCol = resolveFilterTarget(joinInfo.targetRuntime, targetName, undefined);
    if (!targetCol) {
      return null;
    }
    return {
      ...targetCol,
      tableAlias: joinInfo.alias,
    };
  }

  const sys = getSystemColumn(fieldName);
  if (sys) {
    return {
      ...(options?.tableAlias ? { tableAlias: options.tableAlias } : {}),
      physicalColumn: sys.physicalColumn,
      allowedOps: sys.allowedOps,
      validateSingle: sys.validateValue,
      toParam: sys.toParam,
    };
  }

  const field = runtime.fieldsByApiName.get(fieldName);
  if (!field) {
    return null;
  }

  const rt = FIELD_RUNTIME_REGISTRY[field.type];
  return {
    ...(options?.tableAlias ? { tableAlias: options.tableAlias } : {}),
    physicalColumn: field.physicalColumn,
    allowedOps: rt.allowedFilterOps,
    validateSingle(value) {
      if (field.type === "select") {
        // Allow filtering by any string so historical option values remain queryable (D25).
        return typeof value === "string" ? null : "Expected a string";
      }
      const fail = rt.validateInput(value, field);
      return fail ? fail.message : null;
    },
    toParam(value) {
      return rt.toDb(value, field);
    },
  };
}

function compileLeaf(
  runtime: ModelRuntime,
  leaf: FilterLeaf,
  params: unknown[],
  paramOffset: number,
  errors: ErrorDetail[],
  options?: CompileFilterOptions,
): string {
  const target = resolveFilterTarget(runtime, leaf.field, options);
  if (!target) {
    errors.push({
      field: leaf.field,
      code: "UNKNOWN_FIELD",
      message: `Unknown filter field "${leaf.field}"`,
    });
    return "TRUE";
  }

  if (!target.allowedOps.includes(leaf.op)) {
    errors.push({
      field: leaf.field,
      code: "INVALID_OPERATOR",
      message: `Operator "${leaf.op}" is not allowed on field "${leaf.field}"`,
    });
    return "TRUE";
  }

  const colRef = target.tableAlias
    ? `"${target.tableAlias}"."${target.physicalColumn}"`
    : `"${target.physicalColumn}"`;
  const nextPlaceholder = (val: unknown): string => {
    params.push(val);
    return `$${paramOffset + params.length}`;
  };

  if (leaf.op === "isnull") {
    if (typeof leaf.value !== "boolean") {
      errors.push({
        field: leaf.field,
        code: "INVALID_VALUE",
        message: 'Operator "isnull" requires a boolean value',
      });
      return "TRUE";
    }
    return leaf.value ? `${colRef} IS NULL` : `${colRef} IS NOT NULL`;
  }

  if (leaf.op === "in" || leaf.op === "nin") {
    if (!Array.isArray(leaf.value) || leaf.value.length < 1 || leaf.value.length > MAX_IN_ITEMS) {
      errors.push({
        field: leaf.field,
        code: "INVALID_VALUE",
        message: `Operator "${leaf.op}" requires an array of 1 to ${MAX_IN_ITEMS} items`,
      });
      return "TRUE";
    }
    const placeholders: string[] = [];
    for (const item of leaf.value) {
      const msg = target.validateSingle(item);
      if (msg !== null) {
        errors.push({ field: leaf.field, code: "INVALID_VALUE", message: msg });
        return "TRUE";
      }
      placeholders.push(nextPlaceholder(target.toParam(item)));
    }
    const opSql = leaf.op === "in" ? "IN" : "NOT IN";
    return `${colRef} ${opSql} (${placeholders.join(", ")})`;
  }

  if (leaf.op === "contains" || leaf.op === "startswith" || leaf.op === "endswith") {
    if (typeof leaf.value !== "string") {
      errors.push({
        field: leaf.field,
        code: "INVALID_VALUE",
        message: `Operator "${leaf.op}" requires a string value`,
      });
      return "TRUE";
    }
    const escaped = escapeLikeValue(leaf.value);
    const pattern =
      leaf.op === "contains"
        ? `%${escaped}%`
        : leaf.op === "startswith"
          ? `${escaped}%`
          : `%${escaped}`;
    const p = nextPlaceholder(pattern);
    return `${colRef} ILIKE ${p} ESCAPE '\\'`;
  }

  const msg = target.validateSingle(leaf.value);
  if (msg !== null) {
    errors.push({ field: leaf.field, code: "INVALID_VALUE", message: msg });
    return "TRUE";
  }

  const p = nextPlaceholder(target.toParam(leaf.value));
  const opMap: Record<"eq" | "ne" | "gt" | "gte" | "lt" | "lte", string> = {
    eq: "=",
    ne: "!=",
    gt: ">",
    gte: ">=",
    lt: "<",
    lte: "<=",
  };
  return `${colRef} ${opMap[leaf.op]} ${p}`;
}

export function compileFilterAst(
  runtime: ModelRuntime,
  ast: FilterNode,
  paramOffset = 0,
  options?: CompileFilterOptions,
): CompiledFilter {
  const params: unknown[] = [];
  const errors: ErrorDetail[] = [];
  let nodeCount = 0;

  function visit(node: FilterNode, depth: number): string {
    nodeCount += 1;
    if (nodeCount > MAX_FILTER_NODES) {
      errors.push({
        code: "FILTER_TOO_LARGE",
        message: `Filter exceeds maximum of ${MAX_FILTER_NODES} nodes`,
      });
      return "TRUE";
    }
    if (depth > MAX_FILTER_DEPTH) {
      errors.push({
        code: "FILTER_TOO_DEEP",
        message: `Filter exceeds maximum nesting depth of ${MAX_FILTER_DEPTH}`,
      });
      return "TRUE";
    }

    if ("and" in node) {
      if (node.and.length === 0) {
        errors.push({ code: "EMPTY_GROUP", message: '"and" must contain at least one condition' });
        return "TRUE";
      }
      const parts = node.and.map((child) => visit(child, depth + 1));
      return `(${parts.join(" AND ")})`;
    }

    if ("or" in node) {
      if (node.or.length === 0) {
        errors.push({ code: "EMPTY_GROUP", message: '"or" must contain at least one condition' });
        return "TRUE";
      }
      const parts = node.or.map((child) => visit(child, depth + 1));
      return `(${parts.join(" OR ")})`;
    }

    if ("not" in node) {
      return `(NOT (${visit(node.not, depth + 1)}))`;
    }

    return compileLeaf(runtime, node, params, paramOffset, errors, options);
  }

  const sql = visit(ast, 1);
  if (errors.length > 0) {
    throw new DataError("FILTER_INVALID", "Invalid filter", errors);
  }

  return { sql, params };
}

export function parseAndCompileFilter(
  runtime: ModelRuntime,
  rawFilter: string | undefined,
  paramOffset = 0,
  options?: CompileFilterOptions,
): CompiledFilter | null {
  if (rawFilter === undefined || rawFilter === "") {
    return null;
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawFilter);
  } catch {
    throw new DataError("FILTER_INVALID", "Malformed filter JSON", [
      { code: "INVALID_JSON", message: "Filter parameter must be valid JSON" },
    ]);
  }

  const parsedAst = FilterNodeSchema.safeParse(parsedJson);
  if (!parsedAst.success) {
    throw new DataError(
      "FILTER_INVALID",
      "Invalid filter AST",
      parsedAst.error.issues.map((i) => ({
        code: "INVALID_AST",
        message: i.message,
      })),
    );
  }

  return compileFilterAst(runtime, parsedAst.data, paramOffset, options);
}

export function parseSort(runtime: ModelRuntime, rawSort: string | undefined): SortKey[] {
  if (rawSort === undefined || rawSort === "") {
    return [{ physicalColumn: "id", direction: "asc" }];
  }

  const tokens = rawSort.split(",");
  if (tokens.length > MAX_SORT_KEYS) {
    throw new DataError("INVALID_QUERY", `At most ${MAX_SORT_KEYS} sort keys are allowed`);
  }

  const keys: SortKey[] = [];
  let hasId = false;

  for (const token of tokens) {
    if (token === "") {
      throw new DataError("INVALID_QUERY", "Empty sort key");
    }
    const direction = token.startsWith("-") ? "desc" : "asc";
    const fieldName = token.startsWith("-") ? token.slice(1) : token;
    if (!fieldName) {
      throw new DataError("INVALID_QUERY", "Empty sort field name");
    }

    const sys = getSystemColumn(fieldName);
    if (sys) {
      if (sys.physicalColumn === "id") {
        hasId = true;
      }
      keys.push({ physicalColumn: sys.physicalColumn, direction });
      continue;
    }

    const field = runtime.fieldsByApiName.get(fieldName);
    if (!field || !isPhysicalField(field)) {
      throw new DataError("INVALID_QUERY", `Unknown sort field "${fieldName}"`);
    }
    keys.push({ physicalColumn: field.physicalColumn, direction });
  }

  if (!hasId) {
    keys.push({ physicalColumn: "id", direction: "asc" });
  }

  return keys;
}

export function parsePagination(query: {
  limit?: unknown;
  offset?: unknown;
  withTotal?: unknown;
}): PaginationParams {
  let limit = DEFAULT_LIMIT;
  if (query.limit !== undefined && query.limit !== "") {
    const parsed = Number(query.limit);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > MAX_LIMIT) {
      throw new DataError("INVALID_QUERY", `limit must be an integer between 1 and ${MAX_LIMIT}`);
    }
    limit = parsed;
  }

  let offset = 0;
  if (query.offset !== undefined && query.offset !== "") {
    const parsed = Number(query.offset);
    if (!Number.isInteger(parsed) || parsed < 0) {
      throw new DataError("INVALID_QUERY", "offset must be a non-negative integer");
    }
    offset = parsed;
  }

  let withTotal = false;
  if (query.withTotal !== undefined && query.withTotal !== "") {
    if (query.withTotal === true || query.withTotal === "true") {
      withTotal = true;
    } else if (query.withTotal === false || query.withTotal === "false") {
      withTotal = false;
    } else {
      throw new DataError("INVALID_QUERY", "withTotal must be 'true' or 'false'");
    }
  }

  return { limit, offset, withTotal };
}

export function parseFieldsProjection(
  runtime: ModelRuntime,
  rawFields: string | undefined,
): Set<string> | null {
  if (rawFields === undefined || rawFields === "") {
    return null;
  }

  const tokens = rawFields.split(",");
  const selected = new Set<string>(["id"]);

  for (const token of tokens) {
    if (token === "") {
      throw new DataError("INVALID_QUERY", "Empty field name in fields parameter");
    }
    if (!getSystemColumn(token) && !runtime.fieldsByApiName.has(token)) {
      throw new DataError("INVALID_QUERY", `Unknown field "${token}" in fields parameter`);
    }
    selected.add(token);
  }

  return selected;
}

export function parseExpand(runtime: ModelRuntime, rawExpand: string | undefined): RuntimeField[] {
  if (rawExpand === undefined || rawExpand === "") {
    return [];
  }

  const tokens = rawExpand.split(",");
  const seen = new Set<string>();
  const result: RuntimeField[] = [];

  for (const token of tokens) {
    if (token === "") {
      throw new DataError("EXPAND_INVALID", "Empty field name in expand parameter");
    }
    const field = runtime.fieldsByApiName.get(token);
    if (!field || field.type !== "many_to_one" || !field.relation) {
      throw new DataError(
        "EXPAND_INVALID",
        `Field "${token}" is not an expandable many_to_one relation`,
      );
    }
    if (!seen.has(field.apiName)) {
      seen.add(field.apiName);
      result.push(field);
    }
  }

  return result;
}
