import { z } from "zod";
import { FilterNodeSchema, RoleNameSchema } from "./data.js";

export const RECORD_RULE_PLACEHOLDERS = ["$user.id", "$user.email", "$company.id"] as const;
export type RecordRulePlaceholder = (typeof RECORD_RULE_PLACEHOLDERS)[number];

export const RecordRuleDtoSchema = z.object({
  id: z.string().min(1),
  appId: z.string().min(1),
  modelId: z.string().min(1),
  name: z.string().min(1).max(120),
  description: z.string().max(500).nullable().optional(),
  role: z.string().nullable(),
  domain: FilterNodeSchema,
  permRead: z.boolean(),
  permUpdate: z.boolean(),
  permDelete: z.boolean(),
  active: z.boolean(),
  packageManaged: z.boolean().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type RecordRuleDto = z.infer<typeof RecordRuleDtoSchema>;

export const CreateRecordRuleInputSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(120),
  description: z.string().trim().max(500).nullable().optional(),
  role: RoleNameSchema.nullable().optional(),
  domain: FilterNodeSchema,
  permRead: z.boolean().optional().default(true),
  permUpdate: z.boolean().optional().default(false),
  permDelete: z.boolean().optional().default(false),
  active: z.boolean().optional().default(true),
});
export type CreateRecordRuleInput = z.input<typeof CreateRecordRuleInputSchema>;
export type ParsedCreateRecordRuleInput = z.infer<typeof CreateRecordRuleInputSchema>;

export const UpdateRecordRuleInputSchema = z
  .object({
    name: z.string().trim().min(1, "Name is required").max(120).optional(),
    description: z.string().trim().max(500).nullable().optional(),
    role: RoleNameSchema.nullable().optional(),
    domain: FilterNodeSchema.optional(),
    permRead: z.boolean().optional(),
    permUpdate: z.boolean().optional(),
    permDelete: z.boolean().optional(),
    active: z.boolean().optional(),
  })
  .refine(
    (v) =>
      v.name !== undefined ||
      v.description !== undefined ||
      v.role !== undefined ||
      v.domain !== undefined ||
      v.permRead !== undefined ||
      v.permUpdate !== undefined ||
      v.permDelete !== undefined ||
      v.active !== undefined,
    { message: "At least one field must be provided" },
  );
export type UpdateRecordRuleInput = z.input<typeof UpdateRecordRuleInputSchema>;
export type ParsedUpdateRecordRuleInput = z.infer<typeof UpdateRecordRuleInputSchema>;

export const RecordRuleListResponseSchema = z.object({
  data: z.array(RecordRuleDtoSchema),
});
export type RecordRuleListResponse = z.infer<typeof RecordRuleListResponseSchema>;
