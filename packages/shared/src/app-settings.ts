import { z } from "zod";
import { ApiNameSchema } from "./metadata.js";

export const SETTING_FIELD_TYPES = ["boolean", "number", "text", "select", "json"] as const;
export type SettingFieldType = (typeof SETTING_FIELD_TYPES)[number];
export const SettingFieldTypeSchema = z.enum(SETTING_FIELD_TYPES);

export const SettingOptionSchema = z.object({
  value: z.string().trim().min(1).max(120),
  label: z.string().trim().min(1).max(120),
  labelAr: z.string().trim().max(120).nullable().optional(),
});
export type SettingOption = z.infer<typeof SettingOptionSchema>;

export const SettingDefinitionDtoSchema = z.object({
  id: z.string().min(1),
  appId: z.string().min(1),
  modelId: z.string().nullable(),
  modelApiName: z.string().nullable().optional(),
  modelLabel: z.string().nullable().optional(),
  key: z.string().min(1),
  label: z.string().min(1),
  labelAr: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  fieldType: SettingFieldTypeSchema,
  options: z.array(SettingOptionSchema).default([]),
  defaultValue: z.unknown().nullable().optional(),
  groupName: z.string().nullable().optional(),
  sequence: z.number().int().min(0),
  packageManaged: z.boolean().default(false),
});
export type SettingDefinitionDto = z.infer<typeof SettingDefinitionDtoSchema>;

export const CreateSettingDefinitionInputSchema = z.object({
  modelId: z.string().trim().min(1).nullable().optional(),
  key: ApiNameSchema,
  label: z.string().trim().min(1).max(120),
  labelAr: z.string().trim().max(120).nullable().optional(),
  description: z.string().trim().max(500).nullable().optional(),
  fieldType: SettingFieldTypeSchema,
  options: z.array(SettingOptionSchema).max(100).default([]),
  defaultValue: z.unknown().nullable().optional(),
  groupName: z.string().trim().max(120).nullable().optional(),
  sequence: z.number().int().min(0).default(0),
});
export type CreateSettingDefinitionInput = z.infer<typeof CreateSettingDefinitionInputSchema>;

export const UpdateSettingDefinitionInputSchema = z.object({
  label: z.string().trim().min(1).max(120).optional(),
  labelAr: z.string().trim().max(120).nullable().optional(),
  description: z.string().trim().max(500).nullable().optional(),
  fieldType: SettingFieldTypeSchema.optional(),
  options: z.array(SettingOptionSchema).max(100).optional(),
  defaultValue: z.unknown().nullable().optional(),
  groupName: z.string().trim().max(120).nullable().optional(),
  sequence: z.number().int().min(0).optional(),
});
export type UpdateSettingDefinitionInput = z.infer<typeof UpdateSettingDefinitionInputSchema>;

export const SettingResolutionScopeSchema = z.enum(["company", "global", "default"]);
export type SettingResolutionScope = z.infer<typeof SettingResolutionScopeSchema>;

export const ResolvedSettingDtoSchema = SettingDefinitionDtoSchema.extend({
  value: z.unknown().nullable(),
  isOverridden: z.boolean(),
  resolvedScope: SettingResolutionScopeSchema,
});
export type ResolvedSettingDto = z.infer<typeof ResolvedSettingDtoSchema>;

export const ModelSettingsGroupDtoSchema = z.object({
  modelId: z.string().min(1),
  modelApiName: z.string().min(1),
  modelLabel: z.string().min(1),
  settings: z.array(ResolvedSettingDtoSchema),
});
export type ModelSettingsGroupDto = z.infer<typeof ModelSettingsGroupDtoSchema>;

export const AppSettingsResponseDtoSchema = z.object({
  appId: z.string().min(1),
  appSlug: z.string().min(1),
  appLabel: z.string().min(1),
  canEdit: z.boolean(),
  appSettings: z.array(ResolvedSettingDtoSchema),
  modelSettings: z.array(ModelSettingsGroupDtoSchema),
});
export type AppSettingsResponseDto = z.infer<typeof AppSettingsResponseDtoSchema>;

export const UpdateSettingValueEntrySchema = z.object({
  definitionId: z.string().trim().min(1),
  value: z.unknown().optional(),
  reset: z.boolean().optional(),
});
export type UpdateSettingValueEntry = z.infer<typeof UpdateSettingValueEntrySchema>;

export const UpdateAppSettingsValuesInputSchema = z.object({
  scope: z.enum(["company", "global"]).default("company"),
  values: z.array(UpdateSettingValueEntrySchema).min(1).max(200),
});
export type UpdateAppSettingsValuesInput = z.infer<typeof UpdateAppSettingsValuesInputSchema>;

/**
 * Validates a setting value against its fieldType and select options.
 * Returns null if valid, or an error message string if invalid.
 */
export function validateSettingValue(
  fieldType: SettingFieldType,
  options: readonly SettingOption[],
  value: unknown,
): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  switch (fieldType) {
    case "boolean":
      return typeof value === "boolean" ? null : "Expected a boolean value";
    case "number":
      return typeof value === "number" && Number.isFinite(value)
        ? null
        : "Expected a finite number";
    case "text":
      return typeof value === "string" ? null : "Expected a string value";
    case "select": {
      if (typeof value !== "string") {
        return "Expected a string option value";
      }
      if (options.length > 0 && !options.some((opt) => opt.value === value)) {
        return `Value "${value}" is not one of the allowed options`;
      }
      return null;
    }
    case "json":
      return value !== undefined ? null : "Invalid JSON value";
  }
}
