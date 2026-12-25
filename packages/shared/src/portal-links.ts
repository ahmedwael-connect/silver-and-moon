import { z } from "zod";
import { PrintDirectionSchema } from "./print-templates.js";

export const PORTAL_LINK_DEFAULT_EXPIRY_DAYS = 14;
export const PORTAL_LINK_MAX_EXPIRY_DAYS = 90;
export const PORTAL_DECISIONS = ["approved", "rejected"] as const;

export const PortalDecisionSchema = z.enum(PORTAL_DECISIONS);
export type PortalDecision = z.infer<typeof PortalDecisionSchema>;

export const PortalLangSchema = z.enum(["en", "ar"]);
export type PortalLang = z.infer<typeof PortalLangSchema>;

export const CreatePortalLinkInputSchema = z.object({
  printTemplateName: z.string().trim().min(1).max(120),
  lang: PortalLangSchema.default("en"),
  expiresInDays: z
    .number()
    .int()
    .min(1)
    .max(PORTAL_LINK_MAX_EXPIRY_DAYS)
    .default(PORTAL_LINK_DEFAULT_EXPIRY_DAYS),
  allowAction: z.boolean().default(false),
  approveTransition: z.string().trim().min(1).max(120).nullable().optional(),
  rejectTransition: z.string().trim().min(1).max(120).nullable().optional(),
});
export type CreatePortalLinkInput = z.infer<typeof CreatePortalLinkInputSchema>;

/**
 * Public-safe representation of a portal link for authenticated ERP listings.
 * Never includes `token_hash` or the raw bearer token.
 */
export const PortalLinkDtoSchema = z.object({
  id: z.string().min(1),
  tokenPrefix: z.string().min(1),
  appId: z.string().min(1),
  modelId: z.string().min(1),
  recordId: z.string().uuid(),
  companyId: z.string().uuid().nullable(),
  printTemplateName: z.string().min(1),
  lang: PortalLangSchema,
  expiresAt: z.string().min(1),
  revokedAt: z.string().nullable(),
  allowAction: z.boolean(),
  approveTransition: z.string().nullable(),
  rejectTransition: z.string().nullable(),
  decision: PortalDecisionSchema.nullable(),
  signerName: z.string().nullable(),
  decisionComment: z.string().nullable(),
  decidedAt: z.string().nullable(),
  viewCount: z.number().int().min(0),
  lastViewedAt: z.string().nullable(),
  createdBy: z.string().nullable(),
  createdAt: z.string().min(1),
});
export type PortalLinkDto = z.infer<typeof PortalLinkDtoSchema>;

export const CreatePortalLinkResponseSchema = z.object({
  link: PortalLinkDtoSchema,
  token: z.string().min(1),
  portalPath: z.string().min(1),
});
export type CreatePortalLinkResponse = z.infer<typeof CreatePortalLinkResponseSchema>;

export const PublicPortalDocumentResponseSchema = z.object({
  companyName: z.string(),
  documentTitle: z.string(),
  html: z.string(),
  lang: PortalLangSchema,
  direction: PrintDirectionSchema,
  allowAction: z.boolean(),
  decision: PortalDecisionSchema.nullable(),
  signerName: z.string().nullable(),
  decisionComment: z.string().nullable(),
  decidedAt: z.string().nullable(),
  expiresAt: z.string().min(1),
});
export type PublicPortalDocumentResponse = z.infer<typeof PublicPortalDocumentResponseSchema>;

export const SubmitPortalDecisionInputSchema = z.object({
  decision: PortalDecisionSchema,
  signerName: z.string().trim().min(1).max(200),
  comment: z.string().trim().max(2000).optional(),
});
export type SubmitPortalDecisionInput = z.infer<typeof SubmitPortalDecisionInputSchema>;

export const SubmitPortalDecisionResponseSchema = z.object({
  decision: PortalDecisionSchema,
  signerName: z.string().min(1),
  decidedAt: z.string().min(1),
  transitionApplied: z.boolean(),
});
export type SubmitPortalDecisionResponse = z.infer<typeof SubmitPortalDecisionResponseSchema>;
