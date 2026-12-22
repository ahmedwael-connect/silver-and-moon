import { z } from "zod";
import {
  ApiNameSchema,
  type FieldType,
  FieldTypeSchema,
  ModelScopeSchema,
  ModelWithFieldsDtoSchema,
} from "./metadata.js";

export const FIELD_CONVERSIONS: Record<FieldType, readonly FieldType[]> = {
  text: ["number", "decimal", "boolean", "date", "datetime", "select"],
  number: ["text", "decimal"],
  decimal: ["text", "number", "decimal"],
  boolean: ["text"],
  date: ["text", "datetime"],
  datetime: ["date"],
  select: ["text"],
  image: [],
  file: [],
  many_to_one: [],
  one_to_many: [],
  many_to_many: [],
};

export const PLAN_BLOCKED_CODES = [
  "REQUIRED_NEEDS_BACKFILL",
  "NULLS_EXIST",
  "DUPLICATES_EXIST",
  "INVALID_VALUES",
  "OVERFLOW",
  "UNSUPPORTED_CONVERSION",
  "RELATION_HAS_VALUES",
  "MODEL_REFERENCED",
  "SCOPE_IMMUTABLE",
  "SHARED_REFERENCES_COMPANY_MODEL",
  "OTHER",
] as const;

export const PlanBlockedCodeSchema = z.enum(PLAN_BLOCKED_CODES);
export type PlanBlockedCode = z.infer<typeof PlanBlockedCodeSchema>;

export const STEP_CLASSES = [
  "metadata_only",
  "safe",
  "needs_confirmation",
  "destructive",
  "blocked",
] as const;

export const StepClassSchema = z.enum(STEP_CLASSES);
export type StepClass = z.infer<typeof StepClassSchema>;

export const AcknowledgeLevelSchema = z.enum(["needs_confirmation", "destructive"]);
export type AcknowledgeLevel = z.infer<typeof AcknowledgeLevelSchema>;

export const DesiredFieldSpecSchema = z
  .object({
    id: z.string().min(1).optional(),
    clientKey: z.string().min(1).max(80).optional(),
    apiName: ApiNameSchema,
    label: z.string().trim().min(1, "Label is required").max(120),
    type: FieldTypeSchema,
    required: z.boolean().optional().default(false),
    unique: z.boolean().optional().default(false),
    config: z.record(z.string(), z.unknown()).optional().default({}),
    readableRoles: z.array(z.string().trim().min(1)).nullable().optional(),
    writableRoles: z.array(z.string().trim().min(1)).nullable().optional(),
    backfillValue: z.unknown().optional(),
  })
  .refine((f) => Boolean(f.id) !== Boolean(f.clientKey), {
    message: "Each field must specify exactly one of 'id' (existing) or 'clientKey' (new)",
  });

export type DesiredFieldSpec = z.input<typeof DesiredFieldSpecSchema>;
export type ParsedDesiredFieldSpec = z.infer<typeof DesiredFieldSpecSchema>;

export const DesiredModelUpdateSpecSchema = z
  .object({
    archive: z.literal(false).optional(),
    apiName: ApiNameSchema,
    label: z.string().trim().min(1, "Label is required").max(120),
    scope: ModelScopeSchema.optional(),
    fields: z.array(DesiredFieldSpecSchema),
  })
  .strict();

export const DesiredModelArchiveSpecSchema = z
  .object({
    archive: z.literal(true),
  })
  .strict();

export const DesiredModelSpecSchema = z.union([
  DesiredModelArchiveSpecSchema,
  DesiredModelUpdateSpecSchema,
]);

export type DesiredModelSpec = z.input<typeof DesiredModelSpecSchema>;
export type ParsedDesiredModelSpec = z.infer<typeof DesiredModelSpecSchema>;

export interface PreflightResult {
  check: string;
  passed: boolean;
  affectedRows: number;
  sampleRecordIds: string[];
}

export interface PlanStep {
  id: string;
  op: string;
  targetFieldId?: string;
  class: StepClass;
  description: string;
  sql: string[];
  preflight?: PreflightResult;
  blockedReason?: string;
  blockedCode?: PlanBlockedCode;
}

export interface Plan {
  modelId: string;
  baseRevision: number;
  planHash: string;
  highestClass: StepClass;
  steps: PlanStep[];
  warnings: string[];
  isNoop: boolean;
}

export const ApplyModelChangeInputSchema = z.object({
  desiredSpec: DesiredModelSpecSchema,
  planHash: z.string().min(1, "planHash is required"),
  acknowledge: AcknowledgeLevelSchema.optional(),
});
export type ApplyModelChangeInput = z.input<typeof ApplyModelChangeInputSchema>;

export const RenameAppInputSchema = z.object({
  apiName: ApiNameSchema.optional(),
  label: z.string().trim().min(1, "Label is required").max(120).optional(),
});
export type RenameAppInput = z.infer<typeof RenameAppInputSchema>;

export interface ChangeLogEntryDto {
  id: string;
  appId: string | null;
  modelId: string | null;
  revisionFrom: number;
  revisionTo: number;
  planHash: string;
  highestClass: StepClass;
  steps: PlanStep[];
  summary: string;
  appliedBy: string | null;
  appliedByName?: string | null;
  appliedAt: string;
}

export const PreflightResultSchema = z.object({
  check: z.string(),
  passed: z.boolean(),
  affectedRows: z.number(),
  sampleRecordIds: z.array(z.string()),
});

export const PlanStepSchema = z.object({
  id: z.string(),
  op: z.string(),
  targetFieldId: z.string().optional(),
  class: StepClassSchema,
  description: z.string(),
  sql: z.array(z.string()),
  preflight: PreflightResultSchema.optional(),
  blockedReason: z.string().optional(),
  blockedCode: PlanBlockedCodeSchema.optional(),
});

export const PlanSchema = z.object({
  modelId: z.string(),
  baseRevision: z.number(),
  planHash: z.string(),
  highestClass: StepClassSchema,
  steps: z.array(PlanStepSchema),
  warnings: z.array(z.string()),
  isNoop: z.boolean(),
});

export const ChangeLogEntryDtoSchema = z.object({
  id: z.string(),
  appId: z.string().nullable(),
  modelId: z.string().nullable(),
  revisionFrom: z.number(),
  revisionTo: z.number(),
  planHash: z.string(),
  highestClass: StepClassSchema,
  steps: z.array(PlanStepSchema),
  summary: z.string(),
  appliedBy: z.string().nullable(),
  appliedByName: z.string().nullable().optional(),
  appliedAt: z.string(),
});

export const ApplyModelChangeResultSchema = z.object({
  model: ModelWithFieldsDtoSchema,
  plan: PlanSchema,
  changeLog: ChangeLogEntryDtoSchema.nullable(),
});
