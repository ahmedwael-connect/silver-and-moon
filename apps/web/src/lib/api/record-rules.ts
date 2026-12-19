import {
  type CreateRecordRuleInput,
  type RecordRuleDto,
  RecordRuleDtoSchema,
  type RecordRuleListResponse,
  RecordRuleListResponseSchema,
  type UpdateRecordRuleInput,
} from "@erp/shared";
import { apiRequest } from "./client";

export async function listModelRecordRules(
  modelId: string,
  signal?: AbortSignal,
): Promise<RecordRuleListResponse> {
  return apiRequest<RecordRuleListResponse>(
    `/meta/models/${encodeURIComponent(modelId)}/record-rules`,
    {
      schema: RecordRuleListResponseSchema,
      ...(signal ? { signal } : {}),
    },
  );
}

export async function createModelRecordRule(
  modelId: string,
  input: CreateRecordRuleInput,
): Promise<RecordRuleDto> {
  return apiRequest<RecordRuleDto>(`/meta/models/${encodeURIComponent(modelId)}/record-rules`, {
    method: "POST",
    body: input,
    schema: RecordRuleDtoSchema,
  });
}

export async function updateRecordRule(
  ruleId: string,
  input: UpdateRecordRuleInput,
): Promise<RecordRuleDto> {
  return apiRequest<RecordRuleDto>(`/meta/record-rules/${encodeURIComponent(ruleId)}`, {
    method: "PATCH",
    body: input,
    schema: RecordRuleDtoSchema,
  });
}

export async function deleteRecordRule(ruleId: string): Promise<void> {
  await apiRequest<unknown>(`/meta/record-rules/${encodeURIComponent(ruleId)}`, {
    method: "DELETE",
  });
}
