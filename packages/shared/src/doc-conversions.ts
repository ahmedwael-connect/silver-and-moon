import { z } from "zod";
import { Decimal } from "./decimal.js";
import { ApiNameSchema } from "./metadata.js";

/**
 * M61: Document-to-Document Flow & Traceability shared schemas and exact-Decimal helpers.
 */

export const DocFieldMappingSchema = z
  .object({
    targetField: ApiNameSchema,
    sourceField: ApiNameSchema.nullable().optional(),
    staticValue: z.unknown().optional(),
  })
  .superRefine((val, ctx) => {
    const hasSource = typeof val.sourceField === "string" && val.sourceField.length > 0;
    const hasStatic = val.staticValue !== undefined;
    if (!hasSource && !hasStatic) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Field mapping must specify at least one of sourceField or staticValue",
        path: ["sourceField"],
      });
    }
  });
export type DocFieldMapping = z.infer<typeof DocFieldMappingSchema>;

export const DocLineMappingSchema = z.object({
  sourceO2mField: ApiNameSchema,
  targetO2mField: ApiNameSchema,
  sourceQtyField: ApiNameSchema.nullable().optional(),
  targetQtyField: ApiNameSchema.nullable().optional(),
  fieldMappings: z.array(DocFieldMappingSchema).default([]),
});
export type DocLineMapping = z.infer<typeof DocLineMappingSchema>;

export const DocConversionDtoSchema = z.object({
  id: z.string(),
  appId: z.string(),
  appApiName: z.string(),
  sourceModelId: z.string(),
  sourceModelApiName: z.string(),
  targetModelId: z.string(),
  targetModelApiName: z.string(),
  name: z.string(),
  label: z.string(),
  stateField: z.string().nullable(),
  allowedStates: z.array(z.string()),
  headerMappings: z.array(DocFieldMappingSchema),
  lineMapping: DocLineMappingSchema.nullable(),
  allowPartial: z.boolean(),
  allowMultiple: z.boolean(),
  packageManaged: z.boolean(),
  enabled: z.boolean(),
  revision: z.number().int(),
  createdBy: z.string().nullable(),
  updatedBy: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type DocConversionDto = z.infer<typeof DocConversionDtoSchema>;

export const CreateDocConversionInputSchema = z.object({
  sourceModelId: z.string().trim().min(1),
  targetModelId: z.string().trim().min(1),
  name: ApiNameSchema,
  label: z.string().trim().min(1).max(120),
  stateField: ApiNameSchema.nullable().optional(),
  allowedStates: z.array(z.string().trim().min(1).max(120)).max(50).default([]),
  headerMappings: z.array(DocFieldMappingSchema).max(100).default([]),
  lineMapping: DocLineMappingSchema.nullable().optional(),
  allowPartial: z.boolean().default(true),
  allowMultiple: z.boolean().default(true),
  enabled: z.boolean().default(true),
});
export type CreateDocConversionInput = z.infer<typeof CreateDocConversionInputSchema>;

export const UpdateDocConversionInputSchema = z.object({
  expectedRevision: z.number().int().min(1).optional(),
  targetModelId: z.string().trim().min(1).optional(),
  label: z.string().trim().min(1).max(120).optional(),
  stateField: ApiNameSchema.nullable().optional(),
  allowedStates: z.array(z.string().trim().min(1).max(120)).max(50).optional(),
  headerMappings: z.array(DocFieldMappingSchema).max(100).optional(),
  lineMapping: DocLineMappingSchema.nullable().optional(),
  allowPartial: z.boolean().optional(),
  allowMultiple: z.boolean().optional(),
  enabled: z.boolean().optional(),
});
export type UpdateDocConversionInput = z.infer<typeof UpdateDocConversionInputSchema>;

export const DocConversionPreviewLineSchema = z.object({
  sourceLineId: z.string(),
  originalQty: z.string(),
  alreadyConvertedQty: z.string(),
  remainingQty: z.string(),
  isFullyConverted: z.boolean(),
  data: z.record(z.string(), z.unknown()),
});
export type DocConversionPreviewLine = z.infer<typeof DocConversionPreviewLineSchema>;

export const DocConversionPreviewResponseSchema = z.object({
  rule: z.object({
    id: z.string(),
    name: z.string(),
    label: z.string(),
    sourceModelApiName: z.string(),
    targetModelApiName: z.string(),
    allowPartial: z.boolean(),
    allowMultiple: z.boolean(),
  }),
  sourceRecordId: z.string(),
  headerValues: z.record(z.string(), z.unknown()),
  lines: z.array(DocConversionPreviewLineSchema),
  existingLinkCount: z.number().int().min(0),
});
export type DocConversionPreviewResponse = z.infer<typeof DocConversionPreviewResponseSchema>;

const PositiveDecimalStringSchema = z
  .union([z.string(), z.number()])
  .transform((val) => String(val).trim())
  .refine(
    (str) => {
      try {
        return new Decimal(str).gt(0);
      } catch {
        return false;
      }
    },
    { message: "qty must be a positive decimal number" },
  );

export const ExecuteDocConversionLineInputSchema = z.object({
  sourceLineId: z.string().trim().min(1),
  qty: PositiveDecimalStringSchema,
  overrides: z.record(z.string(), z.unknown()).optional(),
});
export type ExecuteDocConversionLineInput = z.infer<typeof ExecuteDocConversionLineInputSchema>;

export const ExecuteDocConversionInputSchema = z.object({
  lines: z.array(ExecuteDocConversionLineInputSchema).optional(),
  overrides: z.record(z.string(), z.unknown()).optional(),
});
export type ExecuteDocConversionInput = z.infer<typeof ExecuteDocConversionInputSchema>;

export const ExecuteDocConversionResponseSchema = z.object({
  docLinkId: z.string(),
  conversionId: z.string(),
  conversionName: z.string(),
  conversionLabel: z.string(),
  sourceAppApiName: z.string(),
  sourceModelApiName: z.string(),
  sourceRecordId: z.string(),
  targetAppApiName: z.string(),
  targetModelApiName: z.string(),
  targetRecordId: z.string(),
  convertedLineCount: z.number().int().min(0),
  targetRecord: z.record(z.string(), z.unknown()),
});
export type ExecuteDocConversionResponse = z.infer<typeof ExecuteDocConversionResponseSchema>;

export const DocLinkSummarySchema = z.object({
  id: z.string(),
  conversionId: z.string().nullable(),
  conversionName: z.string(),
  conversionLabel: z.string(),
  appApiName: z.string(),
  modelApiName: z.string(),
  modelLabel: z.string(),
  recordId: z.string(),
  createdBy: z.string().nullable(),
  createdAt: z.string(),
});
export type DocLinkSummary = z.infer<typeof DocLinkSummarySchema>;

export const RecordDocLinksResponseSchema = z.object({
  outgoing: z.array(DocLinkSummarySchema),
  incoming: z.array(DocLinkSummarySchema),
});
export type RecordDocLinksResponse = z.infer<typeof RecordDocLinksResponseSchema>;

export const SmappDocConversionSchema = z.object({
  sourceModelApiName: ApiNameSchema,
  targetModelApiName: ApiNameSchema,
  name: ApiNameSchema,
  label: z.string().trim().min(1).max(120),
  stateField: ApiNameSchema.nullable().optional(),
  allowedStates: z.array(z.string().trim().min(1).max(120)).default([]),
  headerMappings: z.array(DocFieldMappingSchema).default([]),
  lineMapping: DocLineMappingSchema.nullable().optional(),
  allowPartial: z.boolean().default(true),
  allowMultiple: z.boolean().default(true),
  enabled: z.boolean().default(true),
});
export type SmappDocConversion = z.infer<typeof SmappDocConversionSchema>;

/**
 * Pure exact-Decimal helper for remaining line quantity.
 * Clamps negative results to "0" and never uses IEEE-754 floating-point math.
 */
export function computeLineRemainingQty(
  originalQty: string | number | Decimal,
  alreadyConvertedQty: string | number | Decimal,
): { remainingQty: string; isFullyConverted: boolean } {
  const original = originalQty instanceof Decimal ? originalQty : new Decimal(originalQty);
  const converted =
    alreadyConvertedQty instanceof Decimal ? alreadyConvertedQty : new Decimal(alreadyConvertedQty);
  const diff = original.sub(converted);
  if (diff.lte(0)) {
    return { remainingQty: "0", isFullyConverted: true };
  }
  return { remainingQty: diff.toString(), isFullyConverted: false };
}
