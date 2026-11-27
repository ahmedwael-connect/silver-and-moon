import {
  type CreateSequenceInput,
  type SequenceDto,
  SequenceDtoSchema,
  type SequenceListResponse,
  SequenceListResponseSchema,
  type UpdateSequenceInput,
} from "@erp/shared";
import { apiRequest } from "./client";

export interface ListSequencesParams {
  appId?: string;
  enabled?: boolean;
  limit?: number;
  offset?: number;
  withTotal?: boolean;
}

export async function listSequences(
  params?: ListSequencesParams,
  signal?: AbortSignal,
): Promise<SequenceListResponse> {
  const qs = new URLSearchParams();
  if (params?.appId) qs.set("appId", params.appId);
  if (params?.enabled !== undefined) qs.set("enabled", String(params.enabled));
  if (params?.limit !== undefined) qs.set("limit", String(params.limit));
  if (params?.offset !== undefined) qs.set("offset", String(params.offset));
  if (params?.withTotal !== undefined) qs.set("withTotal", String(params.withTotal));
  const suffix = qs.toString() ? `?${qs.toString()}` : "";

  return apiRequest<SequenceListResponse>(`/meta/sequences${suffix}`, {
    schema: SequenceListResponseSchema,
    ...(signal ? { signal } : {}),
  });
}

export async function getSequence(sequenceId: string, signal?: AbortSignal): Promise<SequenceDto> {
  return apiRequest<SequenceDto>(`/meta/sequences/${encodeURIComponent(sequenceId)}`, {
    schema: SequenceDtoSchema,
    ...(signal ? { signal } : {}),
  });
}

export async function createSequence(input: CreateSequenceInput): Promise<SequenceDto> {
  return apiRequest<SequenceDto>("/meta/sequences", {
    method: "POST",
    body: input,
    schema: SequenceDtoSchema,
  });
}

export async function updateSequence(
  sequenceId: string,
  input: UpdateSequenceInput,
): Promise<SequenceDto> {
  return apiRequest<SequenceDto>(`/meta/sequences/${encodeURIComponent(sequenceId)}`, {
    method: "PATCH",
    body: input,
    schema: SequenceDtoSchema,
  });
}

export async function deleteSequence(sequenceId: string): Promise<void> {
  await apiRequest<unknown>(`/meta/sequences/${encodeURIComponent(sequenceId)}`, {
    method: "DELETE",
  });
}
