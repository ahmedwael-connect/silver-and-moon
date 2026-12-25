import { z } from "zod";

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
