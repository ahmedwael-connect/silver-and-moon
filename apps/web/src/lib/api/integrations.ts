import {
  type ApiKeyDto,
  ApiKeyDtoSchema,
  ApiKeyListResponseSchema,
  type CreateApiKeyInput,
  type CreateApiKeyResponse,
  CreateApiKeyResponseSchema,
  type CreateWebhookInput,
  type CreateWebhookResponse,
  CreateWebhookResponseSchema,
  type RotateWebhookSecretResponse,
  RotateWebhookSecretResponseSchema,
  type UpdateWebhookInput,
  type WebhookDto,
  WebhookDtoSchema,
  WebhookListResponseSchema,
} from "@erp/shared";
import { z } from "zod";
import { apiRequest } from "./client";

const RevokeApiKeyResponseSchema = z.object({
  apiKey: ApiKeyDtoSchema,
});

const UpdateWebhookResponseSchema = z.object({
  webhook: WebhookDtoSchema,
});

const TestWebhookResponseSchema = z.object({
  jobId: z.string(),
});

const OpenApiSpecSchema = z.record(z.string(), z.unknown());

export async function listApiKeys(): Promise<ApiKeyDto[]> {
  const res = await apiRequest("/admin/api-keys", {
    schema: ApiKeyListResponseSchema,
  });
  return res.data;
}

export async function createApiKey(input: CreateApiKeyInput): Promise<CreateApiKeyResponse> {
  return apiRequest("/admin/api-keys", {
    method: "POST",
    body: input,
    schema: CreateApiKeyResponseSchema,
  });
}

export async function revokeApiKey(keyId: string): Promise<ApiKeyDto> {
  const res = await apiRequest(`/admin/api-keys/${encodeURIComponent(keyId)}/revoke`, {
    method: "POST",
    body: {},
    schema: RevokeApiKeyResponseSchema,
  });
  return res.apiKey;
}

export async function listWebhooks(): Promise<WebhookDto[]> {
  const res = await apiRequest("/admin/webhooks", {
    schema: WebhookListResponseSchema,
  });
  return res.data;
}

export async function createWebhook(input: CreateWebhookInput): Promise<CreateWebhookResponse> {
  return apiRequest("/admin/webhooks", {
    method: "POST",
    body: input,
    schema: CreateWebhookResponseSchema,
  });
}

export async function updateWebhook(
  webhookId: string,
  input: UpdateWebhookInput,
): Promise<WebhookDto> {
  const res = await apiRequest(`/admin/webhooks/${encodeURIComponent(webhookId)}`, {
    method: "PATCH",
    body: input,
    schema: UpdateWebhookResponseSchema,
  });
  return res.webhook;
}

export async function deleteWebhook(webhookId: string): Promise<void> {
  await apiRequest(`/admin/webhooks/${encodeURIComponent(webhookId)}`, {
    method: "DELETE",
  });
}

export async function rotateWebhookSecret(webhookId: string): Promise<RotateWebhookSecretResponse> {
  return apiRequest(`/admin/webhooks/${encodeURIComponent(webhookId)}/rotate-secret`, {
    method: "POST",
    body: {},
    schema: RotateWebhookSecretResponseSchema,
  });
}

export async function testWebhook(webhookId: string): Promise<{ jobId: string }> {
  return apiRequest(`/admin/webhooks/${encodeURIComponent(webhookId)}/test`, {
    method: "POST",
    body: {},
    schema: TestWebhookResponseSchema,
  });
}

export async function fetchMetaOpenApiSpec(): Promise<Record<string, unknown>> {
  return apiRequest("/meta/openapi.json", {
    schema: OpenApiSpecSchema,
  });
}
