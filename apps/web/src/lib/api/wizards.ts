import {
  type CreateWizardInput,
  type UpdateWizardInput,
  type WizardDto,
  WizardDtoSchema,
  type WizardListResponse,
  WizardListResponseSchema,
} from "@erp/shared";
import { apiRequest } from "./client";

export interface ListWizardsParams {
  appId?: string;
  enabled?: boolean;
  limit?: number;
  offset?: number;
  withTotal?: boolean;
}

export async function listWizards(
  params?: ListWizardsParams,
  signal?: AbortSignal,
): Promise<WizardListResponse> {
  const qs = new URLSearchParams();
  if (params?.appId) qs.set("appId", params.appId);
  if (params?.enabled !== undefined) qs.set("enabled", String(params.enabled));
  if (params?.limit !== undefined) qs.set("limit", String(params.limit));
  if (params?.offset !== undefined) qs.set("offset", String(params.offset));
  if (params?.withTotal !== undefined) qs.set("withTotal", String(params.withTotal));
  const suffix = qs.toString() ? `?${qs.toString()}` : "";

  return apiRequest<WizardListResponse>(`/meta/wizards${suffix}`, {
    schema: WizardListResponseSchema,
    ...(signal ? { signal } : {}),
  });
}

export async function getWizard(wizardId: string, signal?: AbortSignal): Promise<WizardDto> {
  return apiRequest<WizardDto>(`/meta/wizards/${encodeURIComponent(wizardId)}`, {
    schema: WizardDtoSchema,
    ...(signal ? { signal } : {}),
  });
}

export async function createWizard(input: CreateWizardInput): Promise<WizardDto> {
  return apiRequest<WizardDto>("/meta/wizards", {
    method: "POST",
    body: input,
    schema: WizardDtoSchema,
  });
}

export async function updateWizard(wizardId: string, input: UpdateWizardInput): Promise<WizardDto> {
  return apiRequest<WizardDto>(`/meta/wizards/${encodeURIComponent(wizardId)}`, {
    method: "PATCH",
    body: input,
    schema: WizardDtoSchema,
  });
}

export async function deleteWizard(wizardId: string): Promise<void> {
  await apiRequest<unknown>(`/meta/wizards/${encodeURIComponent(wizardId)}`, {
    method: "DELETE",
  });
}
