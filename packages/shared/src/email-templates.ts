import { z } from "zod";
import { ApiNameSchema } from "./metadata.js";
import { renderPrintTemplate, stripDangerousHtml } from "./print-templates.js";

export const EMAIL_MAX_RECIPIENTS = 20;
export const EMAIL_MAX_ATTACHMENTS = 10;
export const EMAIL_MAX_TOTAL_ATTACHMENT_BYTES = 15 * 1024 * 1024;
export const EMAIL_TEMPLATE_MAX_BODY_BYTES = 200 * 1024;

export const CHATTER_MESSAGE_KINDS = ["note", "email"] as const;
export type ChatterMessageKind = (typeof CHATTER_MESSAGE_KINDS)[number];
export const ChatterMessageKindSchema = z.enum(CHATTER_MESSAGE_KINDS);

export const CHATTER_EMAIL_STATUSES = ["queued", "sent", "failed"] as const;
export type ChatterEmailStatus = (typeof CHATTER_EMAIL_STATUSES)[number];
export const ChatterEmailStatusSchema = z.enum(CHATTER_EMAIL_STATUSES);

export const ChatterEmailAttachmentMetaSchema = z.object({
  filename: z.string().min(1).max(255),
  contentType: z.string().min(1).max(120),
  source: z.enum(["print_pdf", "record_attachment"]),
});
export type ChatterEmailAttachmentMeta = z.infer<typeof ChatterEmailAttachmentMetaSchema>;

export const ChatterEmailMetaSchema = z.object({
  to: z.string().min(1),
  cc: z.string().optional(),
  replyTo: z.string().optional(),
  subject: z.string(),
  status: ChatterEmailStatusSchema,
  templateName: z.string().optional(),
  attachments: z.array(ChatterEmailAttachmentMetaSchema).default([]),
  jobId: z.string().min(1),
  messageId: z.string().optional(),
  error: z.string().optional(),
  sentAt: z.string().optional(),
});
export type ChatterEmailMeta = z.infer<typeof ChatterEmailMetaSchema>;

export const EmailTemplateDtoSchema = z.object({
  id: z.string().min(1),
  appId: z.string().min(1),
  modelId: z.string().min(1),
  name: ApiNameSchema,
  label: z.string().min(1).max(120),
  toExpr: z.string().max(2000),
  ccExpr: z.string().max(2000),
  replyToExpr: z.string().max(2000),
  subjectTemplate: z.string().max(500),
  bodyHtml: z.string().max(EMAIL_TEMPLATE_MAX_BODY_BYTES),
  printTemplateId: z.string().nullable(),
  printTemplateName: z.string().nullable().optional(),
  printTemplateLabel: z.string().nullable().optional(),
  packageManaged: z.boolean().optional(),
  enabled: z.boolean(),
  revision: z.number().int().min(1),
  createdBy: z.string().nullable(),
  updatedBy: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type EmailTemplateDto = z.infer<typeof EmailTemplateDtoSchema>;

export const CreateEmailTemplateInputSchema = z.object({
  modelId: z.string().min(1),
  name: ApiNameSchema,
  label: z.string().trim().min(1).max(120),
  toExpr: z.string().max(2000).default(""),
  ccExpr: z.string().max(2000).default(""),
  replyToExpr: z.string().max(2000).default(""),
  subjectTemplate: z.string().max(500).default(""),
  bodyHtml: z.string().max(EMAIL_TEMPLATE_MAX_BODY_BYTES).default(""),
  printTemplateId: z.string().min(1).nullable().optional(),
  enabled: z.boolean().default(true),
});
export type CreateEmailTemplateInput = z.infer<typeof CreateEmailTemplateInputSchema>;

export const UpdateEmailTemplateInputSchema = z.object({
  label: z.string().trim().min(1).max(120).optional(),
  toExpr: z.string().max(2000).optional(),
  ccExpr: z.string().max(2000).optional(),
  replyToExpr: z.string().max(2000).optional(),
  subjectTemplate: z.string().max(500).optional(),
  bodyHtml: z.string().max(EMAIL_TEMPLATE_MAX_BODY_BYTES).optional(),
  printTemplateId: z.string().min(1).nullable().optional(),
  enabled: z.boolean().optional(),
  revision: z.number().int().min(1).optional(),
});
export type UpdateEmailTemplateInput = z.infer<typeof UpdateEmailTemplateInputSchema>;

export const EmailTemplatePreviewRequestSchema = z.object({
  templateName: ApiNameSchema,
  lang: z.enum(["en", "ar"]).optional(),
});
export type EmailTemplatePreviewRequest = z.infer<typeof EmailTemplatePreviewRequestSchema>;

export const EmailTemplatePreviewResponseSchema = z.object({
  templateName: ApiNameSchema,
  label: z.string(),
  to: z.string(),
  cc: z.string(),
  replyTo: z.string(),
  subject: z.string(),
  bodyHtml: z.string(),
  printTemplate: z
    .object({
      id: z.string(),
      name: z.string(),
      label: z.string(),
    })
    .nullable(),
});
export type EmailTemplatePreviewResponse = z.infer<typeof EmailTemplatePreviewResponseSchema>;

export const SendRecordEmailRequestSchema = z.object({
  templateName: ApiNameSchema.optional(),
  to: z.string().trim().min(1).max(2000),
  cc: z.string().max(2000).optional(),
  replyTo: z.string().max(500).optional(),
  subject: z.string().trim().min(1).max(500),
  bodyHtml: z.string().max(EMAIL_TEMPLATE_MAX_BODY_BYTES),
  attachPrintTemplateName: ApiNameSchema.nullable().optional(),
  attachmentIds: z.array(z.string().min(1)).max(EMAIL_MAX_ATTACHMENTS).optional(),
  lang: z.enum(["en", "ar"]).optional(),
  logToChatter: z.boolean().optional(),
});
export type SendRecordEmailRequest = z.infer<typeof SendRecordEmailRequestSchema>;

export const SendRecordEmailResponseSchema = z.object({
  jobId: z.string().min(1),
  chatterMessageId: z.string().nullable(),
  status: z.literal("queued"),
});
export type SendRecordEmailResponse = z.infer<typeof SendRecordEmailResponseSchema>;

const SIMPLE_EMAIL_REGEX = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

/**
 * Parse a comma- or semicolon-separated recipient string into unique, validated addresses.
 */
export function parseRecipientList(
  raw: string,
  options?: { required?: boolean; maxRecipients?: number },
): string[] {
  const maxRecipients = options?.maxRecipients ?? EMAIL_MAX_RECIPIENTS;
  const parts = raw
    .split(/[,;]+/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);

  if (parts.length === 0) {
    if (options?.required) {
      throw new Error("At least one valid email recipient is required");
    }
    return [];
  }

  const unique: string[] = [];
  const seen = new Set<string>();
  for (const addr of parts) {
    if (!SIMPLE_EMAIL_REGEX.test(addr)) {
      throw new Error(`Invalid email address: ${addr}`);
    }
    const lower = addr.toLowerCase();
    if (!seen.has(lower)) {
      seen.add(lower);
      unique.push(addr);
    }
  }

  if (unique.length > maxRecipients) {
    throw new Error(`Too many recipients (maximum ${maxRecipients})`);
  }

  return unique;
}

/**
 * Converts sanitized HTML email content into a readable plain-text fallback.
 */
export function htmlToPlainText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export interface RenderedEmailTemplateFields {
  to: string;
  cc: string;
  replyTo: string;
  subject: string;
  bodyHtml: string;
  text: string;
}

/**
 * Renders email template expressions using the same Handlebars-like engine as Print Templates.
 */
export function renderEmailTemplateFields(
  template: {
    toExpr: string;
    ccExpr: string;
    replyToExpr: string;
    subjectTemplate: string;
    bodyHtml: string;
  },
  context: Record<string, unknown>,
): RenderedEmailTemplateFields {
  const to = renderPrintTemplate(template.toExpr, context).trim();
  const cc = renderPrintTemplate(template.ccExpr, context).trim();
  const replyTo = renderPrintTemplate(template.replyToExpr, context).trim();
  const subject = renderPrintTemplate(template.subjectTemplate, context).trim();
  const bodyHtml = stripDangerousHtml(renderPrintTemplate(template.bodyHtml, context));
  const text = htmlToPlainText(bodyHtml) || subject;
  return { to, cc, replyTo, subject, bodyHtml, text };
}
