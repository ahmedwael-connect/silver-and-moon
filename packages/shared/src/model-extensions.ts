import { z } from "zod";
import { ActionFormLocationSchema, ActionPlacementSchema, ActionVariantSchema } from "./actions.js";
import {
  ApiNameSchema,
  FieldTypeSchema,
  OnDeleteSchema,
  RelationKindSchema,
  StatButtonOverrideSchema,
} from "./metadata.js";
import { SmappFormLayoutPatchSchema } from "./packages.js";
import { ScriptTriggerSchema } from "./scripting.js";

export const ModelExtensionFieldRelationInputSchema = z
  .object({
    targetAppApiName: ApiNameSchema,
    targetModelApiName: ApiNameSchema,
    onDelete: OnDeleteSchema.default("set_null"),
    kind: RelationKindSchema.optional(),
    inverseFieldApiName: ApiNameSchema.optional(),
    columns: z.array(ApiNameSchema).optional(),
    sumColumns: z.array(ApiNameSchema).optional(),
  })
  .strict();
export type ModelExtensionFieldRelationInput = z.infer<
  typeof ModelExtensionFieldRelationInputSchema
>;

export const ModelExtensionFieldInputSchema = z
  .object({
    apiName: ApiNameSchema,
    label: z.string().trim().min(1, "Label is required").max(120),
    type: FieldTypeSchema,
    required: z.boolean().optional().default(false),
    unique: z.boolean().optional().default(false),
    config: z.record(z.string(), z.unknown()).optional().default({}),
    relation: ModelExtensionFieldRelationInputSchema.optional(),
  })
  .strict();
export type ModelExtensionFieldInput = z.input<typeof ModelExtensionFieldInputSchema>;
export type ParsedModelExtensionFieldInput = z.infer<typeof ModelExtensionFieldInputSchema>;

export const ModelExtensionScriptInputSchema = z
  .object({
    name: ApiNameSchema,
    label: z.string().trim().min(1).max(120).optional(),
    trigger: ScriptTriggerSchema,
    source: z.string(),
    enabled: z.boolean().optional().default(true),
  })
  .strict();
export type ModelExtensionScriptInput = z.input<typeof ModelExtensionScriptInputSchema>;
export type ParsedModelExtensionScriptInput = z.infer<typeof ModelExtensionScriptInputSchema>;

export const ModelExtensionActionInputSchema = z
  .object({
    name: ApiNameSchema,
    label: z.string().trim().min(1, "Label is required").max(120),
    scriptName: ApiNameSchema,
    placement: ActionPlacementSchema.optional().default("form"),
    formLocation: ActionFormLocationSchema.optional().default("bar"),
    variant: ActionVariantSchema.optional().default("default"),
    confirmMessage: z.string().trim().max(500).nullable().optional(),
  })
  .strict();
export type ModelExtensionActionInput = z.input<typeof ModelExtensionActionInputSchema>;
export type ParsedModelExtensionActionInput = z.infer<typeof ModelExtensionActionInputSchema>;

export const CreateModelExtensionInputSchema = z
  .object({
    targetModelId: z.string().min(1).optional(),
    targetAppApiName: ApiNameSchema.optional(),
    targetModelApiName: ApiNameSchema.optional(),
    fields: z.array(ModelExtensionFieldInputSchema).max(50).optional().default([]),
    formLayoutPatches: z.array(SmappFormLayoutPatchSchema).max(50).optional().default([]),
    statButtons: z.array(StatButtonOverrideSchema).max(20).optional().default([]),
    scripts: z.array(ModelExtensionScriptInputSchema).max(30).optional().default([]),
    actions: z.array(ModelExtensionActionInputSchema).max(30).optional().default([]),
  })
  .strict()
  .superRefine((val, ctx) => {
    const hasId = Boolean(val.targetModelId);
    const hasNames = Boolean(val.targetAppApiName && val.targetModelApiName);
    if (!hasId && !hasNames) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Provide either targetModelId or both targetAppApiName and targetModelApiName",
        path: ["targetModelId"],
      });
    }
  });
export type CreateModelExtensionInput = z.input<typeof CreateModelExtensionInputSchema>;
export type ParsedCreateModelExtensionInput = z.infer<typeof CreateModelExtensionInputSchema>;

export const UpdateModelExtensionInputSchema = z
  .object({
    fields: z.array(ModelExtensionFieldInputSchema).max(50).optional(),
    formLayoutPatches: z.array(SmappFormLayoutPatchSchema).max(50).optional(),
    statButtons: z.array(StatButtonOverrideSchema).max(20).optional(),
    scripts: z.array(ModelExtensionScriptInputSchema).max(30).optional(),
    actions: z.array(ModelExtensionActionInputSchema).max(30).optional(),
  })
  .strict();
export type UpdateModelExtensionInput = z.input<typeof UpdateModelExtensionInputSchema>;
export type ParsedUpdateModelExtensionInput = z.infer<typeof UpdateModelExtensionInputSchema>;

export const ModelExtensionDtoSchema = z.object({
  id: z.string().min(1),
  extendingAppId: z.string().min(1),
  extendingAppApiName: ApiNameSchema,
  targetModelId: z.string().min(1),
  targetAppApiName: ApiNameSchema,
  targetModelApiName: ApiNameSchema,
  targetModelLabel: z.string(),
  targetAppLocked: z.boolean(),
  ownedFieldIds: z.array(z.string()),
  fields: z.array(ModelExtensionFieldInputSchema),
  formLayoutPatches: z.array(SmappFormLayoutPatchSchema),
  statButtons: z.array(StatButtonOverrideSchema),
  scripts: z.array(ModelExtensionScriptInputSchema),
  actions: z.array(ModelExtensionActionInputSchema),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ModelExtensionDto = z.infer<typeof ModelExtensionDtoSchema>;
