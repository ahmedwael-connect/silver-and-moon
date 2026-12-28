import {
  type CreateModelExtensionInput,
  type ModelExtensionDto,
  ModelExtensionDtoSchema,
  type UpdateModelExtensionInput,
} from "@erp/shared";
import { z } from "zod";
import { apiRequest } from "./client";

const ListAppExtensionsResponseSchema = z.object({
  extensions: z.array(ModelExtensionDtoSchema),
});

const DeleteAppExtensionResponseSchema = z.object({
  deleted: z.literal(true),
  archivedFieldIds: z.array(z.string()),
  targetModelId: z.string(),
});

export type DeleteModelExtensionResult = z.infer<typeof DeleteAppExtensionResponseSchema>;

export async function listAppExtensions(
  appId: string,
  signal?: AbortSignal,
): Promise<ModelExtensionDto[]> {
  const res = await apiRequest(`/meta/apps/${encodeURIComponent(appId)}/extensions`, {
    schema: ListAppExtensionsResponseSchema,
    ...(signal ? { signal } : {}),
  });
  return res.extensions;
}

export async function createAppExtension(
  appId: string,
  input: CreateModelExtensionInput,
): Promise<ModelExtensionDto> {
  return apiRequest(`/meta/apps/${encodeURIComponent(appId)}/extensions`, {
    method: "POST",
    body: input,
    schema: ModelExtensionDtoSchema,
  });
}

export async function updateAppExtension(
  appId: string,
  extensionId: string,
  input: UpdateModelExtensionInput,
): Promise<ModelExtensionDto> {
  return apiRequest(
    `/meta/apps/${encodeURIComponent(appId)}/extensions/${encodeURIComponent(extensionId)}`,
    {
      method: "PATCH",
      body: input,
      schema: ModelExtensionDtoSchema,
    },
  );
}

export async function deleteAppExtension(
  appId: string,
  extensionId: string,
): Promise<DeleteModelExtensionResult> {
  return apiRequest(
    `/meta/apps/${encodeURIComponent(appId)}/extensions/${encodeURIComponent(extensionId)}`,
    {
      method: "DELETE",
      schema: DeleteAppExtensionResponseSchema,
    },
  );
}
