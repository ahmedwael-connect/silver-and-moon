import {
  type CreateCustomViewInput,
  type CustomViewDto,
  CustomViewDtoSchema,
  type RuntimeCustomViewDto,
  RuntimeCustomViewDtoSchema,
  type UpdateCustomViewInput,
} from "@erp/shared";
import { z } from "zod";
import { apiRequest } from "./client.js";

const CustomViewListResponseSchema = z.object({
  customViews: z.array(CustomViewDtoSchema),
});

export async function fetchRuntimeCustomView(
  appApiName: string,
  viewName: string,
  companyId: string | null,
  signal?: AbortSignal,
): Promise<RuntimeCustomViewDto> {
  const path = `/data/apps/${encodeURIComponent(appApiName)}/views/${encodeURIComponent(viewName)}`;
  return apiRequest<RuntimeCustomViewDto>(path, {
    companyId,
    schema: RuntimeCustomViewDtoSchema,
    ...(signal ? { signal } : {}),
  });
}

export async function listCustomViews(
  appId: string,
  signal?: AbortSignal,
): Promise<CustomViewDto[]> {
  const res = await apiRequest<{ customViews: CustomViewDto[] }>(
    `/meta/apps/${encodeURIComponent(appId)}/custom-views`,
    {
      schema: CustomViewListResponseSchema,
      ...(signal ? { signal } : {}),
    },
  );
  return res.customViews;
}

export async function createCustomView(
  appId: string,
  input: CreateCustomViewInput,
): Promise<CustomViewDto> {
  return apiRequest<CustomViewDto>(`/meta/apps/${encodeURIComponent(appId)}/custom-views`, {
    method: "POST",
    body: input,
    schema: CustomViewDtoSchema,
  });
}

export async function getCustomView(id: string, signal?: AbortSignal): Promise<CustomViewDto> {
  return apiRequest<CustomViewDto>(`/meta/custom-views/${encodeURIComponent(id)}`, {
    schema: CustomViewDtoSchema,
    ...(signal ? { signal } : {}),
  });
}

export async function updateCustomView(
  id: string,
  input: UpdateCustomViewInput,
): Promise<CustomViewDto> {
  return apiRequest<CustomViewDto>(`/meta/custom-views/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: input,
    schema: CustomViewDtoSchema,
  });
}

export async function deleteCustomView(id: string): Promise<void> {
  await apiRequest<null>(`/meta/custom-views/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}
