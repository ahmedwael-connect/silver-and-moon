import {
  type CreatePortalLinkInput,
  type CreatePortalLinkResponse,
  CreatePortalLinkResponseSchema,
  type PortalLinkDto,
  PortalLinkDtoSchema,
  type PublicPortalDocumentResponse,
  PublicPortalDocumentResponseSchema,
  type SubmitPortalDecisionInput,
  type SubmitPortalDecisionResponse,
  SubmitPortalDecisionResponseSchema,
} from "@erp/shared";
import { z } from "zod";
import { ApiError, ContractError, NetworkError, NonJsonResponseError } from "../errors/index.js";
import { apiRequest } from "./client.js";

const PortalLinkListResponseSchema = z.object({
  data: z.array(PortalLinkDtoSchema),
});

const ErrorEnvelopeSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
  }),
});

export interface RecordPortalParams {
  companyId: string | null;
  app: string;
  model: string;
  recordId: string;
}

function buildPortalLinksPath(params: RecordPortalParams): string {
  return `/data/${encodeURIComponent(params.app)}/${encodeURIComponent(params.model)}/${encodeURIComponent(params.recordId)}/portal-links`;
}

async function parsePublicErrorResponse(response: Response): Promise<never> {
  const text = await response.text();
  let parsed: unknown;
  if (text.length > 0) {
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new NonJsonResponseError(response.status);
    }
  }
  const envelope = ErrorEnvelopeSchema.safeParse(parsed);
  if (envelope.success) {
    throw new ApiError(response.status, envelope.data.error.code, envelope.data.error.message);
  }
  throw new ApiError(
    response.status,
    response.status >= 500 ? "INTERNAL_SERVER_ERROR" : "BAD_REQUEST",
    response.statusText || "Request failed",
  );
}

function extractFilenameFromDisposition(disposition: string | null, fallback: string): string {
  if (!disposition) {
    return fallback;
  }
  const match = /filename="?([^";]+)"?/i.exec(disposition);
  const extracted = match?.[1]?.trim();
  return extracted && extracted.length > 0 ? extracted : fallback;
}

export async function listPortalLinks(
  params: RecordPortalParams & { signal?: AbortSignal },
): Promise<{ data: PortalLinkDto[] }> {
  return apiRequest<{ data: PortalLinkDto[] }>(buildPortalLinksPath(params), {
    schema: PortalLinkListResponseSchema,
    ...(params.companyId ? { companyId: params.companyId } : {}),
    ...(params.signal ? { signal: params.signal } : {}),
  });
}

export async function createPortalLink(
  params: RecordPortalParams & { body: CreatePortalLinkInput },
): Promise<CreatePortalLinkResponse> {
  return apiRequest<CreatePortalLinkResponse>(buildPortalLinksPath(params), {
    method: "POST",
    body: params.body,
    schema: CreatePortalLinkResponseSchema,
    ...(params.companyId ? { companyId: params.companyId } : {}),
  });
}

export async function revokePortalLink(
  params: RecordPortalParams & { linkId: string },
): Promise<PortalLinkDto> {
  const path = `${buildPortalLinksPath(params)}/${encodeURIComponent(params.linkId)}`;
  return apiRequest<PortalLinkDto>(path, {
    method: "DELETE",
    schema: PortalLinkDtoSchema,
    ...(params.companyId ? { companyId: params.companyId } : {}),
  });
}

export async function fetchPublicPortalDocument(
  token: string,
  signal?: AbortSignal,
): Promise<PublicPortalDocumentResponse> {
  let response: Response;
  try {
    response = await fetch(`/public/portal/${encodeURIComponent(token)}`, {
      method: "GET",
      credentials: "omit",
      ...(signal ? { signal } : {}),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    throw new NetworkError();
  }

  if (!response.ok) {
    return parsePublicErrorResponse(response);
  }

  const text = await response.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new NonJsonResponseError(response.status);
  }

  const validated = PublicPortalDocumentResponseSchema.safeParse(parsed);
  if (!validated.success) {
    throw new ContractError(validated.error.message);
  }
  return validated.data;
}

export async function downloadPublicPortalPdf(
  token: string,
): Promise<{ blob: Blob; filename: string }> {
  let response: Response;
  try {
    response = await fetch(`/public/portal/${encodeURIComponent(token)}/pdf`, {
      method: "GET",
      credentials: "omit",
    });
  } catch {
    throw new NetworkError();
  }

  if (!response.ok) {
    return parsePublicErrorResponse(response);
  }

  const blob = await response.blob();
  const filename = extractFilenameFromDisposition(
    response.headers.get("content-disposition"),
    "document.pdf",
  );
  return { blob, filename };
}

export async function submitPublicPortalDecision(
  token: string,
  input: SubmitPortalDecisionInput,
): Promise<SubmitPortalDecisionResponse> {
  let response: Response;
  try {
    response = await fetch(`/public/portal/${encodeURIComponent(token)}/decision`, {
      method: "POST",
      credentials: "omit",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(input),
    });
  } catch {
    throw new NetworkError();
  }

  if (!response.ok) {
    return parsePublicErrorResponse(response);
  }

  const text = await response.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new NonJsonResponseError(response.status);
  }

  const validated = SubmitPortalDecisionResponseSchema.safeParse(parsed);
  if (!validated.success) {
    throw new ContractError(validated.error.message);
  }
  return validated.data;
}
