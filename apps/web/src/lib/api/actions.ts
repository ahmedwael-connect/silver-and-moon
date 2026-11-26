import {
  type ActionExecuteInput,
  type ActionExecuteResponse,
  ActionExecuteResponseSchema,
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
