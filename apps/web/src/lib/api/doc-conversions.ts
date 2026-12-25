import {
  type CreateDocConversionInput,
  type DocConversionDto,
  DocConversionDtoSchema,
  type DocConversionPreviewResponse,
  DocConversionPreviewResponseSchema,
  type ExecuteDocConversionInput,
  type ExecuteDocConversionResponse,
  ExecuteDocConversionResponseSchema,
  type RecordDocLinksResponse,
  RecordDocLinksResponseSchema,
  type UpdateDocConversionInput,
} from "@erp/shared";
import { z } from "zod";
import { apiRequest } from "./client";

const DocConversionListResponseSchema = z.object({
  items: z.array(DocConversionDtoSchema),
});

export interface RuntimeDocConversionModelParams {
  companyId: string | null;
  app: string;
  model: string;
}

export interface RuntimeDocConversionRecordParams extends RuntimeDocConversionModelParams {
  recordId: string;
}

export interface PreviewDocConversionParams extends RuntimeDocConversionRecordParams {
  ruleName: string;
}

export interface ExecuteDocConversionParams extends PreviewDocConversionParams {
  body: ExecuteDocConversionInput;
}

export async function listDocConversions(
  sourceModelId?: string,
  signal?: AbortSignal,
): Promise<DocConversionDto[]> {
  const qs = sourceModelId ? `?sourceModelId=${encodeURIComponent(sourceModelId)}` : "";
  const result = await apiRequest<{ items: DocConversionDto[] }>(`/meta/doc-conversions${qs}`, {
    schema: DocConversionListResponseSchema,
    ...(signal ? { signal } : {}),
  });
  return result.items;
}

export async function createDocConversion(
  input: CreateDocConversionInput,
): Promise<DocConversionDto> {
  return apiRequest<DocConversionDto>("/meta/doc-conversions", {
    method: "POST",
    body: input,
    schema: DocConversionDtoSchema,
  });
}

export async function updateDocConversion(
  conversionId: string,
  input: UpdateDocConversionInput,
): Promise<DocConversionDto> {
  return apiRequest<DocConversionDto>(`/meta/doc-conversions/${encodeURIComponent(conversionId)}`, {
    method: "PATCH",
    body: input,
    schema: DocConversionDtoSchema,
  });
}

export async function deleteDocConversion(conversionId: string): Promise<void> {
  await apiRequest(`/meta/doc-conversions/${encodeURIComponent(conversionId)}`, {
    method: "DELETE",
  });
}

export async function listRuntimeDocConversions(
  params: RuntimeDocConversionModelParams,
  signal?: AbortSignal,
): Promise<DocConversionDto[]> {
  const result = await apiRequest<{ items: DocConversionDto[] }>(
    `/data/${encodeURIComponent(params.app)}/${encodeURIComponent(params.model)}/conversions`,
    {
      companyId: params.companyId,
      schema: DocConversionListResponseSchema,
      ...(signal ? { signal } : {}),
    },
  );
  return result.items;
}

export async function listRecordDocLinks(
  params: RuntimeDocConversionRecordParams,
  signal?: AbortSignal,
): Promise<RecordDocLinksResponse> {
  return apiRequest<RecordDocLinksResponse>(
    `/data/${encodeURIComponent(params.app)}/${encodeURIComponent(params.model)}/${encodeURIComponent(params.recordId)}/doc-links`,
    {
      companyId: params.companyId,
      schema: RecordDocLinksResponseSchema,
      ...(signal ? { signal } : {}),
    },
  );
}

export async function previewDocConversion(
  params: PreviewDocConversionParams,
): Promise<DocConversionPreviewResponse> {
  return apiRequest<DocConversionPreviewResponse>(
    `/data/${encodeURIComponent(params.app)}/${encodeURIComponent(params.model)}/${encodeURIComponent(params.recordId)}/conversions/${encodeURIComponent(params.ruleName)}/preview`,
    {
      method: "POST",
      companyId: params.companyId,
      body: {},
      schema: DocConversionPreviewResponseSchema,
    },
  );
}

export async function executeDocConversion(
  params: ExecuteDocConversionParams,
): Promise<ExecuteDocConversionResponse> {
  return apiRequest<ExecuteDocConversionResponse>(
    `/data/${encodeURIComponent(params.app)}/${encodeURIComponent(params.model)}/${encodeURIComponent(params.recordId)}/conversions/${encodeURIComponent(params.ruleName)}/execute`,
    {
      method: "POST",
      companyId: params.companyId,
      body: params.body,
      schema: ExecuteDocConversionResponseSchema,
    },
  );
}
