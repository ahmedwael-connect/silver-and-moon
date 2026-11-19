import { z } from "zod";
import { ApiNameSchema } from "./metadata.js";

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

export interface DataRecord extends Record<string, unknown> {
  id: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string | null;
  updatedBy: string | null;
}

export interface ListDataResponse<T = DataRecord> {
  data: T[];
  page: DataPageMeta;
}

export interface SingleDataResponse<T = DataRecord> {
  data: T;
}
