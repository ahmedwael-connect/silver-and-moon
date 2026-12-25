import { z } from "zod";
import { FilterNodeSchema } from "./data.js";
import { ApiNameSchema } from "./metadata.js";

/**
 * M63: No-Code Automated Actions Engine (Odoo `base.automation`) shared schemas & constants.
 */

export const AUTOMATION_TRIGGERS = [
  "on_create",
  "on_update",
  "on_state_change",
  "on_archive_or_delete",
] as const;
export type AutomationTrigger = (typeof AUTOMATION_TRIGGERS)[number];
export const AutomationTriggerSchema = z.enum(AUTOMATION_TRIGGERS);

export const AUTOMATION_ACTION_KINDS = [
  "update_fields",
  "send_email_template",
  "create_activity",
  "post_chatter_note",
  "run_doc_conversion",
] as const;
export type AutomationActionKind = (typeof AUTOMATION_ACTION_KINDS)[number];
export const AutomationActionKindSchema = z.enum(AUTOMATION_ACTION_KINDS);

export const AUTOMATION_RUN_STATUSES = ["succeeded", "failed", "skipped"] as const;
export type AutomationRunStatus = (typeof AUTOMATION_RUN_STATUSES)[number];
export const AutomationRunStatusSchema = z.enum(AUTOMATION_RUN_STATUSES);

export const AUTOMATION_MAX_DEPTH = 3;
export const AUTOMATION_MAX_STEPS = 10;

export const UpdateFieldsActionStepSchema = z.object({
  kind: z.literal("update_fields"),
  values: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
});
export type UpdateFieldsActionStep = z.infer<typeof UpdateFieldsActionStepSchema>;

export const SendEmailTemplateActionStepSchema = z.object({
  kind: z.literal("send_email_template"),
  templateName: ApiNameSchema,
  toOverride: z.string().trim().min(1).max(320).optional(),
  attachPdf: z.boolean().optional(),
});
export type SendEmailTemplateActionStep = z.infer<typeof SendEmailTemplateActionStepSchema>;

export const CreateActivityActionStepSchema = z.object({
  kind: z.literal("create_activity"),
  activityTypeName: ApiNameSchema.optional(),
  summary: z.string().trim().min(1).max(200),
  dueDaysOffset: z.number().int().min(0).max(365).default(1),
  note: z.string().max(2000).optional(),
});
export type CreateActivityActionStep = z.infer<typeof CreateActivityActionStepSchema>;

export const PostChatterNoteActionStepSchema = z.object({
  kind: z.literal("post_chatter_note"),
  body: z.string().trim().min(1).max(4000),
});
export type PostChatterNoteActionStep = z.infer<typeof PostChatterNoteActionStepSchema>;

export const RunDocConversionActionStepSchema = z.object({
  kind: z.literal("run_doc_conversion"),
  ruleName: ApiNameSchema,
});
export type RunDocConversionActionStep = z.infer<typeof RunDocConversionActionStepSchema>;

export const AutomationActionStepSchema = z.discriminatedUnion("kind", [
  UpdateFieldsActionStepSchema,
  SendEmailTemplateActionStepSchema,
  CreateActivityActionStepSchema,
  PostChatterNoteActionStepSchema,
  RunDocConversionActionStepSchema,
]);
export type AutomationActionStep = z.infer<typeof AutomationActionStepSchema>;

export const AutomationDtoSchema = z.object({
  id: z.string(),
  appId: z.string(),
  appApiName: z.string(),
  modelId: z.string(),
  modelApiName: z.string(),
  name: z.string(),
  label: z.string(),
  trigger: AutomationTriggerSchema,
  watchFields: z.array(z.string()),
  targetState: z.string().nullable(),
  conditionFilter: FilterNodeSchema.nullable(),
  actions: z.array(AutomationActionStepSchema),
  packageManaged: z.boolean(),
  enabled: z.boolean(),
  revision: z.number().int(),
  createdBy: z.string().nullable(),
  updatedBy: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type AutomationDto = z.infer<typeof AutomationDtoSchema>;

export const CreateAutomationInputSchema = z.object({
  modelId: z.string().trim().min(1),
  name: ApiNameSchema,
  label: z.string().trim().min(1).max(120),
  trigger: AutomationTriggerSchema,
  watchFields: z.array(ApiNameSchema).max(50).default([]),
  targetState: z.string().trim().min(1).max(120).nullable().optional(),
  conditionFilter: FilterNodeSchema.nullable().optional(),
  actions: z.array(AutomationActionStepSchema).min(1).max(AUTOMATION_MAX_STEPS),
  enabled: z.boolean().default(true),
});
export type CreateAutomationInput = z.infer<typeof CreateAutomationInputSchema>;

export const UpdateAutomationInputSchema = z.object({
  expectedRevision: z.number().int().min(1).optional(),
  label: z.string().trim().min(1).max(120).optional(),
  trigger: AutomationTriggerSchema.optional(),
  watchFields: z.array(ApiNameSchema).max(50).optional(),
  targetState: z.string().trim().min(1).max(120).nullable().optional(),
  conditionFilter: FilterNodeSchema.nullable().optional(),
  actions: z.array(AutomationActionStepSchema).min(1).max(AUTOMATION_MAX_STEPS).optional(),
  enabled: z.boolean().optional(),
});
export type UpdateAutomationInput = z.infer<typeof UpdateAutomationInputSchema>;

export const AutomationRunDtoSchema = z.object({
  id: z.string(),
  automationId: z.string(),
  companyId: z.string().nullable(),
  recordId: z.string(),
  trigger: AutomationTriggerSchema,
  status: AutomationRunStatusSchema,
  stepsExecuted: z.number().int().min(0),
  durationMs: z.number().int().min(0),
  error: z.string().nullable(),
  actorId: z.string().nullable(),
  createdAt: z.string(),
});
export type AutomationRunDto = z.infer<typeof AutomationRunDtoSchema>;

export const DryRunAutomationInputSchema = z.object({
  recordId: z.string().uuid(),
});
export type DryRunAutomationInput = z.infer<typeof DryRunAutomationInputSchema>;

export const DryRunPreviewStepSchema = z.object({
  index: z.number().int().min(0),
  kind: AutomationActionKindSchema,
  summary: z.string(),
});
export type DryRunPreviewStep = z.infer<typeof DryRunPreviewStepSchema>;

export const DryRunAutomationResponseSchema = z.object({
  matched: z.boolean(),
  reason: z.string().nullable(),
  previewSteps: z.array(DryRunPreviewStepSchema),
});
export type DryRunAutomationResponse = z.infer<typeof DryRunAutomationResponseSchema>;

export const SmappAutomationSchema = z.object({
  modelApiName: ApiNameSchema,
  name: ApiNameSchema,
  label: z.string().trim().min(1).max(120),
  trigger: AutomationTriggerSchema,
  watchFields: z.array(ApiNameSchema).max(50).default([]),
  targetState: z.string().trim().min(1).max(120).nullable().optional(),
  conditionFilter: FilterNodeSchema.nullable().optional(),
  actions: z.array(AutomationActionStepSchema).min(1).max(AUTOMATION_MAX_STEPS),
  enabled: z.boolean().default(true),
});
export type SmappAutomation = z.infer<typeof SmappAutomationSchema>;
