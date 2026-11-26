import { RoleNameSchema } from "@erp/shared";

export type PermissionAction = "read" | "create" | "update" | "delete";

export interface ModelPermissionFlags {
  canRead: boolean;
  canCreate: boolean;
  canUpdate: boolean;
  canDelete: boolean;
}

export type RoleMatrixMap = Record<string, ModelPermissionFlags>;

export const EMPTY_PERMISSION_FLAGS: ModelPermissionFlags = {
  canRead: false,
  canCreate: false,
  canUpdate: false,
  canDelete: false,
};

/**
 * Toggles a single permission flag for a model, enforcing the UI helper rule
 * "writes imply read":
 * - Enabling create, update, or delete automatically enables read.
 * - Disabling read automatically disables create, update, and delete.
 */
export function toggleRolePermission(
  current: ModelPermissionFlags | undefined,
  action: PermissionAction,
  checked: boolean,
): ModelPermissionFlags {
  const base = current ?? { ...EMPTY_PERMISSION_FLAGS };

  if (action === "read") {
    if (!checked) {
      return { ...EMPTY_PERMISSION_FLAGS };
    }
    return { ...base, canRead: true };
  }

  const next: ModelPermissionFlags = { ...base };
  if (action === "create") next.canCreate = checked;
  if (action === "update") next.canUpdate = checked;
  if (action === "delete") next.canDelete = checked;

  if (checked) {
    next.canRead = true;
  }

  return next;
}

export function flagsEqual(
  a: ModelPermissionFlags | undefined,
  b: ModelPermissionFlags | undefined,
): boolean {
  const fa = a ?? EMPTY_PERMISSION_FLAGS;
  const fb = b ?? EMPTY_PERMISSION_FLAGS;
  return (
    fa.canRead === fb.canRead &&
    fa.canCreate === fb.canCreate &&
    fa.canUpdate === fb.canUpdate &&
    fa.canDelete === fb.canDelete
  );
}

/**
 * Counts how many models differ between the baseline and draft matrices.
 */
export function countMatrixChanges(baseline: RoleMatrixMap, draft: RoleMatrixMap): number {
  const keys = new Set([...Object.keys(baseline), ...Object.keys(draft)]);
  let changed = 0;
  for (const modelId of keys) {
    if (!flagsEqual(baseline[modelId], draft[modelId])) {
      changed += 1;
    }
  }
  return changed;
}

export type NewRoleValidationError = "empty" | "reservedAdmin" | "invalidFormat" | "duplicate";

export function validateNewRoleName(
  rawName: string,
  existingRoles: readonly string[],
): { ok: true; role: string } | { ok: false; error: NewRoleValidationError } {
  const trimmed = rawName.trim();
  if (!trimmed) {
    return { ok: false, error: "empty" };
  }
  if (trimmed === "admin") {
    return { ok: false, error: "reservedAdmin" };
  }
  if (!RoleNameSchema.safeParse(trimmed).success) {
    return { ok: false, error: "invalidFormat" };
  }
  if (existingRoles.includes(trimmed)) {
    return { ok: false, error: "duplicate" };
  }
  return { ok: true, role: trimmed };
}
