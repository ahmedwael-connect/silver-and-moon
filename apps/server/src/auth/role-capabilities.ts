import {
  RoleNameSchema,
  type RoleCapabilitiesDto,
  UpdateRoleCapabilitiesInputSchema,
} from "@erp/shared";
import { PermissionService } from "../data/permissions.js";
import { DataError } from "../data/errors.js";
import type { DbClient } from "../db/client.js";

export async function canUserUseDevMode(db: DbClient, roles: string[]): Promise<boolean> {
  if (roles.includes("admin")) {
    return true;
  }
  if (roles.length === 0) {
    return false;
  }
  const row = await db
    .selectFrom("_sys_role_capabilities")
    .select("role")
    .where("role", "in", roles)
    .where("can_use_dev_mode", "=", true)
    .executeTakeFirst();
  return row !== undefined;
}

export async function listRoleCapabilities(db: DbClient): Promise<RoleCapabilitiesDto[]> {
  const permissions = new PermissionService(db);
  const summaries = await permissions.listRolesSummary();
  const capRows = await db
    .selectFrom("_sys_role_capabilities")
    .select(["role", "can_use_dev_mode", "updated_at"])
    .execute();

  const capMap = new Map<string, { canUseDevMode: boolean; updatedAt: string | null }>();
  for (const row of capRows) {
    capMap.set(row.role, {
      canUseDevMode: row.can_use_dev_mode,
      updatedAt: row.updated_at.toISOString(),
    });
  }

  const allRoles = new Set<string>(["admin"]);
  for (const s of summaries) {
    allRoles.add(s.role);
  }
  for (const r of capMap.keys()) {
    allRoles.add(r);
  }

  const result: RoleCapabilitiesDto[] = [];
  for (const role of Array.from(allRoles).sort()) {
    if (role === "admin") {
      result.push({
        role: "admin",
        canUseDevMode: true,
        updatedAt: capMap.get("admin")?.updatedAt ?? null,
      });
    } else {
      const cap = capMap.get(role);
      result.push({
        role,
        canUseDevMode: cap?.canUseDevMode ?? false,
        updatedAt: cap?.updatedAt ?? null,
      });
    }
  }
  return result;
}

export async function updateRoleCapabilities(
  db: DbClient,
  rawRole: string,
  rawBody: unknown,
): Promise<RoleCapabilitiesDto> {
  const role = RoleNameSchema.parse(rawRole);
  const input = UpdateRoleCapabilitiesInputSchema.parse(rawBody);

  if (role === "admin" && !input.canUseDevMode) {
    throw new DataError(
      "ADMIN_ROLE_PROTECTED",
      "The built-in admin role always has Developer Mode access",
    );
  }

  const now = new Date();
  await db
    .insertInto("_sys_role_capabilities")
    .values({
      role,
      can_use_dev_mode: input.canUseDevMode,
      updated_at: now,
    })
    .onConflict((oc) =>
      oc.column("role").doUpdateSet({
        can_use_dev_mode: input.canUseDevMode,
        updated_at: now,
      }),
    )
    .execute();

  return {
    role,
    canUseDevMode: role === "admin" ? true : input.canUseDevMode,
    updatedAt: now.toISOString(),
  };
}
