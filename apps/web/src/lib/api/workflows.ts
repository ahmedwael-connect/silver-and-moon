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

export interface ExecuteWorkflowTransitionParams {
  companyId: string | null;
  app: string;
  model: string;
  id: string;
  transitionName: string;
  confirmed?: boolean;
  ifMatch?: string;
}

export async function executeWorkflowTransition(
  params: ExecuteWorkflowTransitionParams,
): Promise<WorkflowTransitionExecuteResponse> {
  const path = `/data/${encodeURIComponent(params.app)}/${encodeURIComponent(params.model)}/${encodeURIComponent(params.id)}/transitions/${encodeURIComponent(params.transitionName)}`;
  return apiRequest<WorkflowTransitionExecuteResponse>(path, {
    method: "POST",
    companyId: params.companyId,
    ...(params.ifMatch ? { headers: { "If-Match": params.ifMatch } } : {}),
    body: params.confirmed !== undefined ? { confirmed: params.confirmed } : {},
    schema: WorkflowTransitionExecuteResponseSchema,
  });
}
