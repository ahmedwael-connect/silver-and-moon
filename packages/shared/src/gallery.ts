import { z } from "zod";
import { SdkVersionSchema } from "./compat.js";
import { ApiNameSchema, AppIconConfigSchema } from "./metadata.js";
import { PackagePlanResponseSchema, SemverSchema } from "./packages.js";

export const GALLERY_APP_STATUSES = [
  "available",
  "installed",
  "upgrade_available",
  "uninstalled",
] as const;
export const GalleryAppStatusSchema = z.enum(GALLERY_APP_STATUSES);
export type GalleryAppStatus = z.infer<typeof GalleryAppStatusSchema>;

export const GALLERY_SOURCE_KINDS = ["manual", "smapp_file", "folder"] as const;
export const GallerySourceKindSchema = z.enum(GALLERY_SOURCE_KINDS);
export type GallerySourceKind = z.infer<typeof GallerySourceKindSchema>;

export const GalleryAppCardDtoSchema = z.object({
  apiName: ApiNameSchema,
  label: z.string(),
  description: z.string().nullable(),
  category: z.string().nullable(),
  author: z.string().nullable(),
  availableVersion: SemverSchema.nullable(),
  installedVersion: SemverSchema.nullable(),
  status: GalleryAppStatusSchema,
  sourceKind: GallerySourceKindSchema,
  sourceHash: z.string().nullable(),
  depends: z.array(ApiNameSchema),
  dependents: z.array(ApiNameSchema),
  modelCount: z.number().int().min(0),
  sdkVersion: SdkVersionSchema.nullable(),
  minPlatformVersion: SemverSchema.nullable(),
  compatible: z.boolean(),
  compatibilityReason: z.string().nullable(),
  uninstalledAt: z.string().nullable(),
  iconConfig: AppIconConfigSchema.nullable(),
});
export type GalleryAppCardDto = z.infer<typeof GalleryAppCardDtoSchema>;

export const GalleryScanErrorDtoSchema = z.object({
  path: z.string(),
  message: z.string(),
});
export type GalleryScanErrorDto = z.infer<typeof GalleryScanErrorDtoSchema>;

export const GalleryScanResponseDtoSchema = z.object({
  scannedRoots: z.array(z.string()),
  apps: z.array(GalleryAppCardDtoSchema),
  errors: z.array(GalleryScanErrorDtoSchema),
});
export type GalleryScanResponseDto = z.infer<typeof GalleryScanResponseDtoSchema>;

export const GalleryPlanRequestDtoSchema = z.object({
  allowDowngrade: z.boolean().default(false),
});
export type GalleryPlanRequestDto = z.infer<typeof GalleryPlanRequestDtoSchema>;

export const GALLERY_PLAN_ACTIONS = [
  "install",
  "upgrade",
  "reinstall",
  "already_installed",
] as const;
export const GalleryPlanActionSchema = z.enum(GALLERY_PLAN_ACTIONS);
export type GalleryPlanAction = z.infer<typeof GalleryPlanActionSchema>;

export const GalleryPlanStepDtoSchema = z.object({
  appApiName: ApiNameSchema,
  label: z.string(),
  action: GalleryPlanActionSchema,
  fromVersion: SemverSchema.nullable(),
  toVersion: SemverSchema.nullable(),
  packagePlan: PackagePlanResponseSchema.nullable(),
});
export type GalleryPlanStepDto = z.infer<typeof GalleryPlanStepDtoSchema>;

export const GalleryPlanResponseDtoSchema = z.object({
  targetAppApiName: ApiNameSchema,
  installOrder: z.array(ApiNameSchema),
  steps: z.array(GalleryPlanStepDtoSchema),
  blockers: z.array(z.string()),
});
export type GalleryPlanResponseDto = z.infer<typeof GalleryPlanResponseDtoSchema>;

export const GalleryInstallRequestDtoSchema = z.object({
  allowDowngrade: z.boolean().default(false),
  confirmDestructive: z.boolean().default(false),
});
export type GalleryInstallRequestDto = z.infer<typeof GalleryInstallRequestDtoSchema>;

export const GalleryInstallResponseDtoSchema = z.object({
  installedApps: z.array(ApiNameSchema),
  apps: z.array(GalleryAppCardDtoSchema),
});
export type GalleryInstallResponseDto = z.infer<typeof GalleryInstallResponseDtoSchema>;

export const GALLERY_UNINSTALL_MODES = ["safe", "purge"] as const;
export const GalleryUninstallModeSchema = z.enum(GALLERY_UNINSTALL_MODES);
export type GalleryUninstallMode = z.infer<typeof GalleryUninstallModeSchema>;

export const GalleryUninstallInputDtoSchema = z.object({
  mode: GalleryUninstallModeSchema,
  confirmAppName: z.string().optional(),
});
export type GalleryUninstallInputDto = z.infer<typeof GalleryUninstallInputDtoSchema>;

export const GalleryUninstallResponseDtoSchema = z.object({
  appApiName: ApiNameSchema,
  mode: GalleryUninstallModeSchema,
  uninstalledAt: z.string().nullable(),
  schemaDropped: z.boolean(),
});
export type GalleryUninstallResponseDto = z.infer<typeof GalleryUninstallResponseDtoSchema>;
