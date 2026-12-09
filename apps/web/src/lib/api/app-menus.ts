import {
  type AppMenuNodeDto,
  AppMenuNodeDtoSchema,
  type AppMenuTreeNodeDto,
  AppMenuTreeNodeDtoSchema,
  type ReplaceAppMenusInput,
} from "@erp/shared";
import { z } from "zod";
import { apiRequest } from "./client.js";

const AppMenusResponseSchema = z.object({
  appId: z.string(),
  nodes: z.array(AppMenuNodeDtoSchema),
  tree: z.array(AppMenuTreeNodeDtoSchema),
});

export interface AppMenusResponse {
  appId: string;
  nodes: AppMenuNodeDto[];
  tree: AppMenuTreeNodeDto[];
}

export async function fetchAppMenus(
  appId: string,
  signal?: AbortSignal,
): Promise<AppMenusResponse> {
  return apiRequest(`/meta/apps/${encodeURIComponent(appId)}/menus`, {
    schema: AppMenusResponseSchema,
    ...(signal ? { signal } : {}),
  });
}

export async function replaceAppMenus(
  appId: string,
  input: ReplaceAppMenusInput,
): Promise<AppMenusResponse> {
  return apiRequest(`/meta/apps/${encodeURIComponent(appId)}/menus`, {
    method: "PUT",
    body: input,
    schema: AppMenusResponseSchema,
  });
}
