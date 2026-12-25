import { z } from "zod";
import { UiEffectSchema } from "./actions.js";
import { type FilterNode, FilterNodeSchema } from "./data.js";
import { ApiNameSchema } from "./metadata.js";

export const SCRIPT_TRIGGERS = [
  "before_create",
  "after_create",
  "before_update",
  "after_update",
  "before_delete",
  "after_delete",
  "field_change",
  "action",
  "scheduled",
  "library",
  "on_load",
] as const;

export type ScriptTrigger = (typeof SCRIPT_TRIGGERS)[number];

export const ScriptTriggerSchema = z.enum(SCRIPT_TRIGGERS);

export const SCRIPT_RUN_STATUSES = ["ok", "aborted", "error", "timeout", "memory_limit"] as const;

export type ScriptRunStatus = (typeof SCRIPT_RUN_STATUSES)[number];

export const ScriptRunStatusSchema = z.enum(SCRIPT_RUN_STATUSES);

export const ScriptLogItemSchema = z.object({
  level: z.enum(["info", "warn", "error"]),
  message: z.string(),
});

export type ScriptLogItem = z.infer<typeof ScriptLogItemSchema>;

export const ScriptFieldErrorSchema = z.object({
  field: z.string().optional(),
  code: z.string(),
  message: z.string(),
});

export type ScriptFieldError = z.infer<typeof ScriptFieldErrorSchema>;

export const WATCH_FIELD_PATH_REGEX = /^[a-z][a-z0-9_]*(\.([a-z][a-z0-9_]*|\*))?$/;

export const WatchFieldPathSchema = z
  .string()
  .trim()
  .regex(
    WATCH_FIELD_PATH_REGEX,
    "Watch field must be a field apiName or 1-hop child dot-path (e.g. order_lines.subtotal or order_lines.*)",
  );

export const ScriptDtoSchema = z.object({
  id: z.string().min(1),
  appId: z.string().min(1),
  modelId: z.string().min(1).nullable(),
  name: ApiNameSchema,
  label: z.string().min(1),
  trigger: ScriptTriggerSchema,
  watchFields: z.array(WatchFieldPathSchema).max(50).nullable().optional(),
  sourceTs: z.string(),
  sealed: z.boolean().optional(),
  packageManaged: z.boolean().optional(),
  enabled: z.boolean(),
  revision: z.number().int().min(1),
  createdBy: z.string().nullable(),
  updatedBy: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type ScriptDto = z.infer<typeof ScriptDtoSchema>;

export const ScriptVersionDtoSchema = z.object({
  id: z.string().min(1),
  scriptId: z.string().min(1),
  revision: z.number().int().min(1),
  sourceTs: z.string(),
  createdBy: z.string().nullable(),
  createdAt: z.string(),
});

export type ScriptVersionDto = z.infer<typeof ScriptVersionDtoSchema>;

export const ScriptLogEntryDtoSchema = z.object({
  id: z.string().uuid(),
  scriptId: z.string().min(1).nullable(),
  scriptName: z.string(),
  revision: z.number().int().min(1),
  trigger: ScriptTriggerSchema,
  status: ScriptRunStatusSchema,
  durationMs: z.number().int().min(0),
  userId: z.string().nullable(),
  companyId: z.string().uuid().nullable(),
  correlationId: z.string().nullable(),
  errorCode: z.string().nullable(),
  errorMessage: z.string().nullable(),
  logs: z.array(ScriptLogItemSchema),
  createdAt: z.string(),
});

export type ScriptLogEntryDto = z.infer<typeof ScriptLogEntryDtoSchema>;

export const CreateScriptInputSchema = z.object({
  appId: z.string().min(1),
  modelId: z.string().min(1).nullable().optional(),
  name: ApiNameSchema,
  label: z.string().trim().min(1).max(120),
  trigger: ScriptTriggerSchema,
  watchFields: z.array(WatchFieldPathSchema).max(50).nullable().optional(),
  sourceTs: z.string().min(1),
  enabled: z.boolean().optional(),
});

export type CreateScriptInput = z.infer<typeof CreateScriptInputSchema>;

export const UpdateScriptInputSchema = z.object({
  baseRevision: z.number().int().min(1),
  label: z.string().trim().min(1).max(120).optional(),
  trigger: ScriptTriggerSchema.optional(),
  modelId: z.string().min(1).nullable().optional(),
  watchFields: z.array(WatchFieldPathSchema).max(50).nullable().optional(),
  sourceTs: z.string().min(1).optional(),
  enabled: z.boolean().optional(),
});

export type UpdateScriptInput = z.infer<typeof UpdateScriptInputSchema>;

export const DryRunScriptInputSchema = z.object({
  record: z.record(z.string(), z.unknown()).default({}),
  previous: z.record(z.string(), z.unknown()).nullable().optional(),
  companyId: z.string().uuid().nullable().optional(),
  nowIso: z.string().optional(),
  sourceTs: z.string().min(1).optional(),
});

export type DryRunScriptInput = z.infer<typeof DryRunScriptInputSchema>;

export const DynamicSelectOptionSchema = z.object({
  value: z.string(),
  label: z.string(),
});
export type DynamicSelectOption = z.infer<typeof DynamicSelectOptionSchema>;

export const DynamicFieldOverrideSchema = z.object({
  options: z.array(DynamicSelectOptionSchema).optional(),
  domain: FilterNodeSchema.nullable().optional(),
  hidden: z.boolean().optional(),
  readOnly: z.boolean().optional(),
  required: z.boolean().optional(),
  label: z.string().min(1).max(120).optional(),
  value: z.unknown().optional(),
});
export type DynamicFieldOverride = z.infer<typeof DynamicFieldOverrideSchema>;

export const DryRunScriptResultSchema = z.object({
  status: ScriptRunStatusSchema,
  result: z.unknown().nullable(),
  logs: z.array(ScriptLogItemSchema),
  durationMs: z.number().int().min(0),
  errorCode: z.string().nullable(),
  errorMessage: z.string().nullable(),
  fieldErrors: z.array(ScriptFieldErrorSchema).optional(),
  uiEffects: z.array(UiEffectSchema).optional(),
  fieldOverrides: z.record(z.string(), DynamicFieldOverrideSchema).optional(),
});

export type DryRunScriptResult = z.infer<typeof DryRunScriptResultSchema>;

export const ScriptTypesResponseSchema = z.object({
  dts: z.string(),
  generatedAt: z.string(),
});

export type ScriptTypesResponse = z.infer<typeof ScriptTypesResponseSchema>;

export const ScriptPageSchema = z.object({
  limit: z.number().int().min(1),
  offset: z.number().int().min(0),
  hasMore: z.boolean(),
  total: z.number().int().min(0).optional(),
});

export const ScriptListResponseSchema = z.object({
  data: z.array(ScriptDtoSchema),
  page: ScriptPageSchema,
});

export type ScriptListResponse = z.infer<typeof ScriptListResponseSchema>;

export const ScriptVersionListResponseSchema = z.object({
  data: z.array(ScriptVersionDtoSchema),
});

export type ScriptVersionListResponse = z.infer<typeof ScriptVersionListResponseSchema>;

export const ScriptLogListResponseSchema = z.object({
  data: z.array(ScriptLogEntryDtoSchema),
  page: ScriptPageSchema,
});

export type ScriptLogListResponse = z.infer<typeof ScriptLogListResponseSchema>;

export const OnLoadInputSchema = z.object({
  values: z.record(z.string(), z.unknown()).default({}),
  recordId: z.string().uuid().nullable().optional(),
});
export type OnLoadInput = z.infer<typeof OnLoadInputSchema>;

export const OnLoadResponseSchema = z.object({
  updates: z.record(z.string(), z.unknown()).default({}),
  fieldOverrides: z.record(z.string(), DynamicFieldOverrideSchema).default({}),
  uiEffects: z.array(UiEffectSchema).optional(),
});
export type OnLoadResponse = z.infer<typeof OnLoadResponseSchema>;

export const APP_SECRET_NAME_REGEX = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;

export const AppSecretDtoSchema = z.object({
  id: z.string().min(1),
  appId: z.string().min(1),
  name: z.string().min(1),
  createdBy: z.string().nullable(),
  updatedBy: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type AppSecretDto = z.infer<typeof AppSecretDtoSchema>;

export const UpsertAppSecretInputSchema = z.object({
  name: z
    .string()
    .trim()
    .regex(
      APP_SECRET_NAME_REGEX,
      "Secret name must start with a letter or underscore and contain only letters, digits, and underscores (max 64 chars)",
    ),
  value: z.string().min(1).max(16384),
});
export type UpsertAppSecretInput = z.infer<typeof UpsertAppSecretInputSchema>;

export const AppHttpAllowlistEntryDtoSchema = z.object({
  id: z.string().min(1),
  appId: z.string().min(1),
  hostname: z.string().min(1),
  description: z.string().nullable(),
  createdBy: z.string().nullable(),
  createdAt: z.string(),
});
export type AppHttpAllowlistEntryDto = z.infer<typeof AppHttpAllowlistEntryDtoSchema>;

export const AddAppHttpAllowlistInputSchema = z.object({
  hostname: z.string().trim().min(1).max(253),
  description: z.string().trim().max(240).nullable().optional(),
});
export type AddAppHttpAllowlistInput = z.infer<typeof AddAppHttpAllowlistInputSchema>;

export const ORM_MAX_INCLUDE_FIELDS = 5;

export const ORM_OPERATORS = [
  "eq",
  "neq",
  "gt",
  "gte",
  "lt",
  "lte",
  "in",
  "notIn",
  "contains",
  "startsWith",
  "isNull",
] as const;

export type OrmOperator = (typeof ORM_OPERATORS)[number];

export interface OrmOperatorMap {
  eq?: unknown;
  neq?: unknown;
  gt?: unknown;
  gte?: unknown;
  lt?: unknown;
  lte?: unknown;
  in?: unknown[];
  notIn?: unknown[];
  contains?: string;
  startsWith?: string;
  isNull?: boolean;
}

export type OrmWhereFilter = FilterNode | Record<string, unknown>;

export interface OrmScheduleActivityInput {
  type: string;
  summary: string;
  note?: string;
  dueDays?: number;
  dueDate?: string;
  assignedTo?: string;
}
