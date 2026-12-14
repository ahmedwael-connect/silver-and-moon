import {
  type GalleryInstallRequestDto,
  type GalleryInstallResponseDto,
  GalleryInstallResponseDtoSchema,
  type GalleryPlanRequestDto,
  type GalleryPlanResponseDto,
  GalleryPlanResponseDtoSchema,
  type GalleryScanResponseDto,
  GalleryScanResponseDtoSchema,
  type GalleryUninstallInputDto,
  type GalleryUninstallResponseDto,
  GalleryUninstallResponseDtoSchema,
} from "@erp/shared";
import { apiRequest } from "./client";

export async function getGalleryApps(): Promise<GalleryScanResponseDto> {
  return apiRequest("/meta/gallery", {
    schema: GalleryScanResponseDtoSchema,
  });
}

export async function scanGalleryApps(): Promise<GalleryScanResponseDto> {
  return apiRequest("/meta/gallery/scan", {
    method: "POST",
    body: {},
    schema: GalleryScanResponseDtoSchema,
  });
}

export async function planGalleryInstall(
  appApiName: string,
  input: Partial<GalleryPlanRequestDto> = {},
): Promise<GalleryPlanResponseDto> {
  return apiRequest(`/meta/gallery/${encodeURIComponent(appApiName)}/plan`, {
    method: "POST",
    body: input,
    schema: GalleryPlanResponseDtoSchema,
  });
}

export async function installGalleryApp(
  appApiName: string,
  input: Partial<GalleryInstallRequestDto> = {},
): Promise<GalleryInstallResponseDto> {
  return apiRequest(`/meta/gallery/${encodeURIComponent(appApiName)}/install`, {
    method: "POST",
    body: input,
    schema: GalleryInstallResponseDtoSchema,
  });
}

export async function uninstallGalleryApp(
  appApiName: string,
  input: GalleryUninstallInputDto,
): Promise<GalleryUninstallResponseDto> {
  return apiRequest(`/meta/gallery/${encodeURIComponent(appApiName)}/uninstall`, {
    method: "POST",
    body: input,
    schema: GalleryUninstallResponseDtoSchema,
  });
}
