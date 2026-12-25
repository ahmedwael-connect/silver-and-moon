import { z } from "zod";
import { RoleNameSchema } from "./data.js";
import { StepClassSchema } from "./rebuild.js";

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;
export const ADMIN_LIST_DEFAULT_LIMIT = 50;
export const ADMIN_LIST_MAX_LIMIT = 200;

export const AdminPageMetaSchema = z.object({
  limit: z.number().int().min(1).max(ADMIN_LIST_MAX_LIMIT),
  offset: z.number().int().min(0),
  hasMore: z.boolean(),
  total: z.number().int().min(0).optional(),
});
export type AdminPageMeta = z.infer<typeof AdminPageMetaSchema>;

export const AdminUserCompanySchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  name: z.string(),
  isDefault: z.boolean(),
});
export type AdminUserCompany = z.infer<typeof AdminUserCompanySchema>;

export const AdminUserDtoSchema = z.object({
  id: z.string().uuid(),
  email: z.string(),
  displayName: z.string(),
  isActive: z.boolean(),
  roles: z.array(z.string()),
  companies: z.array(AdminUserCompanySchema),
  lastLoginAt: z.string().nullable(),
  createdAt: z.string(),
});
export type AdminUserDto = z.infer<typeof AdminUserDtoSchema>;

export const AdminUserListResponseSchema = z.object({
  data: z.array(AdminUserDtoSchema),
  page: AdminPageMetaSchema,
});
export type AdminUserListResponse = z.infer<typeof AdminUserListResponseSchema>;

export const AdminUserDetailResponseSchema = z.object({
  data: AdminUserDtoSchema,
});
export type AdminUserDetailResponse = z.infer<typeof AdminUserDetailResponseSchema>;

export const AdminCompanyDtoSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  code: z.string(),
  isActive: z.boolean(),
  baseCurrencyCode: z.string().optional(),
  fiscalLockDate: z.string().nullable().optional(),
  createdAt: z.string(),
  memberCount: z.number().int().min(0),
});
export type AdminCompanyDto = z.infer<typeof AdminCompanyDtoSchema>;

export const AdminCompanyListResponseSchema = z.object({
  data: z.array(AdminCompanyDtoSchema),
});
export type AdminCompanyListResponse = z.infer<typeof AdminCompanyListResponseSchema>;

export const AdminCompanyDetailResponseSchema = z.object({
  data: AdminCompanyDtoSchema.omit({ memberCount: true }).extend({
    memberCount: z.number().int().min(0).optional(),
  }),
});
export type AdminCompanyDetailResponse = z.infer<typeof AdminCompanyDetailResponseSchema>;

export const CompanyMemberDtoSchema = z.object({
  userId: z.string().uuid(),
  email: z.string(),
  displayName: z.string(),
  isDefault: z.boolean(),
  isActive: z.boolean(),
});
export type CompanyMemberDto = z.infer<typeof CompanyMemberDtoSchema>;

export const CompanyMemberListResponseSchema = z.object({
  data: z.array(CompanyMemberDtoSchema),
  page: AdminPageMetaSchema,
});
export type CompanyMemberListResponse = z.infer<typeof CompanyMemberListResponseSchema>;

export const AdminCreateUserInputSchema = z.object({
  email: z.string().trim().email("Valid email is required").max(320),
  displayName: z.string().trim().min(1, "Display name is required").max(120),
  password: z.string(),
  roles: z.array(RoleNameSchema).default([]),
  companyIds: z.array(z.string().uuid("Invalid company ID")).optional(),
  defaultCompanyId: z.string().uuid("Invalid defaultCompanyId").optional(),
});
export type AdminCreateUserInput = z.input<typeof AdminCreateUserInputSchema>;

export const AdminUpdateUserInputSchema = z
  .object({
    displayName: z.string().trim().min(1).max(120).optional(),
    isActive: z.boolean().optional(),
    roles: z.array(RoleNameSchema).optional(),
  })
  .refine(
    (v) => v.displayName !== undefined || v.isActive !== undefined || v.roles !== undefined,
    "At least one field must be provided",
  );
export type AdminUpdateUserInput = z.infer<typeof AdminUpdateUserInputSchema>;

export const AdminResetPasswordInputSchema = z.object({
  newPassword: z.string(),
});
export type AdminResetPasswordInput = z.infer<typeof AdminResetPasswordInputSchema>;

export const AdminUserCompaniesResponseSchema = z.object({
  data: z.array(AdminUserCompanySchema),
});
export type AdminUserCompaniesResponse = z.infer<typeof AdminUserCompaniesResponseSchema>;

export const AdminResetPasswordResponseSchema = z.object({
  ok: z.literal(true),
});
export type AdminResetPasswordResponse = z.infer<typeof AdminResetPasswordResponseSchema>;

// M4.5b: Roles, Global Change Log & Security Log contracts

export const AdminRoleSummarySchema = z.object({
  role: z.string(),
  isBuiltIn: z.boolean(),
  userCount: z.number().int().min(0),
  modelCount: z.number().int().min(0),
});
export type AdminRoleSummary = z.infer<typeof AdminRoleSummarySchema>;

export const AdminRoleListResponseSchema = z.object({
  data: z.array(AdminRoleSummarySchema),
});
export type AdminRoleListResponse = z.infer<typeof AdminRoleListResponseSchema>;

export const ReplaceRolePermissionEntrySchema = z.object({
  modelId: z.string().min(1, "modelId is required"),
  canRead: z.boolean(),
  canCreate: z.boolean(),
  canUpdate: z.boolean(),
  canDelete: z.boolean(),
});
export type ReplaceRolePermissionEntry = z.infer<typeof ReplaceRolePermissionEntrySchema>;

export const ReplaceRolePermissionsInputSchema = z.object({
  permissions: z.array(ReplaceRolePermissionEntrySchema),
});
export type ReplaceRolePermissionsInput = z.infer<typeof ReplaceRolePermissionsInputSchema>;

export const AdminPermissionDtoSchema = z.object({
  role: z.string(),
  modelId: z.string().min(1),
  canRead: z.boolean(),
  canCreate: z.boolean(),
  canUpdate: z.boolean(),
  canDelete: z.boolean(),
});

export const ReplaceRolePermissionsResponseSchema = z.object({
  role: z.string(),
  permissions: z.array(AdminPermissionDtoSchema),
});
export type ReplaceRolePermissionsResponse = z.infer<typeof ReplaceRolePermissionsResponseSchema>;

export const GlobalChangeLogStepSchema = z.object({
  kind: z.string(),
  class: StepClassSchema,
  description: z.string(),
});
export type GlobalChangeLogStep = z.infer<typeof GlobalChangeLogStepSchema>;

export const GlobalChangeLogEntrySchema = z.object({
  id: z.string().min(1),
  appId: z.string().min(1),
  appApiName: z.string(),
  appLabel: z.string(),
  modelId: z.string().min(1),
  modelApiName: z.string(),
  modelLabel: z.string(),
  revisionFrom: z.number().int().min(0),
  revisionTo: z.number().int().min(1),
  highestClass: StepClassSchema,
  summary: z.string(),
  steps: z.array(GlobalChangeLogStepSchema),
  appliedBy: z.string().nullable(),
  appliedByName: z.string().nullable(),
  appliedAt: z.string(),
});
export type GlobalChangeLogEntry = z.infer<typeof GlobalChangeLogEntrySchema>;

export const GlobalChangeLogListResponseSchema = z.object({
  data: z.array(GlobalChangeLogEntrySchema),
  page: AdminPageMetaSchema,
});
export type GlobalChangeLogListResponse = z.infer<typeof GlobalChangeLogListResponseSchema>;

export const AUTH_EVENT_TYPES = [
  "login_ok",
  "login_failed",
  "login_locked",
  "logout",
  "logout_all",
  "password_changed",
  "password_reset",
  "user_created",
  "user_updated",
  "session_revoked",
  "sessions_revoked",
  "company_created",
  "company_updated",
  "membership_changed",
  "permissions_updated",
  "api_key_created",
  "api_key_revoked",
] as const;

export const AuthEventTypeSchema = z.enum(AUTH_EVENT_TYPES);
export type AuthEventType = z.infer<typeof AuthEventTypeSchema>;

export const AdminAuthEventDtoSchema = z.object({
  id: z.string().uuid(),
  event: AuthEventTypeSchema,
  userId: z.string().uuid().nullable(),
  email: z.string().nullable(),
  ip: z.string().nullable(),
  detail: z.record(z.string(), z.unknown()),
  createdAt: z.string(),
});
export type AdminAuthEventDto = z.infer<typeof AdminAuthEventDtoSchema>;

export const AdminAuthEventListResponseSchema = z.object({
  data: z.array(AdminAuthEventDtoSchema),
  page: AdminPageMetaSchema,
});
export type AdminAuthEventListResponse = z.infer<typeof AdminAuthEventListResponseSchema>;

// M10: Self-service account security contracts

export const UserSessionDtoSchema = z.object({
  id: z.string().min(1),
  ipAddress: z.string().nullable(),
  userAgent: z.string().nullable(),
  createdAt: z.string(),
  expiresAt: z.string(),
  isCurrent: z.boolean(),
});
export type UserSessionDto = z.infer<typeof UserSessionDtoSchema>;

export const UserSessionListResponseSchema = z.object({
  data: z.array(UserSessionDtoSchema),
});
export type UserSessionListResponse = z.infer<typeof UserSessionListResponseSchema>;

export const ChangeOwnPasswordInputSchema = z.object({
  currentPassword: z.string().min(1, "Current password is required"),
  newPassword: z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH),
});
export type ChangeOwnPasswordInput = z.infer<typeof ChangeOwnPasswordInputSchema>;
