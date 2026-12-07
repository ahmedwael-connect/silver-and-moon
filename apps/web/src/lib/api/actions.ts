import {
  type ActionDto,
  ActionDtoSchema,
  type ActionExecuteInput,
  type ActionExecuteResponse,
  ActionExecuteResponseSchema,
  type ActionListResponse,
  ActionListResponseSchema,
  type ActionPlacement,
  type CreateActionInput,
  type FieldChangeInput,
  type FieldChangeResponse,
  FieldChangeResponseSchema,
  type OnLoadInput,
  type OnLoadResponse,
  OnLoadResponseSchema,
  type UpdateActionInput,
  type WizardSubmitInput,
} from "@erp/shared";
import { apiRequest } from "./client.js";

export interface ExecuteModelActionParams {
  companyId: string | null;
  app: string;
  model: string;
  actionName: string;
  input?: ActionExecuteInput;
}

export interface ExecuteRecordActionParams extends ExecuteModelActionParams {
  id: string;
}

export async function executeModelAction(
  params: ExecuteModelActionParams,
): Promise<ActionExecuteResponse> {
  const path = `/data/${encodeURIComponent(params.app)}/${encodeURIComponent(params.model)}/actions/${encodeURIComponent(params.actionName)}`;
  return apiRequest<ActionExecuteResponse>(path, {
    method: "POST",
    companyId: params.companyId,
    body: params.input ?? {},
    schema: ActionExecuteResponseSchema,
  });
}

export async function executeRecordAction(
  params: ExecuteRecordActionParams,
): Promise<ActionExecuteResponse> {
  const path = `/data/${encodeURIComponent(params.app)}/${encodeURIComponent(params.model)}/${encodeURIComponent(params.id)}/actions/${encodeURIComponent(params.actionName)}`;
  return apiRequest<ActionExecuteResponse>(path, {
    method: "POST",
    companyId: params.companyId,
    body: params.input ?? {},
    schema: ActionExecuteResponseSchema,
  });
}

export interface SubmitWizardParams {
  companyId: string | null;
  app: string;
  wizardName: string;
  input: WizardSubmitInput;
}

export async function submitWizard(params: SubmitWizardParams): Promise<ActionExecuteResponse> {
  const path = `/data/${encodeURIComponent(params.app)}/wizards/${encodeURIComponent(params.wizardName)}/submit`;
  return apiRequest<ActionExecuteResponse>(path, {
    method: "POST",
    companyId: params.companyId,
    body: params.input,
    schema: ActionExecuteResponseSchema,
  });
}

export interface TriggerFieldChangeParams {
  companyId: string | null;
  app: string;
  model: string;
  input: FieldChangeInput;
}

export async function triggerFieldChange(
  params: TriggerFieldChangeParams,
): Promise<FieldChangeResponse> {
  const path = `/data/${encodeURIComponent(params.app)}/${encodeURIComponent(params.model)}/field-change`;
  return apiRequest<FieldChangeResponse>(path, {
    method: "POST",
    companyId: params.companyId,
    body: params.input,
    schema: FieldChangeResponseSchema,
  });
}

export interface TriggerOnLoadParams {
  companyId: string | null;
  app: string;
  model: string;
  input: OnLoadInput;
}

export async function triggerOnLoad(params: TriggerOnLoadParams): Promise<OnLoadResponse> {
  const path = `/data/${encodeURIComponent(params.app)}/${encodeURIComponent(params.model)}/on-load`;
  return apiRequest<OnLoadResponse>(path, {
    method: "POST",
    companyId: params.companyId,
    body: params.input,
    schema: OnLoadResponseSchema,
  });
}

export interface ListActionsParams {
  modelId?: string;
  placement?: ActionPlacement;
  enabled?: boolean;
  limit?: number;
  offset?: number;
  withTotal?: boolean;
}

export async function listActions(
  params?: ListActionsParams,
  signal?: AbortSignal,
): Promise<ActionListResponse> {
  const qs = new URLSearchParams();
  if (params?.modelId) qs.set("modelId", params.modelId);
  if (params?.placement) qs.set("placement", params.placement);
  if (params?.enabled !== undefined) qs.set("enabled", String(params.enabled));
  if (params?.limit !== undefined) qs.set("limit", String(params.limit));
  if (params?.offset !== undefined) qs.set("offset", String(params.offset));
  if (params?.withTotal !== undefined) qs.set("withTotal", String(params.withTotal));
  const suffix = qs.toString() ? `?${qs.toString()}` : "";

  return apiRequest<ActionListResponse>(`/meta/actions${suffix}`, {
    schema: ActionListResponseSchema,
    ...(signal ? { signal } : {}),
  });
}

export async function getAction(actionId: string, signal?: AbortSignal): Promise<ActionDto> {
  return apiRequest<ActionDto>(`/meta/actions/${encodeURIComponent(actionId)}`, {
    schema: ActionDtoSchema,
    ...(signal ? { signal } : {}),
  });
}

export async function createAction(input: CreateActionInput): Promise<ActionDto> {
  return apiRequest<ActionDto>("/meta/actions", {
    method: "POST",
    body: input,
    schema: ActionDtoSchema,
  });
}

export async function updateAction(actionId: string, input: UpdateActionInput): Promise<ActionDto> {
  return apiRequest<ActionDto>(`/meta/actions/${encodeURIComponent(actionId)}`, {
    method: "PATCH",
    body: input,
    schema: ActionDtoSchema,
  });
}

export async function deleteAction(actionId: string): Promise<void> {
  await apiRequest<unknown>(`/meta/actions/${encodeURIComponent(actionId)}`, {
    method: "DELETE",
  });
}
