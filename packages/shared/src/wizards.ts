import { z } from "zod";
import { UiEffectSchema } from "./actions.js";
import { ApiNameSchema, FieldTypeSchema, RESERVED_FIELD_NAMES } from "./metadata.js";
import { DynamicFieldOverrideSchema } from "./scripting.js";

const SYSTEM_WIZARD_FIELD_NAMES = new Set<string>([
  ...RESERVED_FIELD_NAMES,
  "company_id",
  "companyId",
  "createdAt",
  "updatedAt",
  "createdBy",
  "updatedBy",
]);

export const WizardFieldSchema = z.object({
  apiName: ApiNameSchema,
  label: z.string().trim().min(1).max(120),
  type: FieldTypeSchema,
  required: z.boolean().default(false),
  config: z.record(z.string(), z.unknown()).default({}),
});

export type WizardField = z.infer<typeof WizardFieldSchema>;

function validateWizardFieldsList(fields: readonly WizardField[], ctx: z.RefinementCtx): void {
  const seen = new Set<string>();
  for (let i = 0; i < fields.length; i += 1) {
    const field = fields[i];
    if (!field) continue;
    if (SYSTEM_WIZARD_FIELD_NAMES.has(field.apiName)) {
      ctx.addIssue({
        code: "custom",
        path: ["fields", i, "apiName"],
        message: `Field name "${field.apiName}" is reserved by the platform`,
      });
    }
    if (seen.has(field.apiName)) {
      ctx.addIssue({
        code: "custom",
        path: ["fields", i, "apiName"],
        message: `Duplicate wizard field "${field.apiName}"`,
      });
    }
    seen.add(field.apiName);
  }
}

export const WizardLaunchButtonInputSchema = z.object({
  modelId: z.string().min(1),
  label: z.string().trim().min(1).max(80),
  placement: z.enum(["form", "list"]).default("form"),
  variant: z.enum(["default", "secondary", "destructive"]).default("default"),
});

export type WizardLaunchButtonInput = z.infer<typeof WizardLaunchButtonInputSchema>;

export const WizardLaunchActionSummarySchema = z.object({
  actionId: z.string().min(1),
  scriptId: z.string().min(1),
  scriptName: z.string().min(1),
  modelId: z.string().min(1),
  label: z.string().min(1),
  placement: z.enum(["form", "list"]),
  variant: z.enum(["default", "secondary", "destructive"]),
});

export type WizardLaunchActionSummary = z.infer<typeof WizardLaunchActionSummarySchema>;

export const WizardDtoSchema = z.object({
  id: z.string().min(1),
  appId: z.string().min(1),
  scriptId: z.string().min(1),
  name: ApiNameSchema,
  title: z.string().min(1),
  description: z.string().nullable(),
  submitLabel: z.string().nullable(),
  fields: z.array(WizardFieldSchema),
  allowedRoles: z.array(z.string()),
  packageManaged: z.boolean().optional(),
  enabled: z.boolean(),
  revision: z.number().int().min(1),
  createdBy: z.string().nullable(),
  updatedBy: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  launchAction: WizardLaunchActionSummarySchema.optional(),
});

export type WizardDto = z.infer<typeof WizardDtoSchema>;

export const CatalogWizardSchema = z.object({
  name: ApiNameSchema,
  title: z.string().min(1),
  description: z.string().nullable(),
  submitLabel: z.string().nullable(),
  fields: z.array(WizardFieldSchema),
});

export type CatalogWizard = z.infer<typeof CatalogWizardSchema>;

export const CreateWizardInputSchema = z
  .object({
    appId: z.string().min(1),
    scriptId: z.string().min(1),
    name: ApiNameSchema,
    title: z.string().trim().min(1).max(120),
    description: z.string().trim().min(1).max(500).nullable().optional(),
    submitLabel: z.string().trim().min(1).max(80).nullable().optional(),
    fields: z.array(WizardFieldSchema).max(50).default([]),
    allowedRoles: z.array(z.string().trim().min(1)).default([]),
    enabled: z.boolean().optional(),
    launchButton: WizardLaunchButtonInputSchema.optional(),
  })
  .superRefine((data, ctx) => {
    validateWizardFieldsList(data.fields, ctx);
  });

export type CreateWizardInput = z.infer<typeof CreateWizardInputSchema>;

export const UpdateWizardInputSchema = z
  .object({
    baseRevision: z.number().int().min(1),
    scriptId: z.string().min(1).optional(),
    title: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().min(1).max(500).nullable().optional(),
    submitLabel: z.string().trim().min(1).max(80).nullable().optional(),
    fields: z.array(WizardFieldSchema).max(50).optional(),
    allowedRoles: z.array(z.string().trim().min(1)).optional(),
    enabled: z.boolean().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.fields !== undefined) {
      validateWizardFieldsList(data.fields, ctx);
    }
  });

export type UpdateWizardInput = z.infer<typeof UpdateWizardInputSchema>;

export const WizardSubmitInputSchema = z.object({
  values: z.record(z.string(), z.unknown()).default({}),
  model: ApiNameSchema.nullable().optional(),
  recordId: z.string().uuid().nullable().optional(),
  confirmed: z.boolean().optional(),
});

export type WizardSubmitInput = z.infer<typeof WizardSubmitInputSchema>;

export const FieldChangeInputSchema = z.object({
  field: ApiNameSchema,
  values: z.record(z.string(), z.unknown()).default({}),
  recordId: z.string().uuid().nullable().optional(),
});

export type FieldChangeInput = z.infer<typeof FieldChangeInputSchema>;

export const FieldChangeResponseSchema = z.object({
  values: z.record(z.string(), z.unknown()),
  uiEffects: z.array(UiEffectSchema),
  fieldOverrides: z.record(z.string(), DynamicFieldOverrideSchema).optional(),
});

export type FieldChangeResponse = z.infer<typeof FieldChangeResponseSchema>;

export const WizardPageSchema = z.object({
  limit: z.number().int().min(1),
  offset: z.number().int().min(0),
  hasMore: z.boolean(),
  total: z.number().int().min(0).optional(),
});

export const WizardListResponseSchema = z.object({
  data: z.array(WizardDtoSchema),
  page: WizardPageSchema,
});

export type WizardListResponse = z.infer<typeof WizardListResponseSchema>;
