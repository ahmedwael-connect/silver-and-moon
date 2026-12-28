import {
  type CreatePrintTemplateInput,
  type PreviewPrintTemplateInput,
  type PrintTemplateDto,
  PrintTemplateDtoSchema,
  type PrintTemplateListResponse,
  PrintTemplateListResponseSchema,
  type UpdatePrintTemplateInput,
} from "@erp/shared";
import { z } from "zod";
import { ApiError, NetworkError, NonJsonResponseError } from "../errors/index.js";
import { apiRequest } from "./client.js";

const DeletePrintTemplateResponseSchema = z.object({
  deleted: z.literal(true),
  id: z.string(),
});

const PreviewPrintTemplateResponseSchema = z.object({
  html: z.string(),
});

const ErrorEnvelopeSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
  }),
});

export async function listPrintTemplates(
  modelId: string,
  signal?: AbortSignal,
): Promise<PrintTemplateListResponse> {
  const query = new URLSearchParams({ modelId }).toString();
  return apiRequest<PrintTemplateListResponse>(`/meta/print-templates?${query}`, {
    schema: PrintTemplateListResponseSchema,
    ...(signal ? { signal } : {}),
  });
}

export async function createPrintTemplate(
  input: CreatePrintTemplateInput,
): Promise<PrintTemplateDto> {
  return apiRequest<PrintTemplateDto>("/meta/print-templates", {
    method: "POST",
    body: input,
    schema: PrintTemplateDtoSchema,
  });
}

export async function updatePrintTemplate(
  templateId: string,
  input: UpdatePrintTemplateInput,
): Promise<PrintTemplateDto> {
  return apiRequest<PrintTemplateDto>(`/meta/print-templates/${encodeURIComponent(templateId)}`, {
    method: "PATCH",
    body: input,
    schema: PrintTemplateDtoSchema,
  });
}

export async function deletePrintTemplate(
  templateId: string,
): Promise<{ deleted: true; id: string }> {
  return apiRequest<{ deleted: true; id: string }>(
    `/meta/print-templates/${encodeURIComponent(templateId)}`,
    {
      method: "DELETE",
      schema: DeletePrintTemplateResponseSchema,
    },
  );
}

export async function previewPrintTemplate(
  input: PreviewPrintTemplateInput,
  companyId?: string | null,
  signal?: AbortSignal,
): Promise<{ html: string }> {
  return apiRequest<{ html: string }>("/meta/print-templates/preview", {
    method: "POST",
    body: input,
    schema: PreviewPrintTemplateResponseSchema,
    ...(companyId !== undefined ? { companyId } : {}),
    ...(signal ? { signal } : {}),
  });
}

export interface RecordPrintParams {
  companyId: string | null;
  app: string;
  model: string;
  recordId: string;
  templateName: string;
  lang: "en" | "ar";
}

function buildRecordPrintPath(params: RecordPrintParams, format: "pdf" | "html"): string {
  const search = new URLSearchParams({ format, lang: params.lang }).toString();
  return `/data/${encodeURIComponent(params.app)}/${encodeURIComponent(params.model)}/${encodeURIComponent(params.recordId)}/print/${encodeURIComponent(params.templateName)}?${search}`;
}

async function parseErrorResponse(response: Response): Promise<never> {
  const text = await response.text();
  let parsed: unknown;
  if (text.length > 0) {
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new NonJsonResponseError(response.status);
    }
  }
  const errEnvelope = ErrorEnvelopeSchema.safeParse(parsed);
  if (errEnvelope.success) {
    throw new ApiError(
      response.status,
      errEnvelope.data.error.code,
      errEnvelope.data.error.message,
    );
  }
  throw new ApiError(response.status, "INTERNAL_ERROR", response.statusText || "Request failed");
}

export async function fetchRecordPrintHtml(
  params: RecordPrintParams,
  signal?: AbortSignal,
): Promise<string> {
  const headers: Record<string, string> = {};
  if (params.companyId) {
    headers["X-Company-Id"] = params.companyId;
  }

  let response: Response;
  try {
    response = await fetch(buildRecordPrintPath(params, "html"), {
      method: "GET",
      credentials: "include",
      headers,
      ...(signal ? { signal } : {}),
    });
  } catch {
    throw new NetworkError();
  }

  if (!response.ok) {
    return parseErrorResponse(response);
  }

  return response.text();
}

export async function downloadRecordPdf(params: RecordPrintParams): Promise<void> {
  const headers: Record<string, string> = {};
  if (params.companyId) {
    headers["X-Company-Id"] = params.companyId;
  }

  let response: Response;
  try {
    response = await fetch(buildRecordPrintPath(params, "pdf"), {
      method: "GET",
      credentials: "include",
      headers,
    });
  } catch {
    throw new NetworkError();
  }

  if (!response.ok) {
    return parseErrorResponse(response);
  }

  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = `${params.model}-${params.templateName}.pdf`;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

export interface BatchPrintParams {
  companyId: string | null;
  app: string;
  model: string;
  templateName: string;
  recordIds: readonly string[];
  lang: "en" | "ar";
}

export async function downloadBatchPrintPdf(params: BatchPrintParams): Promise<void> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (params.companyId) {
    headers["X-Company-Id"] = params.companyId;
  }

  let response: Response;
  try {
    response = await fetch(
      `/data/${encodeURIComponent(params.app)}/${encodeURIComponent(params.model)}/print-batch`,
      {
        method: "POST",
        credentials: "include",
        headers,
        body: JSON.stringify({
          templateName: params.templateName,
          recordIds: [...params.recordIds],
          lang: params.lang,
        }),
      },
    );
  } catch {
    throw new NetworkError();
  }

  if (!response.ok) {
    return parseErrorResponse(response);
  }

  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = `${params.model}-${params.templateName}-batch-${params.recordIds.length}.pdf`;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}
