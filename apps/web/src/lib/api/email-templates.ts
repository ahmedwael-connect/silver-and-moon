import {
  type CreateEmailTemplateInput,
  type EmailTemplateDto,
  EmailTemplateDtoSchema,
  type EmailTemplatePreviewRequest,
  type EmailTemplatePreviewResponse,
  EmailTemplatePreviewResponseSchema,
  type SendRecordEmailRequest,
  type SendRecordEmailResponse,
  SendRecordEmailResponseSchema,
  type UpdateEmailTemplateInput,
} from "@erp/shared";
import { z } from "zod";
import { apiRequest } from "./client.js";

const EmailTemplateListResponseSchema = z.object({
  data: z.array(EmailTemplateDtoSchema),
});

const DeleteEmailTemplateResponseSchema = z.object({
  deleted: z.literal(true),
  id: z.string(),
});

export async function listEmailTemplates(
  modelId: string,
  signal?: AbortSignal,
): Promise<{ data: EmailTemplateDto[] }> {
  const query = new URLSearchParams({ modelId }).toString();
  return apiRequest<{ data: EmailTemplateDto[] }>(`/meta/email-templates?${query}`, {
    schema: EmailTemplateListResponseSchema,
    ...(signal ? { signal } : {}),
  });
}

export async function createEmailTemplate(
  input: CreateEmailTemplateInput,
): Promise<EmailTemplateDto> {
  return apiRequest<EmailTemplateDto>("/meta/email-templates", {
    method: "POST",
    body: input,
    schema: EmailTemplateDtoSchema,
  });
}

export async function updateEmailTemplate(
  templateId: string,
  input: UpdateEmailTemplateInput,
): Promise<EmailTemplateDto> {
  return apiRequest<EmailTemplateDto>(`/meta/email-templates/${encodeURIComponent(templateId)}`, {
    method: "PATCH",
    body: input,
    schema: EmailTemplateDtoSchema,
  });
}

export async function deleteEmailTemplate(
  templateId: string,
): Promise<{ deleted: true; id: string }> {
  return apiRequest<{ deleted: true; id: string }>(
    `/meta/email-templates/${encodeURIComponent(templateId)}`,
    {
      method: "DELETE",
      schema: DeleteEmailTemplateResponseSchema,
    },
  );
}

export async function listRuntimeEmailTemplates(params: {
  companyId: string | null;
  app: string;
  model: string;
  signal?: AbortSignal;
}): Promise<{ data: EmailTemplateDto[] }> {
  const path = `/data/${encodeURIComponent(params.app)}/${encodeURIComponent(params.model)}/email-templates`;
  return apiRequest<{ data: EmailTemplateDto[] }>(path, {
    schema: EmailTemplateListResponseSchema,
    ...(params.companyId ? { companyId: params.companyId } : {}),
    ...(params.signal ? { signal: params.signal } : {}),
  });
}

export async function previewRecordEmail(params: {
  companyId: string | null;
  app: string;
  model: string;
  recordId: string;
  body: EmailTemplatePreviewRequest;
}): Promise<EmailTemplatePreviewResponse> {
  const path = `/data/${encodeURIComponent(params.app)}/${encodeURIComponent(params.model)}/${encodeURIComponent(params.recordId)}/email/preview`;
  return apiRequest<EmailTemplatePreviewResponse>(path, {
    method: "POST",
    body: params.body,
    schema: EmailTemplatePreviewResponseSchema,
    ...(params.companyId ? { companyId: params.companyId } : {}),
  });
}

export async function sendRecordEmail(params: {
  companyId: string | null;
  app: string;
  model: string;
  recordId: string;
  body: SendRecordEmailRequest;
}): Promise<SendRecordEmailResponse> {
  const path = `/data/${encodeURIComponent(params.app)}/${encodeURIComponent(params.model)}/${encodeURIComponent(params.recordId)}/email/send`;
  return apiRequest<SendRecordEmailResponse>(path, {
    method: "POST",
    body: params.body,
    schema: SendRecordEmailResponseSchema,
    ...(params.companyId ? { companyId: params.companyId } : {}),
  });
}
