import {
  type AdminCreateUserInput,
  type AdminUpdateUserInput,
  type AdminUserDto,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  RoleNameSchema,
} from "@erp/shared";
import { z } from "zod";

const EmailFieldSchema = z.string().trim().email();

export interface CreateUserFormState {
  email: string;
  displayName: string;
  password: string;
  roles: string[];
  companyIds: string[];
  defaultCompanyId: string | null;
}

export function normalizeRoleName(raw: string): string {
  return raw.trim().toLowerCase();
}

export function validateRoleName(
  raw: string,
): { ok: true; value: string } | { ok: false; errorKey: string } {
  const normalized = normalizeRoleName(raw);
  if (!normalized) {
    return { ok: false, errorKey: "settings.users.errors.roleEmpty" };
  }
  const parsed = RoleNameSchema.safeParse(normalized);
  if (!parsed.success) {
    return { ok: false, errorKey: "settings.users.errors.roleInvalid" };
  }
  return { ok: true, value: parsed.data };
}

export function normalizeRoleList(roles: readonly string[]): string[] {
  const unique = new Set<string>();
  for (const role of roles) {
    const normalized = normalizeRoleName(role);
    if (normalized) {
      unique.add(normalized);
    }
  }
  return Array.from(unique).sort((a, b) => a.localeCompare(b));
}

export function mergeRoleSuggestions(sources: {
  permissionRoles?: readonly string[];
  userRoles?: readonly string[];
}): string[] {
  const set = new Set<string>(["admin"]);
  for (const role of sources.permissionRoles ?? []) {
    const normalized = normalizeRoleName(role);
    if (normalized) set.add(normalized);
  }
  for (const role of sources.userRoles ?? []) {
    const normalized = normalizeRoleName(role);
    if (normalized) set.add(normalized);
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

export function validatePasswordValue(
  password: string,
  email: string,
): { ok: true } | { ok: false; errorKey: string } {
  if (password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH) {
    return { ok: false, errorKey: "errors.WEAK_PASSWORD" };
  }
  const trimmedEmail = email.trim().toLowerCase();
  if (trimmedEmail && password.trim().toLowerCase() === trimmedEmail) {
    return { ok: false, errorKey: "errors.WEAK_PASSWORD" };
  }
  return { ok: true };
}

export function validateCompanyAssignment(
  companyIds: readonly string[],
  defaultCompanyId: string | null,
): { ok: true } | { ok: false; field: "companyIds" | "defaultCompanyId"; errorKey: string } {
  if (companyIds.length === 0) {
    return {
      ok: false,
      field: "companyIds",
      errorKey: "settings.users.errors.companyRequired",
    };
  }
  if (!defaultCompanyId || !companyIds.includes(defaultCompanyId)) {
    return {
      ok: false,
      field: "defaultCompanyId",
      errorKey: "settings.users.errors.defaultCompanyRequired",
    };
  }
  return { ok: true };
}

export function validateCreateUserForm(
  form: CreateUserFormState,
  options: { requireCompany?: boolean } = {},
): Record<string, string> {
  const errors: Record<string, string> = {};

  if (!EmailFieldSchema.safeParse(form.email).success) {
    errors["email"] = "settings.users.errors.emailInvalid";
  }

  const trimmedName = form.displayName.trim();
  if (trimmedName.length === 0 || trimmedName.length > 120) {
    errors["displayName"] = "settings.users.errors.displayNameRequired";
  }

  const pwCheck = validatePasswordValue(form.password, form.email);
  if (!pwCheck.ok) {
    errors["password"] = pwCheck.errorKey;
  }

  for (const role of form.roles) {
    const roleCheck = validateRoleName(role);
    if (!roleCheck.ok) {
      errors["roles"] = roleCheck.errorKey;
      break;
    }
  }

  if (options.requireCompany || form.companyIds.length > 0) {
    const companyCheck = validateCompanyAssignment(form.companyIds, form.defaultCompanyId);
    if (!companyCheck.ok) {
      errors[companyCheck.field] = companyCheck.errorKey;
    }
  }

  return errors;
}

export function buildCreateUserPayload(form: CreateUserFormState): AdminCreateUserInput {
  const payload: AdminCreateUserInput = {
    email: form.email.trim().toLowerCase(),
    displayName: form.displayName.trim(),
    password: form.password,
    roles: normalizeRoleList(form.roles),
  };
  if (form.companyIds.length > 0) {
    payload.companyIds = [...form.companyIds];
    if (form.defaultCompanyId && form.companyIds.includes(form.defaultCompanyId)) {
      payload.defaultCompanyId = form.defaultCompanyId;
    }
  }
  return payload;
}

export function isProfileSectionDirty(user: AdminUserDto, draft: { displayName: string }): boolean {
  return draft.displayName.trim() !== user.displayName.trim();
}

export function isStatusSectionDirty(user: AdminUserDto, isActive: boolean): boolean {
  return user.isActive !== isActive;
}

export function isRolesSectionDirty(user: AdminUserDto, roles: readonly string[]): boolean {
  const current = normalizeRoleList(user.roles);
  const next = normalizeRoleList(roles);
  if (current.length !== next.length) return true;
  return current.some((role, idx) => role !== next[idx]);
}

export function isCompaniesSectionDirty(
  user: AdminUserDto,
  companyIds: readonly string[],
  defaultCompanyId: string | null,
): boolean {
  const currentIds = user.companies.map((c) => c.id).sort();
  const nextIds = [...companyIds].sort();
  if (currentIds.length !== nextIds.length) return true;
  if (currentIds.some((id, idx) => id !== nextIds[idx])) return true;
  const currentDefault = user.companies.find((c) => c.isDefault)?.id ?? null;
  return currentDefault !== defaultCompanyId;
}

export function buildProfilePatch(draft: { displayName: string }): AdminUpdateUserInput {
  return {
    displayName: draft.displayName.trim(),
  };
}
