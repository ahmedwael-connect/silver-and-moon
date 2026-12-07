import { z } from "zod";
import { ArchivedFilterSchema, UiFilterOperatorSchema } from "./data.js";

export const MAX_BULK_IDS = 200;

export const BulkIdsSchema = z.array(z.string().uuid()).min(1).max(MAX_BULK_IDS);

export const BulkOperationSchema = z.discriminatedUnion("operation", [
  z.object({
    operation: z.literal("update"),
    ids: BulkIdsSchema,
    patch: z.record(z.string(), z.unknown()).refine((obj) => Object.keys(obj).length > 0, {
      message: "Bulk update patch must include at least one field",
    }),
  }),
  z.object({
    operation: z.literal("archive"),
    ids: BulkIdsSchema,
  }),
  z.object({
    operation: z.literal("restore"),
    ids: BulkIdsSchema,
  }),
  z.object({
    operation: z.literal("delete"),
    ids: BulkIdsSchema,
  }),
  z.object({
    operation: z.literal("action"),
    ids: BulkIdsSchema,
    actionName: z.string().min(1).max(100),
    payload: z.record(z.string(), z.unknown()).optional(),
    confirmed: z.boolean().optional(),
  }),
]);
export type BulkOperation = z.infer<typeof BulkOperationSchema>;

export interface BulkOperationResult {
  operation: BulkOperation["operation"];
  processedCount: number;
  recordIds: string[];
}

export interface BulkOperationFailure {
  failedRecordId: string;
  failedIndex: number;
  reason: string;
}

export const SAVED_VIEW_SCOPES = ["personal", "role", "company"] as const;
export const SavedViewScopeSchema = z.enum(SAVED_VIEW_SCOPES);
export type SavedViewScope = z.infer<typeof SavedViewScopeSchema>;

export const SavedViewFilterConditionSchema = z.object({
  field: z.string().min(1).max(100),
  op: UiFilterOperatorSchema,
  value: z.unknown().optional(),
});
export type SavedViewFilterCondition = z.infer<typeof SavedViewFilterConditionSchema>;

export const SavedViewFilterSchema = z.object({
  match: z.enum(["all", "any"]),
  conditions: z.array(SavedViewFilterConditionSchema).max(20),
});
export type SavedViewFilter = z.infer<typeof SavedViewFilterSchema>;

export const SavedViewSortEntrySchema = z.object({
  field: z.string().min(1).max(100),
  direction: z.enum(["asc", "desc"]),
});
export type SavedViewSortEntry = z.infer<typeof SavedViewSortEntrySchema>;

export const SavedViewConfigSchema = z.object({
  q: z.string().max(200).optional(),
  filter: SavedViewFilterSchema.optional(),
  sort: z.array(SavedViewSortEntrySchema).max(3).optional(),
  size: z.union([z.literal(25), z.literal(50), z.literal(100)]).optional(),
  archived: ArchivedFilterSchema.optional(),
  viewMode: z.enum(["table", "kanban", "calendar"]).optional(),
  groupBy: z.string().max(100).nullable().optional(),
  dateField: z.string().max(100).nullable().optional(),
  columns: z.array(z.string().min(1).max(100)).max(100).optional(),
});
export type SavedViewConfig = z.infer<typeof SavedViewConfigSchema>;

export const CreateSavedViewInputSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    scope: SavedViewScopeSchema.default("personal"),
    targetRole: z.string().trim().min(1).max(60).nullable().optional(),
    isDefault: z.boolean().default(false),
    config: SavedViewConfigSchema,
  })
  .superRefine((val, ctx) => {
    if (val.scope === "role" && (!val.targetRole || val.targetRole.trim().length === 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["targetRole"],
        message: "targetRole is required when scope is 'role'",
      });
    }
    if (val.scope !== "role" && val.targetRole !== undefined && val.targetRole !== null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["targetRole"],
        message: "targetRole is only allowed when scope is 'role'",
      });
    }
  });
export type CreateSavedViewInput = z.infer<typeof CreateSavedViewInputSchema>;

export const UpdateSavedViewInputSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  isDefault: z.boolean().optional(),
  config: SavedViewConfigSchema.optional(),
});
export type UpdateSavedViewInput = z.infer<typeof UpdateSavedViewInputSchema>;

export interface SavedViewDto {
  id: string;
  companyId: string | null;
  modelId: string;
  ownerUserId: string;
  scope: SavedViewScope;
  targetRole: string | null;
  name: string;
  isDefault: boolean;
  config: SavedViewConfig;
  createdAt: string;
  updatedAt: string;
}
