import { z } from "zod";
import { ArchivedFilterSchema, FilterNodeSchema, RoleNameSchema } from "./data.js";
import { ApiNameSchema } from "./metadata.js";

export const AGGREGATE_FUNCTIONS = ["count", "sum", "avg", "min", "max"] as const;
export type AggregateFunction = (typeof AGGREGATE_FUNCTIONS)[number];

export const DATE_BUCKETS = ["day", "month", "year"] as const;
export type DateBucket = (typeof DATE_BUCKETS)[number];

export const AggregateGroupByItemSchema = z
  .object({
    field: ApiNameSchema,
    dateBucket: z.enum(DATE_BUCKETS).optional(),
  })
  .strict();
export type AggregateGroupByItem = z.infer<typeof AggregateGroupByItemSchema>;

export const AggregateMetricItemSchema = z
  .object({
    fn: z.enum(AGGREGATE_FUNCTIONS),
    field: ApiNameSchema.optional(),
    alias: ApiNameSchema,
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.fn !== "count" && !val.field) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["field"],
        message: "Field is required for sum, avg, min, and max metrics.",
      });
    }
  });
export type AggregateMetricItem = z.infer<typeof AggregateMetricItemSchema>;

export const AggregateSortItemSchema = z
  .object({
    by: ApiNameSchema,
    dir: z.enum(["asc", "desc"]),
  })
  .strict();
export type AggregateSortItem = z.infer<typeof AggregateSortItemSchema>;

export const AggregateQueryInputSchema = z
  .object({
    groupBy: z.array(AggregateGroupByItemSchema).max(3).default([]),
    metrics: z.array(AggregateMetricItemSchema).min(1).max(10),
    filter: FilterNodeSchema.optional(),
    archived: ArchivedFilterSchema.default("active"),
    sort: z.array(AggregateSortItemSchema).max(3).optional(),
    limit: z.number().int().min(1).max(200).default(50),
  })
  .strict()
  .superRefine((val, ctx) => {
    const aliases = new Set<string>();
    for (let i = 0; i < val.metrics.length; i += 1) {
      const m = val.metrics[i];
      if (!m) continue;
      if (aliases.has(m.alias)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["metrics", i, "alias"],
          message: `Duplicate metric alias "${m.alias}".`,
        });
      }
      aliases.add(m.alias);
    }
    const groupFields = new Set<string>();
    for (let i = 0; i < val.groupBy.length; i += 1) {
      const g = val.groupBy[i];
      if (!g) continue;
      if (groupFields.has(g.field)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["groupBy", i, "field"],
          message: `Duplicate groupBy field "${g.field}".`,
        });
      }
      groupFields.add(g.field);
    }
  });
export type AggregateQueryInput = z.input<typeof AggregateQueryInputSchema>;
export type ParsedAggregateQueryInput = z.infer<typeof AggregateQueryInputSchema>;

export const AggregateCellValueSchema = z.union([z.string(), z.number(), z.boolean(), z.null()]);
export type AggregateCellValue = z.infer<typeof AggregateCellValueSchema>;

export const AggregateRowSchema = z.record(z.string(), AggregateCellValueSchema);
export type AggregateRow = z.infer<typeof AggregateRowSchema>;

export const AggregateResultSchema = z.object({
  rows: z.array(AggregateRowSchema),
  totalGroups: z.number().int().min(0),
  groupLabels: z.record(z.string(), z.record(z.string(), z.string())).optional(),
});
export type AggregateResult = z.infer<typeof AggregateResultSchema>;

export const DASHBOARD_WIDGET_TYPES = ["kpi", "bar", "donut", "table"] as const;
export type DashboardWidgetType = (typeof DASHBOARD_WIDGET_TYPES)[number];

export const DashboardWidgetQuerySchema = z
  .object({
    filter: FilterNodeSchema.optional(),
  })
  .strict();
export type DashboardWidgetQuery = z.infer<typeof DashboardWidgetQuerySchema>;

export const DashboardWidgetSchema = z
  .object({
    id: z.string().trim().min(1).max(100),
    type: z.enum(DASHBOARD_WIDGET_TYPES),
    title: z.string().trim().min(1).max(120),
    appApiName: ApiNameSchema,
    modelApiName: ApiNameSchema,
    groupBy: ApiNameSchema.optional(),
    dateBucket: z.enum(DATE_BUCKETS).optional(),
    metric: AggregateMetricItemSchema,
    metrics: z.array(AggregateMetricItemSchema).min(1).max(10).optional(),
    query: DashboardWidgetQuerySchema.optional(),
    limit: z.number().int().min(1).max(200).optional(),
  })
  .strict();
export type DashboardWidget = z.infer<typeof DashboardWidgetSchema>;

export const DashboardDtoSchema = z.object({
  id: z.string(),
  appId: z.string().nullable(),
  name: ApiNameSchema,
  label: z.string(),
  description: z.string().nullable(),
  widgets: z.array(DashboardWidgetSchema),
  allowedRoles: z.array(RoleNameSchema),
  packageManaged: z.boolean().optional(),
  enabled: z.boolean(),
  revision: z.number().int().min(1),
  createdBy: z.string().nullable(),
  updatedBy: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type DashboardDto = z.infer<typeof DashboardDtoSchema>;

export const CreateDashboardInputSchema = z
  .object({
    appId: z.string().min(1).nullable().optional(),
    name: ApiNameSchema,
    label: z.string().trim().min(1).max(120),
    description: z.string().trim().max(500).nullable().optional(),
    widgets: z.array(DashboardWidgetSchema).max(24).default([]),
    allowedRoles: z.array(RoleNameSchema).max(20).default([]),
    enabled: z.boolean().default(true),
  })
  .strict();
export type CreateDashboardInput = z.input<typeof CreateDashboardInputSchema>;

export const UpdateDashboardInputSchema = z
  .object({
    baseRevision: z.number().int().min(1),
    appId: z.string().min(1).nullable().optional(),
    name: ApiNameSchema.optional(),
    label: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(500).nullable().optional(),
    widgets: z.array(DashboardWidgetSchema).max(24).optional(),
    allowedRoles: z.array(RoleNameSchema).max(20).optional(),
    enabled: z.boolean().optional(),
  })
  .strict();
export type UpdateDashboardInput = z.input<typeof UpdateDashboardInputSchema>;

export const DashboardListResponseSchema = z.object({
  dashboards: z.array(DashboardDtoSchema),
});
export type DashboardListResponse = z.infer<typeof DashboardListResponseSchema>;

export const ModelIndexDtoSchema = z.object({
  id: z.string(),
  appId: z.string(),
  modelId: z.string(),
  name: ApiNameSchema,
  fieldIds: z.array(z.string()),
  fieldApiNames: z.array(ApiNameSchema),
  isUnique: z.boolean(),
  packageManaged: z.boolean().optional(),
  createdBy: z.string().nullable(),
  createdAt: z.string(),
});
export type ModelIndexDto = z.infer<typeof ModelIndexDtoSchema>;

export const CreateModelIndexInputSchema = z
  .object({
    name: ApiNameSchema,
    fieldIds: z.array(z.string().min(1)).min(1).max(6),
    isUnique: z.boolean().default(false),
  })
  .strict();
export type CreateModelIndexInput = z.input<typeof CreateModelIndexInputSchema>;

export const ModelIndexListResponseSchema = z.object({
  indexes: z.array(ModelIndexDtoSchema),
});
export type ModelIndexListResponse = z.infer<typeof ModelIndexListResponseSchema>;
