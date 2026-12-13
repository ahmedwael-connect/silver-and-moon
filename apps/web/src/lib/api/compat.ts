import {
  type AppCompatibilityReport,
  AppCompatibilityReportSchema,
  type UpdateAppCompatibilityInput,
} from "@erp/shared";
import { apiRequest } from "./client";

export async function getAppCompatibility(appId: string): Promise<AppCompatibilityReport> {
  return apiRequest(`/meta/apps/${encodeURIComponent(appId)}/compatibility`, {
    schema: AppCompatibilityReportSchema,
  });
}

export async function updateAppCompatibility(
  appId: string,
  input: UpdateAppCompatibilityInput,
): Promise<AppCompatibilityReport> {
  return apiRequest(`/meta/apps/${encodeURIComponent(appId)}/compatibility`, {
    method: "PATCH",
    body: input,
    schema: AppCompatibilityReportSchema,
  });
}
