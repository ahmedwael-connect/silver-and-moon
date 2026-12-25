import { z } from "zod";
import { ApiNameSchema } from "./metadata.js";

export const MAX_CUSTOM_VIEW_SOURCE_BYTES = 200 * 1024;

export const CUSTOM_VIEW_RPC_METHODS = [
  "data.list",
  "data.get",
  "data.create",
  "data.update",
  "data.delete",
  "actions.run",
  "ui.toast",
  "ui.navigate",
] as const;

export const CustomViewRpcMethodSchema = z.enum(CUSTOM_VIEW_RPC_METHODS);
export type CustomViewRpcMethod = z.infer<typeof CustomViewRpcMethodSchema>;

export const CustomViewRpcRequestSchema = z.object({
  type: z.literal("sm:rpc:request"),
  channelId: z.string().min(1),
  requestId: z.string().min(1),
  method: CustomViewRpcMethodSchema,
  params: z.record(z.string(), z.unknown()).optional(),
});
export type CustomViewRpcRequest = z.infer<typeof CustomViewRpcRequestSchema>;

export const CustomViewRpcErrorSchema = z.object({
  code: z.string().min(1),
  message: z.string().min(1),
});
export type CustomViewRpcError = z.infer<typeof CustomViewRpcErrorSchema>;

export const CustomViewRpcResponseSchema = z.object({
  type: z.literal("sm:rpc:response"),
  channelId: z.string().min(1),
  requestId: z.string().min(1),
  ok: z.boolean(),
  result: z.unknown().optional(),
  error: CustomViewRpcErrorSchema.optional(),
});
export type CustomViewRpcResponse = z.infer<typeof CustomViewRpcResponseSchema>;

export const CustomViewRuntimeErrorMessageSchema = z.object({
  type: z.literal("sm:runtime:error"),
  channelId: z.string().min(1),
  message: z.string(),
  stack: z.string().optional(),
  source: z.string().optional(),
});
export type CustomViewRuntimeErrorMessage = z.infer<typeof CustomViewRuntimeErrorMessageSchema>;

export const CustomViewDtoSchema = z.object({
  id: z.string().min(1),
  appId: z.string().min(1),
  apiName: ApiNameSchema,
  label: z.string().min(1).max(120),
  description: z.string().nullable(),
  icon: z.string().nullable(),
  sourceHtml: z.string(),
  sourceCss: z.string(),
  sourceTs: z.string(),
  compiledJs: z.string(),
  allowedRoles: z.array(z.string()),
  fullScreen: z.boolean(),
  packageManaged: z.boolean(),
  enabled: z.boolean(),
  revision: z.number().int().min(1),
  createdBy: z.string().nullable(),
  updatedBy: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type CustomViewDto = z.infer<typeof CustomViewDtoSchema>;

export const CreateCustomViewInputSchema = z.object({
  apiName: ApiNameSchema,
  label: z.string().trim().min(1).max(120),
  description: z.string().trim().max(1000).nullable().optional(),
  icon: z.string().trim().max(80).nullable().optional(),
  sourceHtml: z.string().max(MAX_CUSTOM_VIEW_SOURCE_BYTES).default(""),
  sourceCss: z.string().max(MAX_CUSTOM_VIEW_SOURCE_BYTES).default(""),
  sourceTs: z.string().max(MAX_CUSTOM_VIEW_SOURCE_BYTES).default(""),
  allowedRoles: z.array(z.string().trim().min(1).max(80)).default([]),
  fullScreen: z.boolean().default(false),
  enabled: z.boolean().default(true),
});
export type CreateCustomViewInput = z.input<typeof CreateCustomViewInputSchema>;

export const UpdateCustomViewInputSchema = z.object({
  label: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  icon: z.string().trim().max(80).nullable().optional(),
  sourceHtml: z.string().max(MAX_CUSTOM_VIEW_SOURCE_BYTES).optional(),
  sourceCss: z.string().max(MAX_CUSTOM_VIEW_SOURCE_BYTES).optional(),
  sourceTs: z.string().max(MAX_CUSTOM_VIEW_SOURCE_BYTES).optional(),
  allowedRoles: z.array(z.string().trim().min(1).max(80)).optional(),
  fullScreen: z.boolean().optional(),
  enabled: z.boolean().optional(),
});
export type UpdateCustomViewInput = z.input<typeof UpdateCustomViewInputSchema>;

export const RuntimeCustomViewDtoSchema = z.object({
  id: z.string().min(1),
  appApiName: ApiNameSchema,
  apiName: ApiNameSchema,
  label: z.string().min(1).max(120),
  description: z.string().nullable(),
  icon: z.string().nullable(),
  sourceHtml: z.string(),
  sourceCss: z.string(),
  compiledJs: z.string(),
  fullScreen: z.boolean(),
  revision: z.number().int().min(1),
});
export type RuntimeCustomViewDto = z.infer<typeof RuntimeCustomViewDtoSchema>;

export const CatalogCustomViewSchema = z.object({
  apiName: ApiNameSchema,
  label: z.string().min(1).max(120),
  description: z.string().nullable(),
  icon: z.string().nullable(),
  fullScreen: z.boolean(),
});
export type CatalogCustomView = z.infer<typeof CatalogCustomViewSchema>;

export const SmappCustomViewSchema = z.object({
  apiName: ApiNameSchema,
  label: z.string().trim().min(1).max(120),
  description: z.string().trim().max(1000).nullable().optional(),
  icon: z.string().trim().max(80).nullable().optional(),
  sourceHtml: z.string().max(MAX_CUSTOM_VIEW_SOURCE_BYTES).default(""),
  sourceCss: z.string().max(MAX_CUSTOM_VIEW_SOURCE_BYTES).default(""),
  sourceTs: z.string().max(MAX_CUSTOM_VIEW_SOURCE_BYTES).default(""),
  allowedRoles: z.array(z.string().trim().min(1).max(80)).default([]),
  fullScreen: z.boolean().default(false),
  enabled: z.boolean().default(true),
});
export type SmappCustomView = z.infer<typeof SmappCustomViewSchema>;
