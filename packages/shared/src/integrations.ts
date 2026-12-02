import { z } from "zod";
import { ApiNameSchema } from "./metadata.js";

export const API_KEY_SCOPES = ["read", "write"] as const;
export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];
export const ApiKeyScopeSchema = z.enum(API_KEY_SCOPES);

export const WEBHOOK_EVENTS = [
  "record.created",
  "record.updated",
  "record.deleted",
  "record.archived",
  "record.restored",
  "workflow.transitioned",
] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];
export const WebhookEventSchema = z.enum(WEBHOOK_EVENTS);

export const ApiKeyDtoSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
  userEmail: z.string().optional(),
  userDisplayName: z.string().optional(),
  name: z.string(),
  keyPrefix: z.string(),
  scopes: z.array(ApiKeyScopeSchema),
  expiresAt: z.string().nullable(),
  revokedAt: z.string().nullable(),
  lastUsedAt: z.string().nullable(),
  createdBy: z.string().nullable(),
  createdAt: z.string(),
});
export type ApiKeyDto = z.infer<typeof ApiKeyDtoSchema>;

export const CreateApiKeyInputSchema = z.object({
  userId: z.string().uuid(),
  name: z.string().trim().min(1).max(120),
  scopes: z.array(ApiKeyScopeSchema).min(1).default(["read", "write"]),
  expiresAt: z.string().datetime({ offset: true }).nullable().optional(),
});
export type CreateApiKeyInput = z.input<typeof CreateApiKeyInputSchema>;
export type ParsedCreateApiKeyInput = z.infer<typeof CreateApiKeyInputSchema>;

export const CreateApiKeyResponseSchema = z.object({
  apiKey: ApiKeyDtoSchema,
  plainKey: z.string(),
});
export type CreateApiKeyResponse = z.infer<typeof CreateApiKeyResponseSchema>;

export const ApiKeyListResponseSchema = z.object({
  data: z.array(ApiKeyDtoSchema),
});
export type ApiKeyListResponse = z.infer<typeof ApiKeyListResponseSchema>;

export const WebhookDtoSchema = z.object({
  id: z.string().min(1),
  appId: z.string().nullable(),
  modelId: z.string().nullable(),
  name: z.string(),
  label: z.string(),
  url: z.string(),
  events: z.array(WebhookEventSchema),
  enabled: z.boolean(),
  revision: z.number().int().min(1),
  createdBy: z.string().nullable(),
  updatedBy: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type WebhookDto = z.infer<typeof WebhookDtoSchema>;

export const CreateWebhookInputSchema = z.object({
  appId: z.string().min(1).nullable().optional(),
  modelId: z.string().min(1).nullable().optional(),
  name: ApiNameSchema,
  label: z.string().trim().min(1).max(120),
  url: z.string().trim().url().max(2048),
  events: z.array(WebhookEventSchema).min(1),
  enabled: z.boolean().default(true),
});
export type CreateWebhookInput = z.input<typeof CreateWebhookInputSchema>;
export type ParsedCreateWebhookInput = z.infer<typeof CreateWebhookInputSchema>;

export const CreateWebhookResponseSchema = z.object({
  webhook: WebhookDtoSchema,
  signingSecret: z.string(),
});
export type CreateWebhookResponse = z.infer<typeof CreateWebhookResponseSchema>;

export const UpdateWebhookInputSchema = z.object({
  appId: z.string().min(1).nullable().optional(),
  modelId: z.string().min(1).nullable().optional(),
  label: z.string().trim().min(1).max(120).optional(),
  url: z.string().trim().url().max(2048).optional(),
  events: z.array(WebhookEventSchema).min(1).optional(),
  enabled: z.boolean().optional(),
  baseRevision: z.number().int().min(1),
});
export type UpdateWebhookInput = z.infer<typeof UpdateWebhookInputSchema>;

export const RotateWebhookSecretResponseSchema = z.object({
  webhook: WebhookDtoSchema,
  signingSecret: z.string(),
});
export type RotateWebhookSecretResponse = z.infer<typeof RotateWebhookSecretResponseSchema>;

export const WebhookListResponseSchema = z.object({
  data: z.array(WebhookDtoSchema),
});
export type WebhookListResponse = z.infer<typeof WebhookListResponseSchema>;
