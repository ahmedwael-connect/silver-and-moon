import { z } from "zod";
import {
  ApiNameSchema,
  CreateFieldInputSchema,
  FieldDisplayStyleSchema,
  type FieldType,
  FieldWidgetSchema,
  ModelScopeSchema,
  ModelWithFieldsDtoSchema,
  OnDeleteSchema,
} from "./metadata.js";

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
  image: ["isnull"],
  file: ["isnull"],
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
  image: ["is_empty", "is_not_empty"],
  file: ["is_empty", "is_not_empty"],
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

export const OneToManyUpdateItemSchema = z.object({
  id: z.string().uuid(),
  data: z.record(z.string(), z.unknown()),
});

export const OneToManyMutationSchema = z.object({
  create: z.array(z.record(z.string(), z.unknown())).optional(),
  update: z.array(OneToManyUpdateItemSchema).optional(),
  delete: z.array(z.string().uuid()).optional(),
  link: z.array(z.string().uuid()).optional(),
  unlink: z.array(z.string().uuid()).optional(),
});
export type OneToManyMutation = z.infer<typeof OneToManyMutationSchema>;

export const RelationOptionsRequestSchema = z.object({
  q: z.string().max(200).optional(),
  limit: z.number().int().min(1).max(100).default(20),
  offset: z.number().int().min(0).default(0),
  parentId: z.string().uuid().nullable().optional(),
  dynamicDomain: FilterNodeSchema.nullable().optional(),
});
export type RelationOptionsRequest = z.input<typeof RelationOptionsRequestSchema>;

export const RelationOptionItemSchema = z.object({
  id: z.string(),
  label: z.string(),
  record: DataRecordSchema,
});
export type RelationOptionItem = z.infer<typeof RelationOptionItemSchema>;

export const RelationOptionsResponseSchema = z.object({
  items: z.array(RelationOptionItemSchema),
  total: z.number().int().min(0),
  hasMore: z.boolean(),
});
export type RelationOptionsResponse = z.infer<typeof RelationOptionsResponseSchema>;

export const ManyToOneFieldConfigSchema = z
  .object({
    targetModelId: z.string().min(1, "targetModelId is required"),
    onDelete: OnDeleteSchema.default("restrict"),
    domain: FilterNodeSchema.nullable().optional(),
    widget: FieldWidgetSchema.optional(),
    displayStyle: FieldDisplayStyleSchema.optional(),
  })
  .strict();
export type ManyToOneFieldConfig = z.infer<typeof ManyToOneFieldConfigSchema>;

export const OneToManyFieldConfigSchema = z
  .object({
    targetModelId: z.string().min(1, "targetModelId is required"),
    inverseFieldId: z.string().min(1, "inverseFieldId is required"),
    columns: z.array(z.string().min(1)).optional(),
    sumColumns: z.array(z.string().min(1)).optional(),
    domain: FilterNodeSchema.nullable().optional(),
    allowLinkExisting: z.boolean().optional(),
    allowCreateNew: z.boolean().optional(),
    allowReassign: z.boolean().optional(),
    widget: FieldWidgetSchema.optional(),
    displayStyle: FieldDisplayStyleSchema.optional(),
  })
  .strict();
export type OneToManyFieldConfig = z.infer<typeof OneToManyFieldConfigSchema>;

export const ManyToManyFieldConfigSchema = z
  .object({
    targetModelId: z.string().min(1, "targetModelId is required"),
    domain: FilterNodeSchema.nullable().optional(),
    widget: FieldWidgetSchema.optional(),
    displayStyle: FieldDisplayStyleSchema.optional(),
  })
  .strict();
export type ManyToManyFieldConfig = z.infer<typeof ManyToManyFieldConfigSchema>;

export const OneToManyWizardFieldSchema = z
  .object({
    apiName: ApiNameSchema,
    label: z.string().trim().min(1, "Label is required").max(120),
    columns: z.array(z.string().min(1)).optional(),
    sumColumns: z.array(z.string().min(1)).optional(),
    domain: FilterNodeSchema.nullable().optional(),
    widget: FieldWidgetSchema.optional(),
    allowLinkExisting: z.boolean().optional(),
    allowCreateNew: z.boolean().optional(),
    allowReassign: z.boolean().optional(),
  })
  .strict();
export type OneToManyWizardField = z.infer<typeof OneToManyWizardFieldSchema>;

export const OneToManyWizardAutoInverseSchema = z
  .object({
    apiName: ApiNameSchema,
    label: z.string().trim().min(1, "Label is required").max(120),
    onDelete: OnDeleteSchema.default("restrict"),
    required: z.boolean().optional(),
  })
  .strict();
export type OneToManyWizardAutoInverse = z.infer<typeof OneToManyWizardAutoInverseSchema>;

export const OneToManyWizardExistingModelInputSchema = z
  .object({
    mode: z.literal("existing_model"),
    targetModelId: z.string().min(1, "targetModelId is required"),
    inverseFieldId: z.string().min(1).optional(),
    autoInverse: OneToManyWizardAutoInverseSchema.optional(),
    field: OneToManyWizardFieldSchema,
  })
  .strict()
  .superRefine((val, ctx) => {
    if (!val.inverseFieldId && !val.autoInverse) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["inverseFieldId"],
        message: "Provide either inverseFieldId or autoInverse.",
      });
    }
    if (val.inverseFieldId && val.autoInverse) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["autoInverse"],
        message: "Provide only one of inverseFieldId or autoInverse.",
      });
    }
  });
export type OneToManyWizardExistingModelInput = z.infer<
  typeof OneToManyWizardExistingModelInputSchema
>;

export const OneToManyWizardNewChildModelInputSchema = z
  .object({
    mode: z.literal("new_child_model"),
    childModel: z
      .object({
        apiName: ApiNameSchema,
        label: z.string().trim().min(1, "Label is required").max(120),
        scope: ModelScopeSchema.optional(),
        fields: z.array(CreateFieldInputSchema).default([]),
      })
      .strict(),
    inverseField: z
      .object({
        apiName: ApiNameSchema,
        label: z.string().trim().min(1, "Label is required").max(120),
        onDelete: OnDeleteSchema.default("cascade"),
        required: z.boolean().optional(),
      })
      .strict(),
    field: OneToManyWizardFieldSchema,
  })
  .strict();
export type OneToManyWizardNewChildModelInput = z.infer<
  typeof OneToManyWizardNewChildModelInputSchema
>;

export const OneToManyWizardInputSchema = z.discriminatedUnion("mode", [
  OneToManyWizardExistingModelInputSchema,
  OneToManyWizardNewChildModelInputSchema,
]);
export type OneToManyWizardInput = z.input<typeof OneToManyWizardInputSchema>;
export type ParsedOneToManyWizardInput = z.infer<typeof OneToManyWizardInputSchema>;

export const OneToManyWizardResultSchema = z.object({
  parentModel: ModelWithFieldsDtoSchema,
  targetModel: ModelWithFieldsDtoSchema,
  createdInverseFieldId: z.string().nullable(),
  inverseFieldId: z.string(),
  createdFieldId: z.string(),
  createdChildModel: z.boolean(),
});
export type OneToManyWizardResult = z.infer<typeof OneToManyWizardResultSchema>;

export const PIVOT_DATE_BUCKETS = ["day", "month", "year"] as const;
export const PivotDateBucketSchema = z.enum(PIVOT_DATE_BUCKETS);
export type PivotDateBucket = z.infer<typeof PivotDateBucketSchema>;

export const PIVOT_MEASURE_FNS = ["count", "sum", "avg", "min", "max"] as const;
export const PivotMeasureFnSchema = z.enum(PIVOT_MEASURE_FNS);
export type PivotMeasureFn = z.infer<typeof PivotMeasureFnSchema>;

export const PivotDimensionSchema = z
  .object({
    field: ApiNameSchema,
    dateBucket: PivotDateBucketSchema.optional(),
  })
  .strict();
export type PivotDimension = z.infer<typeof PivotDimensionSchema>;

export const PivotMeasureSchema = z
  .object({
    fn: PivotMeasureFnSchema,
    field: ApiNameSchema.optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.fn !== "count" && !val.field) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["field"],
        message: "Field is required for sum, avg, min, and max pivot measures.",
      });
    }
  });
export type PivotMeasure = z.infer<typeof PivotMeasureSchema>;

export const PivotQueryInputSchema = z
  .object({
    row: PivotDimensionSchema,
    col: PivotDimensionSchema.optional(),
    measure: PivotMeasureSchema,
    filter: FilterNodeSchema.optional(),
    archived: ArchivedFilterSchema.default("active"),
    limit: z.number().int().min(1).max(200).default(100),
  })
  .strict();
export type PivotQueryInput = z.input<typeof PivotQueryInputSchema>;
export type ParsedPivotQueryInput = z.infer<typeof PivotQueryInputSchema>;

export const PivotCellSchema = z.object({
  rowKey: z.string(),
  colKey: z.string().nullable(),
  value: z.number().nullable(),
  count: z.number().int().min(0),
});
export type PivotCell = z.infer<typeof PivotCellSchema>;

export const PivotAxisItemSchema = z.object({
  key: z.string(),
  label: z.string(),
});
export type PivotAxisItem = z.infer<typeof PivotAxisItemSchema>;

export const PivotResultSchema = z.object({
  rows: z.array(PivotAxisItemSchema),
  cols: z.array(PivotAxisItemSchema),
  cells: z.array(PivotCellSchema),
  rowTotals: z.record(z.string(), z.number().nullable()),
  colTotals: z.record(z.string(), z.number().nullable()),
  grandTotal: z.number().nullable(),
  totalCount: z.number().int().min(0),
});
export type PivotResult = z.infer<typeof PivotResultSchema>;
