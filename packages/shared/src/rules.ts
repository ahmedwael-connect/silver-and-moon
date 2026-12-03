import { z } from "zod";
import { ApiNameSchema } from "./metadata.js";

export const RULE_KINDS = [
  "default",
  "computed",
  "on_change",
  "validation",
  "ui_condition",
] as const;

export type RuleKind = (typeof RULE_KINDS)[number];

export const RuleKindSchema = z.enum(RULE_KINDS);

export const UI_RULE_EFFECTS = ["hidden", "readonly"] as const;

export type UiRuleEffect = (typeof UI_RULE_EFFECTS)[number];

export const UiRuleEffectSchema = z.enum(UI_RULE_EFFECTS);

export const CatalogUiRuleSchema = z.object({
  name: ApiNameSchema,
  targetField: ApiNameSchema,
  effect: UiRuleEffectSchema,
  expression: z.string().min(1),
});

export type CatalogUiRule = z.infer<typeof CatalogUiRuleSchema>;

export const RuleDtoSchema = z.object({
  id: z.string().min(1),
  appId: z.string().min(1),
  modelId: z.string().min(1),
  name: ApiNameSchema,
  label: z.string().min(1),
  kind: RuleKindSchema,
  targetField: ApiNameSchema.nullable(),
  watchField: ApiNameSchema.nullable(),
  expression: z.string().min(1),
  conditionExpr: z.string().nullable(),
  message: z.string().nullable(),
  uiEffect: UiRuleEffectSchema.nullable(),
  packageManaged: z.boolean().optional(),
  enabled: z.boolean(),
  revision: z.number().int().min(1),
  createdBy: z.string().nullable(),
  updatedBy: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type RuleDto = z.infer<typeof RuleDtoSchema>;

export function validateRuleKindFields(
  data: {
    kind: RuleKind;
    targetField?: string | null | undefined;
    watchField?: string | null | undefined;
    message?: string | null | undefined;
    uiEffect?: UiRuleEffect | null | undefined;
  },
  ctx: z.RefinementCtx,
): void {
  if (
    (data.kind === "default" ||
      data.kind === "computed" ||
      data.kind === "on_change" ||
      data.kind === "ui_condition") &&
    !data.targetField
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["targetField"],
      message: `targetField is required for ${data.kind} rules`,
    });
  }
  if (data.kind === "on_change" && !data.watchField) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["watchField"],
      message: "watchField is required for on_change rules",
    });
  }
  if (data.kind === "validation" && !data.message) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["message"],
      message: "message is required for validation rules",
    });
  }
  if (data.kind === "ui_condition" && !data.uiEffect) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["uiEffect"],
      message: "uiEffect is required for ui_condition rules",
    });
  }
}

export const CreateRuleInputSchema = z
  .object({
    modelId: z.string().min(1),
    name: ApiNameSchema,
    label: z.string().trim().min(1).max(120),
    kind: RuleKindSchema,
    targetField: ApiNameSchema.nullable().optional(),
    watchField: ApiNameSchema.nullable().optional(),
    expression: z.string().min(1).max(2000),
    conditionExpr: z.string().min(1).max(2000).nullable().optional(),
    message: z.string().trim().min(1).max(500).nullable().optional(),
    uiEffect: UiRuleEffectSchema.nullable().optional(),
    enabled: z.boolean().optional(),
  })
  .superRefine((data, ctx) => {
    validateRuleKindFields(data, ctx);
  });

export type CreateRuleInput = z.infer<typeof CreateRuleInputSchema>;

export const UpdateRuleInputSchema = z.object({
  baseRevision: z.number().int().min(1),
  label: z.string().trim().min(1).max(120).optional(),
  targetField: ApiNameSchema.nullable().optional(),
  watchField: ApiNameSchema.nullable().optional(),
  expression: z.string().min(1).max(2000).optional(),
  conditionExpr: z.string().min(1).max(2000).nullable().optional(),
  message: z.string().trim().min(1).max(500).nullable().optional(),
  uiEffect: UiRuleEffectSchema.nullable().optional(),
  enabled: z.boolean().optional(),
});

export type UpdateRuleInput = z.infer<typeof UpdateRuleInputSchema>;

export const RulePagingSchema = z.object({
  limit: z.number().int().min(1),
  offset: z.number().int().min(0),
  total: z.number().int().min(0).optional(),
});

export const RuleListResponseSchema = z.object({
  data: z.array(RuleDtoSchema),
  paging: RulePagingSchema,
});

export type RuleListResponse = z.infer<typeof RuleListResponseSchema>;
