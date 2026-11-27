import {
  type ActionExecuteInput,
  type ActionExecuteResponse,
  ActionExecuteResponseSchema,
  type FieldChangeInput,
  type FieldChangeResponse,
  FieldChangeResponseSchema,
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
