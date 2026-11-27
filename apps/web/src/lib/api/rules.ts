import {
  type CreateRuleInput,
  type RuleDto,
  RuleDtoSchema,
  type RuleKind,
  type RuleListResponse,
  RuleListResponseSchema,
  type UpdateRuleInput,
} from "@erp/shared";
import { apiRequest } from "./client";

export interface ListRulesParams {
  modelId?: string;
  kind?: RuleKind;
  enabled?: boolean;
  limit?: number;
  offset?: number;
  withTotal?: boolean;
}

export async function listRules(
  params?: ListRulesParams,
  signal?: AbortSignal,
): Promise<RuleListResponse> {
  const qs = new URLSearchParams();
  if (params?.modelId) qs.set("modelId", params.modelId);
  if (params?.kind) qs.set("kind", params.kind);
  if (params?.enabled !== undefined) qs.set("enabled", String(params.enabled));
  if (params?.limit !== undefined) qs.set("limit", String(params.limit));
  if (params?.offset !== undefined) qs.set("offset", String(params.offset));
  if (params?.withTotal !== undefined) qs.set("withTotal", String(params.withTotal));
  const suffix = qs.toString() ? `?${qs.toString()}` : "";

  return apiRequest<RuleListResponse>(`/meta/rules${suffix}`, {
    schema: RuleListResponseSchema,
    ...(signal ? { signal } : {}),
  });
}

export async function getRule(ruleId: string, signal?: AbortSignal): Promise<RuleDto> {
  return apiRequest<RuleDto>(`/meta/rules/${encodeURIComponent(ruleId)}`, {
    schema: RuleDtoSchema,
    ...(signal ? { signal } : {}),
  });
}

export async function createRule(input: CreateRuleInput): Promise<RuleDto> {
  return apiRequest<RuleDto>("/meta/rules", {
    method: "POST",
    body: input,
    schema: RuleDtoSchema,
  });
}

export async function updateRule(ruleId: string, input: UpdateRuleInput): Promise<RuleDto> {
  return apiRequest<RuleDto>(`/meta/rules/${encodeURIComponent(ruleId)}`, {
    method: "PATCH",
    body: input,
    schema: RuleDtoSchema,
  });
}

export async function deleteRule(ruleId: string): Promise<void> {
  await apiRequest<unknown>(`/meta/rules/${encodeURIComponent(ruleId)}`, {
    method: "DELETE",
  });
}
