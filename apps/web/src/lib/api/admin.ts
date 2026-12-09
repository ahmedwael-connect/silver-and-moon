import {
  type AdminAuthEventListResponse,
  AdminAuthEventListResponseSchema,
  type AdminCompanyDetailResponse,
  AdminCompanyDetailResponseSchema,
  type AdminCompanyDto,
  AdminCompanyListResponseSchema,
  type AdminCreateUserInput,
  type AdminResetPasswordInput,
  AdminResetPasswordResponseSchema,
  type AdminRoleListResponse,
  AdminRoleListResponseSchema,
  type AdminRoleSummary,
  type AdminUpdateUserInput,
  type AdminUserCompany,
  AdminUserCompaniesResponseSchema,
  type AdminUserDetailResponse,
  AdminUserDetailResponseSchema,
  type AdminUserDto,
  type AdminUserListResponse,
  AdminUserListResponseSchema,
  type AuthEventType,
  type CompanyMemberListResponse,
  CompanyMemberListResponseSchema,
  type CreateCompanyInput,
  type GlobalChangeLogListResponse,
  GlobalChangeLogListResponseSchema,
  type PermissionDto,
  type ReplaceRolePermissionsInput,
  type ReplaceRolePermissionsResponse,
  ReplaceRolePermissionsResponseSchema,
  type RoleCapabilitiesDto,
  RoleCapabilitiesDtoSchema,
  type SetUserCompaniesInput,
  type StepClass,
  type UpdateCompanyInput,
} from "@erp/shared";
import { z } from "zod";
import { apiRequest } from "./client";

const AdminUserMutationResponseSchema = z.object({
  data: z.object({
    id: z.string().uuid(),
    email: z.string(),
    displayName: z.string(),
    isActive: z.boolean(),
    roles: z.array(z.string()),
    createdAt: z.string(),
    updatedAt: z.string(),
    lastLoginAt: z.string().nullable(),
  }),
});
export type AdminUserMutationResult = z.infer<typeof AdminUserMutationResponseSchema>["data"];

export interface FetchAdminUsersParams {
  q?: string;
  isActive?: boolean;
  limit?: number;
  offset?: number;
  withTotal?: boolean;
}

export async function fetchAdminUsers(
  params: FetchAdminUsersParams = {},
  signal?: AbortSignal,
): Promise<AdminUserListResponse> {
  const qs = new URLSearchParams();
  if (params.q !== undefined && params.q.length > 0) qs.set("q", params.q);
  if (params.isActive !== undefined) qs.set("isActive", String(params.isActive));
  if (params.limit !== undefined) qs.set("limit", String(params.limit));
  if (params.offset !== undefined) qs.set("offset", String(params.offset));
  if (params.withTotal) qs.set("withTotal", "true");
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return apiRequest<AdminUserListResponse>(`/admin/users${suffix}`, {
    schema: AdminUserListResponseSchema,
    ...(signal ? { signal } : {}),
  });
}

export async function fetchAdminUser(userId: string, signal?: AbortSignal): Promise<AdminUserDto> {
  const res = await apiRequest<AdminUserDetailResponse>(
    `/admin/users/${encodeURIComponent(userId)}`,
    {
      schema: AdminUserDetailResponseSchema,
      ...(signal ? { signal } : {}),
    },
  );
  return res.data;
}

export async function createAdminUser(
  input: AdminCreateUserInput,
): Promise<AdminUserMutationResult> {
  const res = await apiRequest("/admin/users", {
    method: "POST",
    body: input,
    schema: AdminUserMutationResponseSchema,
  });
  return res.data;
}

export async function updateAdminUser(
  userId: string,
  input: AdminUpdateUserInput,
): Promise<AdminUserMutationResult> {
  const res = await apiRequest(`/admin/users/${encodeURIComponent(userId)}`, {
    method: "PATCH",
    body: input,
    schema: AdminUserMutationResponseSchema,
  });
  return res.data;
}

export async function resetAdminUserPassword(
  userId: string,
  input: AdminResetPasswordInput,
): Promise<{ ok: true }> {
  return apiRequest(`/admin/users/${encodeURIComponent(userId)}/reset-password`, {
    method: "POST",
    body: input,
    schema: AdminResetPasswordResponseSchema,
  });
}

export async function setAdminUserCompanies(
  userId: string,
  input: SetUserCompaniesInput,
): Promise<AdminUserCompany[]> {
  const res = await apiRequest(`/admin/users/${encodeURIComponent(userId)}/companies`, {
    method: "PUT",
    body: input,
    schema: AdminUserCompaniesResponseSchema,
  });
  return res.data;
}

export async function fetchAdminCompanies(signal?: AbortSignal): Promise<AdminCompanyDto[]> {
  const res = await apiRequest("/admin/companies", {
    schema: AdminCompanyListResponseSchema,
    ...(signal ? { signal } : {}),
  });
  return res.data;
}

export async function createAdminCompany(
  input: CreateCompanyInput,
): Promise<AdminCompanyDetailResponse["data"]> {
  const res = await apiRequest<AdminCompanyDetailResponse>("/admin/companies", {
    method: "POST",
    body: input,
    schema: AdminCompanyDetailResponseSchema,
  });
  return res.data;
}

export async function updateAdminCompany(
  companyId: string,
  input: UpdateCompanyInput,
): Promise<AdminCompanyDetailResponse["data"]> {
  const res = await apiRequest<AdminCompanyDetailResponse>(
    `/admin/companies/${encodeURIComponent(companyId)}`,
    {
      method: "PATCH",
      body: input,
      schema: AdminCompanyDetailResponseSchema,
    },
  );
  return res.data;
}

export interface FetchCompanyMembersParams {
  limit?: number;
  offset?: number;
  withTotal?: boolean;
}

export async function fetchCompanyMembers(
  companyId: string,
  params: FetchCompanyMembersParams = {},
  signal?: AbortSignal,
): Promise<CompanyMemberListResponse> {
  const qs = new URLSearchParams();
  if (params.limit !== undefined) qs.set("limit", String(params.limit));
  if (params.offset !== undefined) qs.set("offset", String(params.offset));
  if (params.withTotal) qs.set("withTotal", "true");
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return apiRequest<CompanyMemberListResponse>(
    `/admin/companies/${encodeURIComponent(companyId)}/members${suffix}`,
    {
      schema: CompanyMemberListResponseSchema,
      ...(signal ? { signal } : {}),
    },
  );
}

const PermissionsListSchema = z.array(
  z.object({
    role: z.string(),
    modelId: z.string(),
    canRead: z.boolean(),
    canCreate: z.boolean(),
    canUpdate: z.boolean(),
    canDelete: z.boolean(),
    updatedAt: z.string().optional(),
  }),
);

export async function fetchMetaPermissions(signal?: AbortSignal): Promise<PermissionDto[]> {
  return apiRequest<PermissionDto[]>("/meta/permissions", {
    schema: PermissionsListSchema,
    ...(signal ? { signal } : {}),
  });
}

export async function listAdminRoles(signal?: AbortSignal): Promise<AdminRoleSummary[]> {
  const res = await apiRequest<AdminRoleListResponse>("/admin/roles", {
    schema: AdminRoleListResponseSchema,
    ...(signal ? { signal } : {}),
  });
  return res.data;
}

export async function replaceRolePermissions(
  role: string,
  input: ReplaceRolePermissionsInput,
): Promise<ReplaceRolePermissionsResponse> {
  return apiRequest<ReplaceRolePermissionsResponse>(
    `/admin/roles/${encodeURIComponent(role)}/permissions`,
    {
      method: "PUT",
      body: input,
      schema: ReplaceRolePermissionsResponseSchema,
    },
  );
}

const RoleCapabilitiesListResponseSchema = z.object({
  data: z.array(RoleCapabilitiesDtoSchema),
});

const RoleCapabilitiesUpdateResponseSchema = z.object({
  data: RoleCapabilitiesDtoSchema,
});

export async function listRoleCapabilities(signal?: AbortSignal): Promise<RoleCapabilitiesDto[]> {
  const res = await apiRequest("/admin/roles/capabilities", {
    schema: RoleCapabilitiesListResponseSchema,
    ...(signal ? { signal } : {}),
  });
  return res.data;
}

export async function updateRoleCapabilities(
  role: string,
  canUseDevMode: boolean,
): Promise<RoleCapabilitiesDto> {
  const res = await apiRequest(`/admin/roles/${encodeURIComponent(role)}/capabilities`, {
    method: "PUT",
    body: { canUseDevMode },
    schema: RoleCapabilitiesUpdateResponseSchema,
  });
  return res.data;
}

export interface ListGlobalChangeLogParams {
  appId?: string;
  modelId?: string;
  highestClass?: StepClass;
  limit?: number;
  offset?: number;
  withTotal?: boolean;
}

export async function listGlobalChangeLog(
  params: ListGlobalChangeLogParams = {},
  signal?: AbortSignal,
): Promise<GlobalChangeLogListResponse> {
  const qs = new URLSearchParams();
  if (params.appId) qs.set("appId", params.appId);
  if (params.modelId) qs.set("modelId", params.modelId);
  if (params.highestClass) qs.set("highestClass", params.highestClass);
  if (params.limit !== undefined) qs.set("limit", String(params.limit));
  if (params.offset !== undefined) qs.set("offset", String(params.offset));
  if (params.withTotal) qs.set("withTotal", "true");
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return apiRequest<GlobalChangeLogListResponse>(`/admin/change-log${suffix}`, {
    schema: GlobalChangeLogListResponseSchema,
    ...(signal ? { signal } : {}),
  });
}

export interface ListAuthEventsParams {
  event?: AuthEventType;
  email?: string;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
  withTotal?: boolean;
}

export async function listAuthEvents(
  params: ListAuthEventsParams = {},
  signal?: AbortSignal,
): Promise<AdminAuthEventListResponse> {
  const qs = new URLSearchParams();
  if (params.event) qs.set("event", params.event);
  if (params.email) qs.set("email", params.email);
  if (params.from) qs.set("from", params.from);
  if (params.to) qs.set("to", params.to);
  if (params.limit !== undefined) qs.set("limit", String(params.limit));
  if (params.offset !== undefined) qs.set("offset", String(params.offset));
  if (params.withTotal) qs.set("withTotal", "true");
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return apiRequest<AdminAuthEventListResponse>(`/admin/auth-events${suffix}`, {
    schema: AdminAuthEventListResponseSchema,
    ...(signal ? { signal } : {}),
  });
}
