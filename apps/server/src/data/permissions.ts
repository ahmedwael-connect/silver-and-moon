import {
  type AdminRoleSummary,
  type AuthUser,
  type PermissionDto,
  type PermissionInput,
  PermissionInputSchema,
  type ReplaceRolePermissionsResponse,
  ReplaceRolePermissionsInputSchema,
  RoleNameSchema,
} from "@erp/shared";
import { sql } from "kysely";
import type { AuthEventLogger } from "../auth/events.js";
import type { DbClient } from "../db/client.js";
import { type DbExecutor, findModelById } from "../metadata/repository.js";
import { DataError } from "./errors.js";

export type DataAction = "read" | "create" | "update" | "delete";

const ACTION_COLUMN: Record<DataAction, "can_read" | "can_create" | "can_update" | "can_delete"> = {
  read: "can_read",
  create: "can_create",
  update: "can_update",
  delete: "can_delete",
};

function toPermissionDto(row: {
  role: string;
  model_id: string;
  can_read: boolean;
  can_create: boolean;
  can_update: boolean;
  can_delete: boolean;
}): PermissionDto {
  return {
    role: row.role,
    modelId: row.model_id,
    canRead: row.can_read,
    canCreate: row.can_create,
    canUpdate: row.can_update,
    canDelete: row.can_delete,
  };
}

export class PermissionService {
  constructor(private readonly db: DbExecutor) {}

  isAdmin(user: AuthUser): boolean {
    return user.roles.includes("admin");
  }

  async hasPermission(user: AuthUser, modelId: string, action: DataAction): Promise<boolean> {
    try {
      await this.assertPermission(user, modelId, action);
      return true;
    } catch (err) {
      if (err instanceof DataError && err.code === "PERMISSION_DENIED") {
        return false;
      }
      throw err;
    }
  }

  async assertPermission(user: AuthUser, modelId: string, action: DataAction): Promise<void> {
    if (this.isAdmin(user)) {
      return;
    }

    if (user.roles.length === 0) {
      throw new DataError("PERMISSION_DENIED", "Permission denied");
    }

    const col = ACTION_COLUMN[action];
    const rows = await this.db
      .selectFrom("_sys_permissions")
      .select([col])
      .where("model_id", "=", modelId)
      .where("role", "in", user.roles)
      .execute();

    const allowed = rows.some((row) => Boolean(row[col]));
    if (!allowed) {
      throw new DataError("PERMISSION_DENIED", `Missing "${action}" permission on model`);
    }
  }

  async assertAnyPermission(
    user: AuthUser,
    modelId: string,
    actions: readonly DataAction[],
  ): Promise<void> {
    if (this.isAdmin(user)) {
      return;
    }

    if (user.roles.length === 0 || actions.length === 0) {
      throw new DataError("PERMISSION_DENIED", "Permission denied");
    }

    const cols = actions.map((a) => ACTION_COLUMN[a]);
    const rows = await this.db
      .selectFrom("_sys_permissions")
      .select(cols)
      .where("model_id", "=", modelId)
      .where("role", "in", user.roles)
      .execute();

    const allowed = rows.some((row) =>
      cols.some((col) => Boolean((row as Record<string, unknown>)[col])),
    );
    if (!allowed) {
      throw new DataError(
        "PERMISSION_DENIED",
        `Missing "${actions.join('" or "')}" permission on model`,
      );
    }
  }

  async upsertPermission(rawInput: unknown): Promise<PermissionDto> {
    const input: PermissionInput = PermissionInputSchema.parse(rawInput);

    const model = await findModelById(this.db, input.modelId);
    if (!model) {
      throw new DataError("MODEL_NOT_FOUND", `Model "${input.modelId}" not found`);
    }

    const row = await this.db
      .insertInto("_sys_permissions")
      .values({
        role: input.role,
        model_id: input.modelId,
        can_read: input.canRead,
        can_create: input.canCreate,
        can_update: input.canUpdate,
        can_delete: input.canDelete,
      })
      .onConflict((oc) =>
        oc.columns(["role", "model_id"]).doUpdateSet({
          can_read: input.canRead,
          can_create: input.canCreate,
          can_update: input.canUpdate,
          can_delete: input.canDelete,
        }),
      )
      .returningAll()
      .executeTakeFirstOrThrow();

    return toPermissionDto(row);
  }

  async listPermissions(filter: { role?: string; modelId?: string }): Promise<PermissionDto[]> {
    let query = this.db.selectFrom("_sys_permissions").selectAll();

    if (filter.role !== undefined && filter.role !== "") {
      const role = RoleNameSchema.parse(filter.role);
      query = query.where("role", "=", role);
    }

    if (filter.modelId !== undefined && filter.modelId !== "") {
      query = query.where("model_id", "=", filter.modelId);
    }

    const rows = await query.orderBy("role", "asc").orderBy("model_id", "asc").execute();
    return rows.map(toPermissionDto);
  }

  async deletePermission(
    rawRole: string | undefined,
    rawModelId: string | undefined,
  ): Promise<void> {
    if (!rawRole || !rawModelId) {
      throw new DataError(
        "INVALID_QUERY",
        'Both "role" and "modelId" query parameters are required',
      );
    }
    const role = RoleNameSchema.parse(rawRole);

    const result = await this.db
      .deleteFrom("_sys_permissions")
      .where("role", "=", role)
      .where("model_id", "=", rawModelId)
      .executeTakeFirst();

    if (result.numDeletedRows === 0n) {
      throw new DataError("RECORD_NOT_FOUND", "Permission rule not found");
    }
  }

  async listRolesSummary(): Promise<AdminRoleSummary[]> {
    const [permCounts, userCounts] = await Promise.all([
      this.db
        .selectFrom("_sys_permissions")
        .select(["role", sql<number>`COUNT(*)::int`.as("model_count")])
        .where((eb) =>
          eb.or([
            eb("can_read", "=", true),
            eb("can_create", "=", true),
            eb("can_update", "=", true),
            eb("can_delete", "=", true),
          ]),
        )
        .groupBy("role")
        .execute(),
      this.db
        .selectFrom("_sys_user_roles")
        .select(["role", sql<number>`COUNT(DISTINCT user_id)::int`.as("user_count")])
        .groupBy("role")
        .execute(),
    ]);

    const roleMap = new Map<string, { userCount: number; modelCount: number }>();
    for (const row of permCounts) {
      roleMap.set(row.role, { userCount: 0, modelCount: Number(row.model_count) });
    }
    for (const row of userCounts) {
      const existing = roleMap.get(row.role) ?? { userCount: 0, modelCount: 0 };
      roleMap.set(row.role, { ...existing, userCount: Number(row.user_count) });
    }

    const adminStats = roleMap.get("admin") ?? { userCount: 0, modelCount: 0 };
    roleMap.delete("admin");

    const customRoles = Array.from(roleMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([role, stats]): AdminRoleSummary => ({
        role,
        isBuiltIn: false,
        userCount: stats.userCount,
        modelCount: stats.modelCount,
      }));

    return [
      {
        role: "admin",
        isBuiltIn: true,
        userCount: adminStats.userCount,
        modelCount: adminStats.modelCount,
      },
      ...customRoles,
    ];
  }

  async replaceRolePermissions(
    rawRole: string,
    rawInput: unknown,
    actor: {
      userId?: string | null;
      email?: string | null;
      ip?: string | null;
      userAgent?: string | null;
    },
    eventLogger: AuthEventLogger,
  ): Promise<ReplaceRolePermissionsResponse> {
    const role = RoleNameSchema.parse(rawRole);
    if (role === "admin") {
      throw new DataError(
        "ADMIN_ROLE_PROTECTED",
        "The built-in admin role has full access and cannot be modified",
      );
    }

    const input = ReplaceRolePermissionsInputSchema.parse(rawInput);

    // Deduplicate entries by modelId (last entry wins if duplicated)
    const byModelId = new Map<string, (typeof input.permissions)[number]>();
    for (const entry of input.permissions) {
      byModelId.set(entry.modelId, entry);
    }
    const activeEntries = Array.from(byModelId.values()).filter(
      (entry) => entry.canRead || entry.canCreate || entry.canUpdate || entry.canDelete,
    );

    const dbClient = this.db as DbClient;
    const saved = await dbClient.transaction().execute(async (trx) => {
      if (activeEntries.length > 0) {
        const requestedIds = activeEntries.map((e) => e.modelId);
        const existingModels = await trx
          .selectFrom("_sys_models")
          .select("id")
          .where("id", "in", requestedIds)
          .where("status", "=", "active")
          .execute();
        const foundIds = new Set(existingModels.map((m) => m.id));
        const missingId = requestedIds.find((id) => !foundIds.has(id));
        if (missingId !== undefined) {
          throw new DataError("MODEL_NOT_FOUND", `Model "${missingId}" not found`);
        }
      }

      await trx.deleteFrom("_sys_permissions").where("role", "=", role).execute();

      if (activeEntries.length === 0) {
        await eventLogger.record(
          {
            event: "permissions_updated",
            userId: actor.userId ?? null,
            email: actor.email ?? null,
            ip: actor.ip ?? null,
            userAgent: actor.userAgent ?? null,
            detail: { role, modelCount: 0, actorId: actor.userId ?? null },
          },
          trx,
        );
        return [] as PermissionDto[];
      }

      const inserted = await trx
        .insertInto("_sys_permissions")
        .values(
          activeEntries.map((entry) => ({
            role,
            model_id: entry.modelId,
            can_read: entry.canRead,
            can_create: entry.canCreate,
            can_update: entry.canUpdate,
            can_delete: entry.canDelete,
          })),
        )
        .returningAll()
        .execute();

      await eventLogger.record(
        {
          event: "permissions_updated",
          userId: actor.userId ?? null,
          email: actor.email ?? null,
          ip: actor.ip ?? null,
          userAgent: actor.userAgent ?? null,
          detail: { role, modelCount: inserted.length, actorId: actor.userId ?? null },
        },
        trx,
      );

      return inserted.map(toPermissionDto);
    });

    return {
      role,
      permissions: saved.sort((a, b) => a.modelId.localeCompare(b.modelId)),
    };
  }
}
