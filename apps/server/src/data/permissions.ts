import {
  type AuthUser,
  type PermissionDto,
  type PermissionInput,
  PermissionInputSchema,
  RoleNameSchema,
} from "@erp/shared";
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
}
