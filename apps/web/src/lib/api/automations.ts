import {
  type AutomationDto,
  AutomationDtoSchema,
  type AutomationRunDto,
  AutomationRunDtoSchema,
  type CreateAutomationInput,
  type DryRunAutomationResponse,
  DryRunAutomationResponseSchema,
  type UpdateAutomationInput,
} from "@erp/shared";
import { z } from "zod";
import { apiRequest } from "./client";

const AutomationListResponseSchema = z.object({
  items: z.array(AutomationDtoSchema),
});

const AutomationRunListResponseSchema = z.object({
  items: z.array(AutomationRunDtoSchema),
});

export async function listAutomations(
  modelId?: string,
  signal?: AbortSignal,
): Promise<AutomationDto[]> {
  const qs = modelId ? `?modelId=${encodeURIComponent(modelId)}` : "";
  const result = await apiRequest<{ items: AutomationDto[] }>(`/meta/automations${qs}`, {
    schema: AutomationListResponseSchema,
    ...(signal ? { signal } : {}),
  });
  return result.items;
}

export async function createAutomation(input: CreateAutomationInput): Promise<AutomationDto> {
  return apiRequest<AutomationDto>("/meta/automations", {
    method: "POST",
    body: input,
    schema: AutomationDtoSchema,
  });
}

export async function updateAutomation(
  automationId: string,
  input: UpdateAutomationInput,
): Promise<AutomationDto> {
  return apiRequest<AutomationDto>(`/meta/automations/${encodeURIComponent(automationId)}`, {
    method: "PATCH",
    body: input,
    schema: AutomationDtoSchema,
  });
}

export async function deleteAutomation(automationId: string): Promise<void> {
  await apiRequest(`/meta/automations/${encodeURIComponent(automationId)}`, {
    method: "DELETE",
  });
}

export async function dryRunAutomation(
  automationId: string,
  recordId: string,
  companyId?: string | null,
): Promise<DryRunAutomationResponse> {
  return apiRequest<DryRunAutomationResponse>(
    `/meta/automations/${encodeURIComponent(automationId)}/dry-run`,
    {
      method: "POST",
      body: { recordId },
      ...(companyId !== undefined ? { companyId } : {}),
      schema: DryRunAutomationResponseSchema,
    },
  );
}

export async function listAutomationRuns(
  automationId: string,
  signal?: AbortSignal,
): Promise<AutomationRunDto[]> {
  const result = await apiRequest<{ items: AutomationRunDto[] }>(
    `/meta/automations/${encodeURIComponent(automationId)}/runs`,
    {
      schema: AutomationRunListResponseSchema,
      ...(signal ? { signal } : {}),
    },
  );
  return result.items;
}
