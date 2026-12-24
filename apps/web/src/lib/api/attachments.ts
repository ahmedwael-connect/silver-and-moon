import {
  type AttachmentDto,
  AttachmentDtoSchema,
  type AttachmentListResponse,
  AttachmentListResponseSchema,
} from "@erp/shared";
import { z } from "zod";
import { ApiError, ContractError, NetworkError, NonJsonResponseError } from "../errors/index.js";
import { apiRequest } from "./client.js";

const ErrorEnvelopeSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
  }),
});

const DeleteAttachmentResponseSchema = z.object({
  deleted: z.literal(true),
  id: z.string().uuid(),
});

export interface AttachmentScopeParams {
  companyId: string | null;
  app: string;
  model: string;
  recordId: string;
}

function attachmentsBasePath(params: AttachmentScopeParams): string {
  return `/data/${encodeURIComponent(params.app)}/${encodeURIComponent(params.model)}/${encodeURIComponent(params.recordId)}/attachments`;
}

export function buildAttachmentDownloadPath(
  params: AttachmentScopeParams & { attachmentId: string },
): string {
  return `${attachmentsBasePath(params)}/${encodeURIComponent(params.attachmentId)}/download`;
}

export async function listAttachments(
  params: AttachmentScopeParams,
  signal?: AbortSignal,
): Promise<AttachmentListResponse> {
  return apiRequest<AttachmentListResponse>(attachmentsBasePath(params), {
    companyId: params.companyId,
    schema: AttachmentListResponseSchema,
    ...(signal ? { signal } : {}),
  });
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

export async function uploadAttachment(
  params: AttachmentScopeParams & { file: File },
): Promise<AttachmentDto> {
  const formData = new FormData();
  formData.append("file", params.file);

  const headers: Record<string, string> = {};
  if (params.companyId) {
    headers["X-Company-Id"] = params.companyId;
  }

  let response: Response;
  try {
    response = await fetch(attachmentsBasePath(params), {
      method: "POST",
      credentials: "include",
      headers,
      body: formData,
    });
  } catch {
    throw new NetworkError();
  }

  if (!response.ok) {
    return parseErrorResponse(response);
  }

  const json: unknown = await response.json().catch(() => {
    throw new NonJsonResponseError(response.status);
  });
  const parsed = AttachmentDtoSchema.safeParse(json);
  if (!parsed.success) {
    throw new ContractError(parsed.error.message);
  }
  return parsed.data;
}

export async function deleteAttachment(
  params: AttachmentScopeParams & { attachmentId: string },
): Promise<{ deleted: true; id: string }> {
  const path = `${attachmentsBasePath(params)}/${encodeURIComponent(params.attachmentId)}`;
  return apiRequest<{ deleted: true; id: string }>(path, {
    method: "DELETE",
    companyId: params.companyId,
    schema: DeleteAttachmentResponseSchema,
  });
}

export async function downloadAttachment(
  params: AttachmentScopeParams & { attachmentId: string; filename: string },
): Promise<void> {
  const headers: Record<string, string> = {};
  if (params.companyId) {
    headers["X-Company-Id"] = params.companyId;
  }

  let response: Response;
  try {
    response = await fetch(buildAttachmentDownloadPath(params), {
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
  try {
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = params.filename;
    anchor.style.display = "none";
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export interface FieldFileScopeParams {
  companyId: string | null;
  app: string;
  model: string;
}

export function getFieldFileUrl(
  params: FieldFileScopeParams & { attachmentId: string; inline?: boolean },
): string {
  const base = `/data/${encodeURIComponent(params.app)}/${encodeURIComponent(params.model)}/field-file/${encodeURIComponent(params.attachmentId)}`;
  const search = new URLSearchParams();
  if (params.inline) {
    search.set("inline", "1");
  }
  if (params.companyId) {
    search.set("companyId", params.companyId);
  }
  const qs = search.toString();
  return qs ? `${base}?${qs}` : base;
}

export async function uploadFieldFile(
  params: FieldFileScopeParams & { fieldApiName: string; file: File },
): Promise<AttachmentDto> {
  const formData = new FormData();
  formData.append("file", params.file);

  const headers: Record<string, string> = {};
  if (params.companyId) {
    headers["X-Company-Id"] = params.companyId;
  }

  const path = `/data/${encodeURIComponent(params.app)}/${encodeURIComponent(params.model)}/field-upload/${encodeURIComponent(params.fieldApiName)}`;

  let response: Response;
  try {
    response = await fetch(path, {
      method: "POST",
      credentials: "include",
      headers,
      body: formData,
    });
  } catch {
    throw new NetworkError();
  }

  if (!response.ok) {
    return parseErrorResponse(response);
  }

  const json: unknown = await response.json().catch(() => {
    throw new NonJsonResponseError(response.status);
  });
  const parsed = AttachmentDtoSchema.safeParse(json);
  if (!parsed.success) {
    throw new ContractError(parsed.error.message);
  }
  return parsed.data;
}
