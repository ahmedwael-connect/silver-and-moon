import {
  type AppSettingsResponseDto,
  AppSettingsResponseDtoSchema,
  type CreateSettingDefinitionInput,
  type SettingDefinitionDto,
  SettingDefinitionDtoSchema,
  type UpdateAppSettingsValuesInput,
  type UpdateSettingDefinitionInput,
} from "@erp/shared";
import { z } from "zod";
import { apiRequest } from "./client.js";

const SettingDefinitionsListSchema = z.object({
  definitions: z.array(SettingDefinitionDtoSchema),
});

export async function fetchSettingDefinitions(
  appId: string,
  modelId?: string,
  signal?: AbortSignal,
): Promise<SettingDefinitionDto[]> {
  const qs = modelId ? `?modelId=${encodeURIComponent(modelId)}` : "";
  const res = await apiRequest(
    `/meta/apps/${encodeURIComponent(appId)}/settings/definitions${qs}`,
    {
      schema: SettingDefinitionsListSchema,
      ...(signal ? { signal } : {}),
    },
  );
  return res.definitions;
}

export async function createSettingDefinition(
  appId: string,
  input: CreateSettingDefinitionInput,
): Promise<SettingDefinitionDto> {
  return apiRequest(`/meta/apps/${encodeURIComponent(appId)}/settings/definitions`, {
    method: "POST",
    body: input,
    schema: SettingDefinitionDtoSchema,
  });
}

export async function updateSettingDefinition(
  definitionId: string,
  input: UpdateSettingDefinitionInput,
): Promise<SettingDefinitionDto> {
  return apiRequest(`/meta/settings/definitions/${encodeURIComponent(definitionId)}`, {
    method: "PATCH",
    body: input,
    schema: SettingDefinitionDtoSchema,
  });
}

export async function deleteSettingDefinition(definitionId: string): Promise<void> {
  await apiRequest(`/meta/settings/definitions/${encodeURIComponent(definitionId)}`, {
    method: "DELETE",
  });
}

export async function fetchAppSettings(
  appSlug: string,
  companyId: string | null,
  signal?: AbortSignal,
): Promise<AppSettingsResponseDto> {
  return apiRequest(`/data/${encodeURIComponent(appSlug)}/_settings`, {
    schema: AppSettingsResponseDtoSchema,
    ...(companyId ? { companyId } : {}),
    ...(signal ? { signal } : {}),
  });
}

export async function updateAppSettingsValues(
  appSlug: string,
  input: UpdateAppSettingsValuesInput,
  companyId: string | null,
): Promise<AppSettingsResponseDto> {
  return apiRequest(`/data/${encodeURIComponent(appSlug)}/_settings`, {
    method: "PUT",
    body: input,
    schema: AppSettingsResponseDtoSchema,
    ...(companyId ? { companyId } : {}),
  });
}
