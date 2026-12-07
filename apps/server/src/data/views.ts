import type {
  AuthUser,
  CreateSavedViewInput,
  SavedViewDto,
  UpdateSavedViewInput,
} from "@erp/shared";
import type { DbClient, SysSavedViewsTable } from "../db/client.js";
import type { DbExecutor } from "../metadata/repository.js";
import type { Selectable } from "kysely";
import { DataError } from "./errors.js";
import type { ModelRuntime } from "./runtime.js";

function toSavedViewDto(row: Selectable<SysSavedViewsTable>): SavedViewDto {
  return {
    id: row.id,
    companyId: row.company_id,
    modelId: row.model_id,
    ownerUserId: row.owner_user_id,
    scope: row.scope,
    targetRole: row.target_role,
    name: row.name,
    isDefault: row.is_default,
    config: row.config,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function resolveScopedCompanyId(runtime: ModelRuntime, companyId: string | null): string | null {
  return runtime.scope === "company" ? companyId : null;
}

function isAdmin(actor: AuthUser): boolean {
  return actor.roles.includes("admin");
}

function assertCanManageView(
  actor: AuthUser,
  scope: "personal" | "role" | "company",
  ownerUserId: string,
): void {
  if (scope === "personal") {
    if (ownerUserId !== actor.id && !isAdmin(actor)) {
      throw new DataError(
        "PERMISSION_DENIED",
        "You do not have permission to modify another user's personal view",
      );
    }
    return;
  }
  if (!isAdmin(actor)) {
    throw new DataError("PERMISSION_DENIED", `Only admins can manage ${scope} saved views`);
  }
}

async function clearSiblingDefaults(
  trx: DbExecutor,
  params: {
    companyId: string | null;
    modelId: string;
    scope: "personal" | "role" | "company";
    ownerUserId: string;
    targetRole: string | null;
    excludeId?: string;
  },
): Promise<void> {
  let query = trx
    .updateTable("_sys_saved_views")
    .set({ is_default: false, updated_at: new Date() })
    .where("model_id", "=", params.modelId)
    .where("scope", "=", params.scope)
    .where("is_default", "=", true);

  if (params.companyId === null) {
    query = query.where("company_id", "is", null);
  } else {
    query = query.where("company_id", "=", params.companyId);
  }

  if (params.scope === "personal") {
    query = query.where("owner_user_id", "=", params.ownerUserId);
  } else if (params.scope === "role" && params.targetRole !== null) {
    query = query.where("target_role", "=", params.targetRole);
  }

  if (params.excludeId) {
    query = query.where("id", "!=", params.excludeId);
  }

  await query.execute();
}

export class SavedViewsService {
  private readonly db: DbClient;

  constructor(db: DbClient) {
    this.db = db;
  }

  async listViews(params: {
    runtime: ModelRuntime;
    actor: AuthUser;
    companyId: string | null;
  }): Promise<SavedViewDto[]> {
    const scopedCompanyId = resolveScopedCompanyId(params.runtime, params.companyId);

    let query = this.db
      .selectFrom("_sys_saved_views")
      .selectAll()
      .where("model_id", "=", params.runtime.modelId);

    if (scopedCompanyId === null) {
      query = query.where("company_id", "is", null);
    } else {
      query = query.where("company_id", "=", scopedCompanyId);
    }

    query = query.where((eb) => {
      const branches = [
        eb.and([eb("scope", "=", "personal"), eb("owner_user_id", "=", params.actor.id)]),
        eb("scope", "=", "company"),
      ];
      if (params.actor.roles.length > 0) {
        branches.push(
          eb.and([eb("scope", "=", "role"), eb("target_role", "in", params.actor.roles)]),
        );
      }
      return eb.or(branches);
    });

    const rows = await query.orderBy("scope", "asc").orderBy("name", "asc").execute();

    return rows.map(toSavedViewDto);
  }

  async createView(params: {
    runtime: ModelRuntime;
    actor: AuthUser;
    companyId: string | null;
    input: CreateSavedViewInput;
  }): Promise<SavedViewDto> {
    const { runtime, actor, input } = params;
    assertCanManageView(actor, input.scope, actor.id);

    const scopedCompanyId = resolveScopedCompanyId(runtime, params.companyId);
    const targetRole = input.scope === "role" ? (input.targetRole ?? null) : null;

    const created = await this.db.transaction().execute(async (trx) => {
      if (input.isDefault) {
        await clearSiblingDefaults(trx, {
          companyId: scopedCompanyId,
          modelId: runtime.modelId,
          scope: input.scope,
          ownerUserId: actor.id,
          targetRole,
        });
      }

      const row = await trx
        .insertInto("_sys_saved_views")
        .values({
          company_id: scopedCompanyId,
          model_id: runtime.modelId,
          owner_user_id: actor.id,
          scope: input.scope,
          target_role: targetRole,
          name: input.name,
          is_default: input.isDefault,
          config: input.config,
        })
        .returningAll()
        .executeTakeFirstOrThrow();

      return toSavedViewDto(row);
    });

    return created;
  }

  async updateView(params: {
    runtime: ModelRuntime;
    actor: AuthUser;
    companyId: string | null;
    viewId: string;
    input: UpdateSavedViewInput;
  }): Promise<SavedViewDto> {
    const { runtime, actor, viewId, input } = params;
    const scopedCompanyId = resolveScopedCompanyId(runtime, params.companyId);

    return this.db.transaction().execute(async (trx) => {
      let findQuery = trx
        .selectFrom("_sys_saved_views")
        .selectAll()
        .where("id", "=", viewId)
        .where("model_id", "=", runtime.modelId);

      if (scopedCompanyId === null) {
        findQuery = findQuery.where("company_id", "is", null);
      } else {
        findQuery = findQuery.where("company_id", "=", scopedCompanyId);
      }

      const existing = await findQuery.executeTakeFirst();
      if (!existing) {
        throw new DataError("RECORD_NOT_FOUND", `Saved view "${viewId}" not found`);
      }

      assertCanManageView(actor, existing.scope, existing.owner_user_id);

      if (input.isDefault === true) {
        await clearSiblingDefaults(trx, {
          companyId: scopedCompanyId,
          modelId: runtime.modelId,
          scope: existing.scope,
          ownerUserId: existing.owner_user_id,
          targetRole: existing.target_role,
          excludeId: existing.id,
        });
      }

      const updated = await trx
        .updateTable("_sys_saved_views")
        .set({
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.isDefault !== undefined ? { is_default: input.isDefault } : {}),
          ...(input.config !== undefined ? { config: input.config } : {}),
          updated_at: new Date(),
        })
        .where("id", "=", existing.id)
        .returningAll()
        .executeTakeFirstOrThrow();

      return toSavedViewDto(updated);
    });
  }

  async deleteView(params: {
    runtime: ModelRuntime;
    actor: AuthUser;
    companyId: string | null;
    viewId: string;
  }): Promise<void> {
    const { runtime, actor, viewId } = params;
    const scopedCompanyId = resolveScopedCompanyId(runtime, params.companyId);

    let findQuery = this.db
      .selectFrom("_sys_saved_views")
      .selectAll()
      .where("id", "=", viewId)
      .where("model_id", "=", runtime.modelId);

    if (scopedCompanyId === null) {
      findQuery = findQuery.where("company_id", "is", null);
    } else {
      findQuery = findQuery.where("company_id", "=", scopedCompanyId);
    }

    const existing = await findQuery.executeTakeFirst();
    if (!existing) {
      throw new DataError("RECORD_NOT_FOUND", `Saved view "${viewId}" not found`);
    }

    assertCanManageView(actor, existing.scope, existing.owner_user_id);

    await this.db.deleteFrom("_sys_saved_views").where("id", "=", existing.id).execute();
  }
}
