import {
  type AppLicenseDto,
  AppLicenseDtoSchema,
  type AppLicenseListResponse,
  AppLicenseListResponseSchema,
  type ExportPackageInput,
  type ExportPackageResponse,
  ExportPackageResponseSchema,
  type PackageApplyInput,
  type PackageApplyResponse,
  PackageApplyResponseSchema,
  type PackageHistoryResponse,
  PackageHistoryResponseSchema,
  type PackageInstallRecord,
  type PackagePlanInput,
  type PackagePlanResponse,
  PackagePlanResponseSchema,
  type SmappPackage,
  SmappPackageSchema,
  type StarterAppListResponse,
  StarterAppListResponseSchema,
  type StarterAppSummary,
  type UpsertAppLicenseInput,
} from "@erp/shared";
import { apiRequest } from "./client";

export async function exportAppPackage(
  appId: string,
  input: ExportPackageInput,
): Promise<ExportPackageResponse> {
  return apiRequest(`/meta/apps/${encodeURIComponent(appId)}/export`, {
    method: "POST",
    body: input,
    schema: ExportPackageResponseSchema,
  });
}

export async function planAppPackage(input: PackagePlanInput): Promise<PackagePlanResponse> {
  return apiRequest("/meta/packages/plan", {
    method: "POST",
    body: input,
    schema: PackagePlanResponseSchema,
  });
}

export async function applyAppPackage(input: PackageApplyInput): Promise<PackageApplyResponse> {
  return apiRequest("/meta/packages/apply", {
    method: "POST",
    body: input,
    schema: PackageApplyResponseSchema,
  });
}

export async function listPackageHistory(appId?: string): Promise<PackageInstallRecord[]> {
  const qs = appId ? `?appId=${encodeURIComponent(appId)}` : "";
  const res: PackageHistoryResponse = await apiRequest(`/meta/packages/history${qs}`, {
    schema: PackageHistoryResponseSchema,
  });
  return res.data;
}

export async function listAppLicenses(): Promise<AppLicenseDto[]> {
  const res: AppLicenseListResponse = await apiRequest("/meta/packages/licenses", {
    schema: AppLicenseListResponseSchema,
  });
  return res.data;
}

export async function upsertAppLicense(
  appId: string,
  input: UpsertAppLicenseInput,
): Promise<AppLicenseDto> {
  return apiRequest(`/meta/apps/${encodeURIComponent(appId)}/license`, {
    method: "PUT",
    body: input,
    schema: AppLicenseDtoSchema,
  });
}

export async function deleteAppLicense(appId: string): Promise<void> {
  await apiRequest(`/meta/apps/${encodeURIComponent(appId)}/license`, {
    method: "DELETE",
  });
}

export async function listStarterApps(): Promise<StarterAppSummary[]> {
  const res: StarterAppListResponse = await apiRequest("/meta/packages/starter-apps", {
    schema: StarterAppListResponseSchema,
  });
  return res.data;
}

export async function getStarterAppPackage(apiName: string): Promise<SmappPackage> {
  return apiRequest(`/meta/packages/starter-apps/${encodeURIComponent(apiName)}`, {
    schema: SmappPackageSchema,
  });
}
