import {
  type UpsertWorkflowInput,
  type WorkflowDto,
  WorkflowDtoSchema,
  type WorkflowTransitionExecuteResponse,
  WorkflowTransitionExecuteResponseSchema,
} from "@erp/shared";
import { z } from "zod";
import { apiRequest } from "./client.js";

const NullableWorkflowResponseSchema = z.object({
  data: WorkflowDtoSchema.nullable(),
});

const WorkflowResponseSchema = z.object({
  data: WorkflowDtoSchema,
});

const WorkflowListResponseSchema = z.object({
  data: z.array(WorkflowDtoSchema),
});

export async function getModelWorkflow(
  modelId: string,
  signal?: AbortSignal,
): Promise<WorkflowDto | null> {
  const res = await apiRequest<{ data: WorkflowDto | null }>(
    `/meta/models/${encodeURIComponent(modelId)}/workflow`,
    {
      schema: NullableWorkflowResponseSchema,
      ...(signal ? { signal } : {}),
    },
  );
  return res.data;
}

export async function upsertModelWorkflow(
  modelId: string,
  input: UpsertWorkflowInput,
): Promise<WorkflowDto> {
  const res = await apiRequest<{ data: WorkflowDto }>(
    `/meta/models/${encodeURIComponent(modelId)}/workflow`,
    {
      method: "PUT",
      body: input,
      schema: WorkflowResponseSchema,
    },
  );
  return res.data;
}

export async function deleteModelWorkflow(modelId: string): Promise<void> {
  await apiRequest<undefined>(`/meta/models/${encodeURIComponent(modelId)}/workflow`, {
    method: "DELETE",
  });
}

// M51: Multi-track workflow APIs
export async function listWorkflows(modelId: string, signal?: AbortSignal): Promise<WorkflowDto[]> {
  const res = await apiRequest<{ data: WorkflowDto[] }>(
    `/meta/models/${encodeURIComponent(modelId)}/workflows`,
    {
      schema: WorkflowListResponseSchema,
      ...(signal ? { signal } : {}),
    },
  );
  return res.data;
}

export async function createWorkflow(
  modelId: string,
  input: UpsertWorkflowInput,
): Promise<WorkflowDto> {
  const res = await apiRequest<{ data: WorkflowDto }>(
    `/meta/models/${encodeURIComponent(modelId)}/workflows`,
    {
      method: "POST",
      body: input,
      schema: WorkflowResponseSchema,
    },
  );
  return res.data;
}

export async function updateWorkflowById(
  workflowId: string,
  input: UpsertWorkflowInput,
): Promise<WorkflowDto> {
  const res = await apiRequest<{ data: WorkflowDto }>(
    `/meta/workflows/${encodeURIComponent(workflowId)}`,
    {
      method: "PUT",
      body: input,
      schema: WorkflowResponseSchema,
    },
  );
  return res.data;
}

export async function deleteWorkflowById(workflowId: string): Promise<void> {
  await apiRequest<undefined>(`/meta/workflows/${encodeURIComponent(workflowId)}`, {
    method: "DELETE",
  });
}

export interface ExecuteWorkflowTransitionParams {
  companyId: string | null;
  app: string;
  model: string;
  id: string;
  transitionName: string;
  workflowId?: string;
  fieldApiName?: string;
  confirmed?: boolean;
  ifMatch?: string;
}

export async function executeWorkflowTransition(
  params: ExecuteWorkflowTransitionParams,
): Promise<WorkflowTransitionExecuteResponse> {
  const path = `/data/${encodeURIComponent(params.app)}/${encodeURIComponent(params.model)}/${encodeURIComponent(params.id)}/transitions/${encodeURIComponent(params.transitionName)}`;
  const body: { confirmed?: boolean; workflowId?: string; fieldApiName?: string } = {};
  if (params.confirmed !== undefined) body.confirmed = params.confirmed;
  if (params.workflowId !== undefined) body.workflowId = params.workflowId;
  if (params.fieldApiName !== undefined) body.fieldApiName = params.fieldApiName;
  return apiRequest<WorkflowTransitionExecuteResponse>(path, {
    method: "POST",
    companyId: params.companyId,
    ...(params.ifMatch ? { headers: { "If-Match": params.ifMatch } } : {}),
    body,
    schema: WorkflowTransitionExecuteResponseSchema,
  });
}
