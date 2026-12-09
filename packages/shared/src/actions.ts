import { z } from "zod";
import { DataRecordSchema } from "./data.js";
import { ApiNameSchema } from "./metadata.js";

export const UI_EFFECT_TYPES = [
  "toast",
  "navigate",
  "refresh",
  "highlightField",
  "confirm",
  "openWizard",
] as const;

export type UiEffectType = (typeof UI_EFFECT_TYPES)[number];

export const ACTION_PLACEMENTS = ["form", "list", "both"] as const;
export type ActionPlacement = (typeof ACTION_PLACEMENTS)[number];
export const ActionPlacementSchema = z.enum(ACTION_PLACEMENTS);

export const ACTION_FORM_LOCATIONS = ["bar", "menu", "both"] as const;
export type ActionFormLocation = (typeof ACTION_FORM_LOCATIONS)[number];
export const ActionFormLocationSchema = z.enum(ACTION_FORM_LOCATIONS);

export const ACTION_VARIANTS = ["default", "secondary", "destructive"] as const;
export type ActionVariant = (typeof ACTION_VARIANTS)[number];
export const ActionVariantSchema = z.enum(ACTION_VARIANTS);

export const ACTION_PERMISSIONS = ["read", "create", "update", "delete"] as const;
export type ActionPermission = (typeof ACTION_PERMISSIONS)[number];
export const ActionPermissionSchema = z.enum(ACTION_PERMISSIONS);

export function isSafeRelativeAppPath(path: string): boolean {
  if (!path.startsWith("/") || path.startsWith("//")) {
    return false;
  }
  if (path.includes("\\")) {
    return false;
  }
  for (let i = 0; i < path.length; i += 1) {
    const code = path.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return false;
    }
  }
  const firstSlash = path.indexOf("/");
  if (firstSlash > 0 && path.slice(0, firstSlash).includes(":")) {
    return false;
  }
  return true;
}

export const UiEffectSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("toast"),
    message: z.string().min(1),
    variant: z.enum(["info", "success", "warning", "error"]).optional(),
  }),
  z.object({
    type: z.literal("navigate"),
    path: z.string().min(1).refine(isSafeRelativeAppPath, {
      message: "Navigate path must be a safe relative application path",
    }),
  }),
  z.object({
    type: z.literal("refresh"),
  }),
  z.object({
    type: z.literal("highlightField"),
    field: z.string().min(1),
    message: z.string().optional(),
  }),
  z.object({
    type: z.literal("confirm"),
    title: z.string().min(1),
    message: z.string().min(1),
  }),
  z.object({
    type: z.literal("openWizard"),
    wizard: ApiNameSchema,
    initialValues: z.record(z.string(), z.unknown()).optional(),
  }),
]);

export type UiEffect = z.infer<typeof UiEffectSchema>;

export const ActionDtoSchema = z.object({
  id: z.string().min(1),
  appId: z.string().min(1),
  modelId: z.string().min(1),
  scriptId: z.string().min(1),
  name: ApiNameSchema,
  label: z.string().min(1),
  placement: ActionPlacementSchema,
  formLocation: ActionFormLocationSchema.optional(),
  variant: ActionVariantSchema,
  requiredPermission: ActionPermissionSchema,
  allowedRoles: z.array(z.string()),
  visibilityExpr: z.string().nullable(),
  confirmTitle: z.string().nullable(),
  confirmMessage: z.string().nullable(),
  position: z.number().int(),
  packageManaged: z.boolean().optional(),
  enabled: z.boolean(),
  revision: z.number().int().min(1),
  createdBy: z.string().nullable(),
  updatedBy: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type ActionDto = z.infer<typeof ActionDtoSchema>;

export const CatalogActionSchema = z.object({
  name: ApiNameSchema,
  label: z.string().min(1),
  placement: ActionPlacementSchema,
  formLocation: ActionFormLocationSchema.optional(),
  variant: ActionVariantSchema,
  visibilityExpr: z.string().nullable(),
  confirmTitle: z.string().nullable(),
  confirmMessage: z.string().nullable(),
  position: z.number().int(),
});

export type CatalogAction = z.infer<typeof CatalogActionSchema>;

export const CreateActionInputSchema = z.object({
  appId: z.string().min(1),
  modelId: z.string().min(1),
  scriptId: z.string().min(1),
  name: ApiNameSchema,
  label: z.string().trim().min(1).max(120),
  placement: ActionPlacementSchema.default("form"),
  formLocation: ActionFormLocationSchema.default("bar"),
  variant: ActionVariantSchema.default("default"),
  requiredPermission: ActionPermissionSchema.default("update"),
  allowedRoles: z.array(z.string().trim().min(1)).default([]),
  visibilityExpr: z.string().trim().min(1).nullable().optional(),
  confirmTitle: z.string().trim().min(1).max(120).nullable().optional(),
  confirmMessage: z.string().trim().min(1).max(500).nullable().optional(),
  position: z.number().int().min(0).default(0),
  enabled: z.boolean().optional(),
});

export type CreateActionInput = z.infer<typeof CreateActionInputSchema>;

export const UpdateActionInputSchema = z.object({
  baseRevision: z.number().int().min(1),
  scriptId: z.string().min(1).optional(),
  label: z.string().trim().min(1).max(120).optional(),
  placement: ActionPlacementSchema.optional(),
  formLocation: ActionFormLocationSchema.optional(),
  variant: ActionVariantSchema.optional(),
  requiredPermission: ActionPermissionSchema.optional(),
  allowedRoles: z.array(z.string().trim().min(1)).optional(),
  visibilityExpr: z.string().trim().min(1).nullable().optional(),
  confirmTitle: z.string().trim().min(1).max(120).nullable().optional(),
  confirmMessage: z.string().trim().min(1).max(500).nullable().optional(),
  position: z.number().int().min(0).optional(),
  enabled: z.boolean().optional(),
});

export type UpdateActionInput = z.infer<typeof UpdateActionInputSchema>;

export const ActionExecuteInputSchema = z.object({
  confirmed: z.boolean().optional(),
  payload: z.record(z.string(), z.unknown()).optional(),
});

export type ActionExecuteInput = z.infer<typeof ActionExecuteInputSchema>;

export const ActionExecuteResponseSchema = z.object({
  data: DataRecordSchema.nullable(),
  result: z.unknown().nullable(),
  uiEffects: z.array(UiEffectSchema),
});

export type ActionExecuteResponse = z.infer<typeof ActionExecuteResponseSchema>;

export const ActionListResponseSchema = z.object({
  data: z.array(ActionDtoSchema),
  total: z.number().int().min(0).optional(),
});

export type ActionListResponse = z.infer<typeof ActionListResponseSchema>;
