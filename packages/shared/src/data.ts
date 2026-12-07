import { z } from "zod";
import { ApiNameSchema, type FieldType } from "./metadata.js";

export interface ErrorDetail {
  field?: string;
  code: string;
  message: string;
}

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

export const COMMON_FILTER_OPERATORS: readonly FilterOperator[] = [
  "eq",
  "ne",
  "in",
  "nin",
  "isnull",
] as const;

export const ORDERED_FILTER_OPERATORS: readonly FilterOperator[] = [
  ...COMMON_FILTER_OPERATORS,
  "gt",
  "gte",
  "lt",
  "lte",
] as const;

export const TEXT_FILTER_OPERATORS: readonly FilterOperator[] = [
  ...COMMON_FILTER_OPERATORS,
  "contains",
  "startswith",
  "endswith",
] as const;

export const FILTER_OPERATORS_BY_FIELD_TYPE: Record<FieldType, readonly FilterOperator[]> = {
  text: TEXT_FILTER_OPERATORS,
  number: ORDERED_FILTER_OPERATORS,
  decimal: ORDERED_FILTER_OPERATORS,
  boolean: COMMON_FILTER_OPERATORS,
  date: ORDERED_FILTER_OPERATORS,
  datetime: ORDERED_FILTER_OPERATORS,
  select: COMMON_FILTER_OPERATORS,
  many_to_one: COMMON_FILTER_OPERATORS,
  one_to_many: [],
  many_to_many: [],
};

export const SYSTEM_COLUMN_NAMES = [
  "id",
  "createdAt",
  "updatedAt",
  "createdBy",
  "updatedBy",
] as const;
export type SystemColumnName = (typeof SYSTEM_COLUMN_NAMES)[number];

export const SYSTEM_COLUMN_FILTER_OPERATORS: Record<SystemColumnName, readonly FilterOperator[]> = {
  id: COMMON_FILTER_OPERATORS,
  createdAt: ORDERED_FILTER_OPERATORS,
  updatedAt: ORDERED_FILTER_OPERATORS,
  createdBy: COMMON_FILTER_OPERATORS,
  updatedBy: COMMON_FILTER_OPERATORS,
};

export const UI_FILTER_OPERATORS = [
  "contains",
  "startswith",
  "endswith",
  "eq",
  "ne",
  "gt",
  "gte",
  "lt",
  "lte",
  "is_empty",
  "is_not_empty",
] as const;

export const UiFilterOperatorSchema = z.enum(UI_FILTER_OPERATORS);
export type UiFilterOperator = z.infer<typeof UiFilterOperatorSchema>;

export const UI_FILTER_OPERATORS_BY_FIELD_TYPE: Record<FieldType, readonly UiFilterOperator[]> = {
  text: ["contains", "startswith", "endswith", "eq", "ne", "is_empty", "is_not_empty"],
  number: ["eq", "ne", "gt", "gte", "lt", "lte", "is_empty", "is_not_empty"],
  decimal: ["eq", "ne", "gt", "gte", "lt", "lte", "is_empty", "is_not_empty"],
  boolean: ["eq", "is_empty"],
  date: ["eq", "ne", "lt", "lte", "gt", "gte", "is_empty", "is_not_empty"],
  datetime: ["lt", "gt", "is_empty", "is_not_empty"],
  select: ["eq", "ne", "is_empty", "is_not_empty"],
  many_to_one: ["eq", "ne", "is_empty", "is_not_empty"],
  one_to_many: [],
  many_to_many: [],
};

export const UI_SYSTEM_COLUMN_NAMES = ["createdAt", "updatedAt", "createdBy", "updatedBy"] as const;
export type UiSystemColumnName = (typeof UI_SYSTEM_COLUMN_NAMES)[number];

export const UI_SYSTEM_COLUMN_FILTER_OPERATORS: Record<
  UiSystemColumnName,
  readonly UiFilterOperator[]
> = {
  createdAt: ["lt", "gt", "is_empty", "is_not_empty"],
  updatedAt: ["lt", "gt", "is_empty", "is_not_empty"],
  createdBy: ["eq", "ne", "is_empty", "is_not_empty"],
  updatedBy: ["eq", "ne", "is_empty", "is_not_empty"],
};

export function uiOperatorToApiOperator(op: UiFilterOperator): FilterOperator {
  if (op === "is_empty" || op === "is_not_empty") {
    return "isnull";
  }
  return op;
}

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

export const RoleNameSchema = ApiNameSchema;

export const PermissionInputSchema = z.object({
  role: RoleNameSchema,
  modelId: z.string().min(1),
  canRead: z.boolean(),
  canCreate: z.boolean(),
  canUpdate: z.boolean(),
  canDelete: z.boolean(),
});
export type PermissionInput = z.infer<typeof PermissionInputSchema>;

export interface PermissionDto {
  role: string;
  modelId: string;
  canRead: boolean;
  canCreate: boolean;
  canUpdate: boolean;
  canDelete: boolean;
}

export interface DataPageMeta {
  limit: number;
  offset: number;
  hasMore: boolean;
  total?: number;
}

export const DataPageMetaSchema = z.object({
  limit: z.number().int(),
  offset: z.number().int(),
  hasMore: z.boolean(),
  total: z.number().int().optional(),
});

export interface DataRecord extends Record<string, unknown> {
  id: string;
  createdAt?: string;
  updatedAt?: string;
  createdBy?: string | null;
  updatedBy?: string | null;
  archivedAt?: string | null;
}

export const DataRecordSchema = z
  .object({
    id: z.string(),
    createdAt: z.string().optional(),
    updatedAt: z.string().optional(),
    createdBy: z.string().nullable().optional(),
    updatedBy: z.string().nullable().optional(),
    archivedAt: z.string().nullable().optional(),
  })
  .passthrough();

export const ARCHIVED_FILTER_VALUES = ["active", "all", "only"] as const;
export const ArchivedFilterSchema = z.enum(ARCHIVED_FILTER_VALUES);
export type ArchivedFilter = z.infer<typeof ArchivedFilterSchema>;

export const RECORD_HISTORY_ACTIONS = ["create", "update", "delete", "archive", "restore"] as const;
export const RecordHistoryActionSchema = z.enum(RECORD_HISTORY_ACTIONS);
export type RecordHistoryAction = z.infer<typeof RecordHistoryActionSchema>;

export const RecordHistoryChangeSchema = z.object({
  old: z.unknown(),
  new: z.unknown(),
});
export type RecordHistoryChange = z.infer<typeof RecordHistoryChangeSchema>;

export const RecordHistoryEntrySchema = z.object({
  id: z.string(),
  action: RecordHistoryActionSchema,
  actorId: z.string().nullable(),
  changes: z.record(z.string(), RecordHistoryChangeSchema),
  createdAt: z.string(),
});
export type RecordHistoryEntry = z.infer<typeof RecordHistoryEntrySchema>;

export const RecordHistoryListResponseSchema = z.object({
  data: z.array(RecordHistoryEntrySchema),
  page: DataPageMetaSchema,
});
export type RecordHistoryListResponse = z.infer<typeof RecordHistoryListResponseSchema>;

export interface ListDataResponse<T = DataRecord> {
  data: T[];
  page: DataPageMeta;
}

export const ListDataResponseSchema = z.object({
  data: z.array(DataRecordSchema),
  page: DataPageMetaSchema,
});

export interface SingleDataResponse<T = DataRecord> {
  data: T;
}
