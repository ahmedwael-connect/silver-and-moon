import {
  type AddAppHttpAllowlistInput,
  type AppHttpAllowlistEntryDto,
  AppHttpAllowlistEntryDtoSchema,
  type AppSecretDto,
  AppSecretDtoSchema,
  type CreateScriptInput,
  type DryRunScriptInput,
  type DryRunScriptResult,
  DryRunScriptResultSchema,
  type ScriptDto,
  ScriptDtoSchema,
  type ScriptListResponse,
  ScriptListResponseSchema,
  type ScriptLogListResponse,
  ScriptLogListResponseSchema,
  type ScriptTrigger,
  type ScriptTypesResponse,
  ScriptTypesResponseSchema,
  type ScriptVersionListResponse,
  ScriptVersionListResponseSchema,
  type UpdateScriptInput,
  type UpsertAppSecretInput,
} from "@erp/shared";
import { z } from "zod";
import { apiRequest } from "./client";

export interface ListScriptsParams {
  appId?: string;
  modelId?: string;
  trigger?: ScriptTrigger;
  enabled?: boolean;
  limit?: number;
  offset?: number;
  withTotal?: boolean;
}

export interface ListScriptLogsParams {
  limit?: number;
  offset?: number;
  withTotal?: boolean;
}

export interface FetchScriptTypesParams {
  appId?: string;
  modelId?: string;
  trigger?: ScriptTrigger;
}

export async function listScripts(
  params?: ListScriptsParams,
  signal?: AbortSignal,
): Promise<ScriptListResponse> {
  const qs = new URLSearchParams();
  if (params?.appId) qs.set("appId", params.appId);
  if (params?.modelId) qs.set("modelId", params.modelId);
  if (params?.trigger) qs.set("trigger", params.trigger);
  if (params?.enabled !== undefined) qs.set("enabled", String(params.enabled));
  if (params?.limit !== undefined) qs.set("limit", String(params.limit));
  if (params?.offset !== undefined) qs.set("offset", String(params.offset));
  if (params?.withTotal !== undefined) qs.set("withTotal", String(params.withTotal));
  const suffix = qs.toString() ? `?${qs.toString()}` : "";

  return apiRequest<ScriptListResponse>(`/meta/scripts${suffix}`, {
    schema: ScriptListResponseSchema,
    ...(signal ? { signal } : {}),
  });
}

export async function getScript(scriptId: string, signal?: AbortSignal): Promise<ScriptDto> {
  return apiRequest<ScriptDto>(`/meta/scripts/${encodeURIComponent(scriptId)}`, {
    schema: ScriptDtoSchema,
    ...(signal ? { signal } : {}),
  });
}

export async function createScript(input: CreateScriptInput): Promise<ScriptDto> {
  return apiRequest<ScriptDto>("/meta/scripts", {
    method: "POST",
    body: input,
    schema: ScriptDtoSchema,
  });
}

export async function updateScript(scriptId: string, input: UpdateScriptInput): Promise<ScriptDto> {
  return apiRequest<ScriptDto>(`/meta/scripts/${encodeURIComponent(scriptId)}`, {
    method: "PATCH",
    body: input,
    schema: ScriptDtoSchema,
  });
}

export async function deleteScript(scriptId: string): Promise<void> {
  await apiRequest<unknown>(`/meta/scripts/${encodeURIComponent(scriptId)}`, {
    method: "DELETE",
  });
}

export async function listScriptVersions(
  scriptId: string,
  signal?: AbortSignal,
): Promise<ScriptVersionListResponse> {
  return apiRequest<ScriptVersionListResponse>(
    `/meta/scripts/${encodeURIComponent(scriptId)}/versions`,
    {
      schema: ScriptVersionListResponseSchema,
      ...(signal ? { signal } : {}),
    },
  );
}

export async function listScriptLogs(
  scriptId: string,
  params?: ListScriptLogsParams,
  signal?: AbortSignal,
): Promise<ScriptLogListResponse> {
  const qs = new URLSearchParams();
  if (params?.limit !== undefined) qs.set("limit", String(params.limit));
  if (params?.offset !== undefined) qs.set("offset", String(params.offset));
  if (params?.withTotal !== undefined) qs.set("withTotal", String(params.withTotal));
  const suffix = qs.toString() ? `?${qs.toString()}` : "";

  return apiRequest<ScriptLogListResponse>(
    `/meta/scripts/${encodeURIComponent(scriptId)}/logs${suffix}`,
    {
      schema: ScriptLogListResponseSchema,
      ...(signal ? { signal } : {}),
    },
  );
}

export async function dryRunScript(
  scriptId: string,
  input: DryRunScriptInput,
): Promise<DryRunScriptResult> {
  return apiRequest<DryRunScriptResult>(`/meta/scripts/${encodeURIComponent(scriptId)}/test`, {
    method: "POST",
    body: input,
    schema: DryRunScriptResultSchema,
  });
}

export async function fetchScriptTypes(
  params?: FetchScriptTypesParams,
  signal?: AbortSignal,
): Promise<ScriptTypesResponse> {
  const qs = new URLSearchParams();
  if (params?.appId) qs.set("appId", params.appId);
  if (params?.modelId) qs.set("modelId", params.modelId);
  if (params?.trigger) qs.set("trigger", params.trigger);
  const suffix = qs.toString() ? `?${qs.toString()}` : "";

  return apiRequest<ScriptTypesResponse>(`/meta/scripts/types${suffix}`, {
    schema: ScriptTypesResponseSchema,
    ...(signal ? { signal } : {}),
  });
}

const AppSecretListSchema = z.object({ data: z.array(AppSecretDtoSchema) });
const AppHttpAllowlistListSchema = z.object({ data: z.array(AppHttpAllowlistEntryDtoSchema) });

export async function listAppSecrets(appId: string, signal?: AbortSignal): Promise<AppSecretDto[]> {
  const res = await apiRequest<{ data: AppSecretDto[] }>(
    `/meta/apps/${encodeURIComponent(appId)}/secrets`,
    {
      schema: AppSecretListSchema,
      ...(signal ? { signal } : {}),
    },
  );
  return res.data;
}

export async function upsertAppSecret(
  appId: string,
  input: UpsertAppSecretInput,
): Promise<AppSecretDto> {
  return apiRequest<AppSecretDto>(`/meta/apps/${encodeURIComponent(appId)}/secrets`, {
    method: "PUT",
    body: input,
    schema: AppSecretDtoSchema,
  });
}

export async function deleteAppSecret(appId: string, name: string): Promise<void> {
  await apiRequest<unknown>(
    `/meta/apps/${encodeURIComponent(appId)}/secrets/${encodeURIComponent(name)}`,
    { method: "DELETE" },
  );
}

export async function listAppHttpAllowlist(
  appId: string,
  signal?: AbortSignal,
): Promise<AppHttpAllowlistEntryDto[]> {
  const res = await apiRequest<{ data: AppHttpAllowlistEntryDto[] }>(
    `/meta/apps/${encodeURIComponent(appId)}/http-allowlist`,
    {
      schema: AppHttpAllowlistListSchema,
      ...(signal ? { signal } : {}),
    },
  );
  return res.data;
}

export async function addAppHttpAllowlistEntry(
  appId: string,
  input: AddAppHttpAllowlistInput,
): Promise<AppHttpAllowlistEntryDto> {
  return apiRequest<AppHttpAllowlistEntryDto>(
    `/meta/apps/${encodeURIComponent(appId)}/http-allowlist`,
    {
      method: "POST",
      body: input,
      schema: AppHttpAllowlistEntryDtoSchema,
    },
  );
}

export async function deleteAppHttpAllowlistEntry(appId: string, entryId: string): Promise<void> {
  await apiRequest<unknown>(
    `/meta/apps/${encodeURIComponent(appId)}/http-allowlist/${encodeURIComponent(entryId)}`,
    { method: "DELETE" },
  );
}
