import { z } from "zod";
import { RoleNameSchema } from "./data.js";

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
