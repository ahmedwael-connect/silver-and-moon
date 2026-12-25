import { z } from "zod";
import { ApiNameSchema } from "./metadata.js";

export const PLATFORM_VERSION = "2.4.0";

export const SUPPORTED_SDK_VERSIONS = ["1.0", "1.5", "2.0"] as const;
export type SdkVersion = (typeof SUPPORTED_SDK_VERSIONS)[number];
export const SdkVersionSchema = z.enum(SUPPORTED_SDK_VERSIONS);
export const LATEST_SDK_VERSION: SdkVersion = "2.0";

export const SMAPP_SUPPORTED_FORMAT_VERSIONS = [1, 2] as const;
export type SmappFormatVersion = (typeof SMAPP_SUPPORTED_FORMAT_VERSIONS)[number];
export const SMAPP_LATEST_FORMAT_VERSION = 2 as const;

export const ManifestMigrationStepSchema = z.object({
  id: z.string().min(1),
  fromVersion: z.number().int().min(1),
  toVersion: z.number().int().min(2),
  description: z.string().min(1),
  affectedPath: z.string().min(1).optional(),
});
export type ManifestMigrationStep = z.infer<typeof ManifestMigrationStepSchema>;

export const PackageCompatibilitySummarySchema = z.object({
  sourceFormatVersion: z.number().int().min(1),
  targetFormatVersion: z.number().int().min(1),
  effectiveSdkVersion: SdkVersionSchema,
  minPlatformVersion: z.string().nullable(),
  migrated: z.boolean(),
  appliedMigrations: z.array(ManifestMigrationStepSchema),
});
export type PackageCompatibilitySummary = z.infer<typeof PackageCompatibilitySummarySchema>;

export const CompatNoticeSeveritySchema = z.enum(["info", "warning"]);
export type CompatNoticeSeverity = z.infer<typeof CompatNoticeSeveritySchema>;

export const CompatNoticeDtoSchema = z.object({
  id: z.string().min(1),
  appId: z.string().min(1),
  scriptId: z.string().nullable(),
  scriptName: z.string().nullable(),
  code: z.string().min(1),
  message: z.string().min(1),
  severity: CompatNoticeSeveritySchema,
  hitCount: z.number().int().min(1),
  lastSeenAt: z.string(),
});
export type CompatNoticeDto = z.infer<typeof CompatNoticeDtoSchema>;

export const AppCompatibilityStatusSchema = z.enum(["native", "compat_shim", "deprecation_hints"]);
export type AppCompatibilityStatus = z.infer<typeof AppCompatibilityStatusSchema>;

export const AppCompatibilityReportSchema = z.object({
  appId: z.string().min(1),
  appApiName: ApiNameSchema,
  platformVersion: z.string().min(1),
  sdkVersion: SdkVersionSchema,
  latestSdkVersion: SdkVersionSchema,
  sourceFormatVersion: z.number().int().min(1),
  status: AppCompatibilityStatusSchema,
  appliedMigrations: z.array(ManifestMigrationStepSchema),
  notices: z.array(CompatNoticeDtoSchema),
});
export type AppCompatibilityReport = z.infer<typeof AppCompatibilityReportSchema>;

export const UpdateAppCompatibilityInputSchema = z.object({
  sdkVersion: SdkVersionSchema.optional(),
  clearNotices: z.boolean().optional(),
});
export type UpdateAppCompatibilityInput = z.infer<typeof UpdateAppCompatibilityInputSchema>;
