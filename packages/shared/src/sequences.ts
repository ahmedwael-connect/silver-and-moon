import { z } from "zod";
import { ApiNameSchema } from "./metadata.js";

export const SEQUENCE_RESET_PERIODS = ["none", "yearly", "monthly"] as const;
export type SequenceResetPeriod = (typeof SEQUENCE_RESET_PERIODS)[number];

export const SequenceResetPeriodSchema = z.enum(SEQUENCE_RESET_PERIODS);

export const SequenceDtoSchema = z.object({
  id: z.string().min(1),
  appId: z.string().min(1),
  name: ApiNameSchema,
  label: z.string().min(1),
  prefix: z.string(),
  suffix: z.string(),
  padding: z.number().int().min(1).max(12),
  step: z.number().int().min(1).max(1000),
  startValue: z.number().int().min(0),
  resetPeriod: SequenceResetPeriodSchema,
  packageManaged: z.boolean().optional(),
  enabled: z.boolean(),
  revision: z.number().int().min(1),
  createdBy: z.string().nullable(),
  updatedBy: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type SequenceDto = z.infer<typeof SequenceDtoSchema>;

export const CreateSequenceInputSchema = z.object({
  appId: z.string().min(1),
  name: ApiNameSchema,
  label: z.string().trim().min(1).max(120),
  prefix: z.string().max(40).default(""),
  suffix: z.string().max(40).default(""),
  padding: z.number().int().min(1).max(12).default(4),
  step: z.number().int().min(1).max(1000).default(1),
  startValue: z.number().int().min(0).default(1),
  resetPeriod: SequenceResetPeriodSchema.default("none"),
  enabled: z.boolean().optional(),
});

export type CreateSequenceInput = z.infer<typeof CreateSequenceInputSchema>;

export const UpdateSequenceInputSchema = z.object({
  baseRevision: z.number().int().min(1),
  label: z.string().trim().min(1).max(120).optional(),
  prefix: z.string().max(40).optional(),
  suffix: z.string().max(40).optional(),
  padding: z.number().int().min(1).max(12).optional(),
  step: z.number().int().min(1).max(1000).optional(),
  startValue: z.number().int().min(0).optional(),
  resetPeriod: SequenceResetPeriodSchema.optional(),
  enabled: z.boolean().optional(),
});

export type UpdateSequenceInput = z.infer<typeof UpdateSequenceInputSchema>;

export const SequenceListResponseSchema = z.object({
  data: z.array(SequenceDtoSchema),
  page: z.object({
    limit: z.number().int(),
    offset: z.number().int(),
    hasMore: z.boolean(),
    total: z.number().int().optional(),
  }),
});

export type SequenceListResponse = z.infer<typeof SequenceListResponseSchema>;

function replaceDateTokens(template: string, dateUtc: Date): string {
  const yyyy = String(dateUtc.getUTCFullYear());
  const yy = yyyy.slice(-2);
  const mm = String(dateUtc.getUTCMonth() + 1).padStart(2, "0");
  return template.replaceAll("{YYYY}", yyyy).replaceAll("{YY}", yy).replaceAll("{MM}", mm);
}

/**
 * Formats a sequence counter value with optional UTC date tokens (`{YYYY}`, `{YY}`, `{MM}`)
 * and zero-padding.
 */
export function formatSequenceValue(
  seq: { prefix: string; suffix: string; padding: number },
  counterValue: number,
  dateUtc: Date = new Date(),
): string {
  const prefix = replaceDateTokens(seq.prefix, dateUtc);
  const suffix = replaceDateTokens(seq.suffix, dateUtc);
  const padded = String(counterValue).padStart(seq.padding, "0");
  return `${prefix}${padded}${suffix}`;
}

/**
 * Computes the counter period key for a sequence reset period in UTC.
 */
export function computeSequencePeriodKey(
  resetPeriod: SequenceResetPeriod,
  dateUtc: Date = new Date(),
): string {
  if (resetPeriod === "yearly") {
    return String(dateUtc.getUTCFullYear());
  }
  if (resetPeriod === "monthly") {
    const yyyy = String(dateUtc.getUTCFullYear());
    const mm = String(dateUtc.getUTCMonth() + 1).padStart(2, "0");
    return `${yyyy}-${mm}`;
  }
  return "global";
}
