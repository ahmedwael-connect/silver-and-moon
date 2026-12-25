import { z } from "zod";

const RELATED_API_NAME_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;

const RelatedApiNameSchema = z
  .string()
  .regex(
    RELATED_API_NAME_PATTERN,
    "Must start with a lowercase letter, contain only [a-z0-9_], and be 1-40 characters",
  );

export const AUTO_FILL_OVERWRITE_MODES = ["if_empty", "always"] as const;
export type AutoFillOverwriteMode = (typeof AUTO_FILL_OVERWRITE_MODES)[number];

export const RelatedFieldConfigSchema = z
  .object({
    viaField: RelatedApiNameSchema,
    targetField: RelatedApiNameSchema,
  })
  .strict();
export type RelatedFieldConfig = z.infer<typeof RelatedFieldConfigSchema>;

export const AutoFillFieldConfigSchema = z
  .object({
    viaField: RelatedApiNameSchema,
    targetField: RelatedApiNameSchema,
    overwrite: z.enum(AUTO_FILL_OVERWRITE_MODES).default("if_empty"),
  })
  .strict();
export type AutoFillFieldConfig = z.infer<typeof AutoFillFieldConfigSchema>;

export const ResolveRelatedRequestSchema = z
  .object({
    changedField: RelatedApiNameSchema,
    values: z.record(z.string(), z.unknown()),
  })
  .strict();
export type ResolveRelatedRequest = z.infer<typeof ResolveRelatedRequestSchema>;

export const ResolveRelatedResponseSchema = z.object({
  patch: z.record(z.string(), z.unknown()),
});
export type ResolveRelatedResponse = z.infer<typeof ResolveRelatedResponseSchema>;

export function parseFieldRelatedConfig(
  config: Record<string, unknown> | undefined | null,
): RelatedFieldConfig | null {
  if (!config || config.related === undefined || config.related === null) {
    return null;
  }
  const parsed = RelatedFieldConfigSchema.safeParse(config.related);
  return parsed.success ? parsed.data : null;
}

export function parseFieldAutoFillConfig(
  config: Record<string, unknown> | undefined | null,
): AutoFillFieldConfig | null {
  if (!config || config.autoFill === undefined || config.autoFill === null) {
    return null;
  }
  const parsed = AutoFillFieldConfigSchema.safeParse(config.autoFill);
  return parsed.success ? parsed.data : null;
}

export function isEmptyFieldValue(val: unknown): boolean {
  return val === null || val === undefined || val === "";
}
