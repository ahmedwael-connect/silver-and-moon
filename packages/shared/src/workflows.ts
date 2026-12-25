import { z } from "zod";
import { ActionVariantSchema, UiEffectSchema } from "./actions.js";
import { DataRecordSchema } from "./data.js";
import { ApiNameSchema } from "./metadata.js";

export const WorkflowTransitionSchema = z.object({
  name: ApiNameSchema,
  label: z.string().trim().min(1).max(120),
  fromStates: z.array(z.string().min(1)).min(1),
  toState: z.string().min(1),
  variant: ActionVariantSchema.default("default"),
  allowedRoles: z.array(z.string().trim().min(1)).default([]),
  guardExpr: z.string().trim().min(1).max(2000).nullable().optional(),
  confirmTitle: z.string().trim().min(1).max(120).nullable().optional(),
  confirmMessage: z.string().trim().min(1).max(500).nullable().optional(),
  scriptId: z.string().min(1).nullable().optional(),
});
export type WorkflowTransition = z.infer<typeof WorkflowTransitionSchema>;

export const WorkflowDtoSchema = z.object({
  id: z.string().min(1),
  appId: z.string().min(1),
  modelId: z.string().min(1),
  fieldId: z.string().min(1),
  fieldApiName: ApiNameSchema,
  label: z.string().trim().min(1).max(120).nullable().optional(),
  isPrimary: z.boolean().optional(),
  showInForm: z.boolean().optional(),
  position: z.number().int().min(0).optional(),
  initialState: z.string().min(1),
  lockedStates: z.array(z.string().min(1)),
  transitions: z.array(WorkflowTransitionSchema),
  packageManaged: z.boolean().optional(),
  enabled: z.boolean(),
  revision: z.number().int().min(1),
  createdBy: z.string().nullable(),
  updatedBy: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type WorkflowDto = z.infer<typeof WorkflowDtoSchema>;

export const UpsertWorkflowInputSchema = z
  .object({
    baseRevision: z.number().int().min(1).optional(),
    fieldId: z.string().min(1),
    label: z.string().trim().min(1).max(120).nullable().optional(),
    isPrimary: z.boolean().optional(),
    showInForm: z.boolean().default(false),
    position: z.number().int().min(0).default(0),
    initialState: z.string().min(1),
    lockedStates: z.array(z.string().min(1)).default([]),
    transitions: z.array(WorkflowTransitionSchema).default([]),
    enabled: z.boolean().default(true),
  })
  .superRefine((val, ctx) => {
    const seen = new Set<string>();
    for (let i = 0; i < val.transitions.length; i += 1) {
      const tr = val.transitions[i];
      if (!tr) continue;
      if (seen.has(tr.name)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate transition name: "${tr.name}"`,
          path: ["transitions", i, "name"],
        });
      }
      seen.add(tr.name);
    }
  });
export type UpsertWorkflowInput = z.infer<typeof UpsertWorkflowInputSchema>;

export const CatalogWorkflowTransitionSchema = WorkflowTransitionSchema.omit({
  scriptId: true,
  allowedRoles: true,
});
export type CatalogWorkflowTransition = z.infer<typeof CatalogWorkflowTransitionSchema>;

export const CatalogWorkflowSchema = z.object({
  id: z.string().min(1).optional(),
  fieldApiName: ApiNameSchema,
  label: z.string().trim().min(1).max(120).nullable().optional(),
  isPrimary: z.boolean().optional(),
  showInForm: z.boolean().optional(),
  position: z.number().int().min(0).optional(),
  initialState: z.string().min(1),
  lockedStates: z.array(z.string().min(1)),
  transitions: z.array(CatalogWorkflowTransitionSchema),
});
export type CatalogWorkflow = z.infer<typeof CatalogWorkflowSchema>;

export const WorkflowTransitionExecuteInputSchema = z.object({
  confirmed: z.boolean().optional(),
  workflowId: z.string().min(1).optional(),
  fieldApiName: ApiNameSchema.optional(),
});
export type WorkflowTransitionExecuteInput = z.infer<typeof WorkflowTransitionExecuteInputSchema>;

export const WorkflowTransitionExecuteResponseSchema = z.object({
  record: DataRecordSchema,
  uiEffects: z.array(UiEffectSchema),
});
export type WorkflowTransitionExecuteResponse = z.infer<
  typeof WorkflowTransitionExecuteResponseSchema
>;
