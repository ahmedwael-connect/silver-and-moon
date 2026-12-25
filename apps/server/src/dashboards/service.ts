import {
  CreateDashboardInputSchema,
  type DashboardDto,
  UpdateDashboardInputSchema,
} from "@erp/shared";
import { sql } from "kysely";
import type { DbClient, SysDashboardsTable } from "../db/client.js";
import { generateId } from "../metadata/ids.js";
import { assertPackageItemUnlocked } from "../packages/locks.js";
import { DashboardError } from "./errors.js";

function toDto(row: {
  id: string;
  app_id: string | null;
  name: string;
  label: string;
  description: string | null;
  widgets: SysDashboardsTable["widgets"];
  allowed_roles: SysDashboardsTable["allowed_roles"];
  package_managed?: boolean;
  enabled: boolean;
  revision: number;
  created_by: string | null;
  updated_by: string | null;
  created_at: Date;
  updated_at: Date;
}): DashboardDto {
  return {
    id: row.id,
    appId: row.app_id,
    name: row.name,
    label: row.label,
    description: row.description,
    widgets: row.widgets,
    allowedRoles: row.allowed_roles,
    packageManaged: row.package_managed ?? false,
    enabled: row.enabled,
    revision: row.revision,
    createdBy: row.created_by,
    updatedBy: row.updated_by,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export class DashboardService {
  constructor(private readonly db: DbClient) {}

  async listDashboards(appId?: string): Promise<DashboardDto[]> {
    let query = this.db.selectFrom("_sys_dashboards").selectAll();
    if (appId) {
      query = query.where("app_id", "=", appId);
    }
    const rows = await query.orderBy("label", "asc").orderBy("name", "asc").execute();
    return rows.map(toDto);
  }

  async listRuntimeDashboards(
    callerRoles: readonly string[],
    appId?: string,
  ): Promise<DashboardDto[]> {
    const roleSet = new Set(callerRoles);
    let query = this.db.selectFrom("_sys_dashboards").selectAll().where("enabled", "=", true);
    if (appId) {
      query = query.where("app_id", "=", appId);
    }
    const rows = await query.orderBy("label", "asc").orderBy("name", "asc").execute();

    return rows
      .filter(
        (row) =>
          row.allowed_roles.length === 0 || row.allowed_roles.some((role) => roleSet.has(role)),
      )
      .map(toDto);
  }

  async getDashboard(dashboardId: string): Promise<DashboardDto> {
    const row = await this.db
      .selectFrom("_sys_dashboards")
      .selectAll()
      .where("id", "=", dashboardId)
      .executeTakeFirst();
    if (!row) {
      throw new DashboardError("DASHBOARD_NOT_FOUND", `Dashboard "${dashboardId}" not found.`);
    }
    return toDto(row);
  }

  async createDashboard(rawInput: unknown, actorId: string | null): Promise<DashboardDto> {
    const parsed = CreateDashboardInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new DashboardError(
        "INVALID_INPUT",
        parsed.error.issues[0]?.message ?? "Invalid dashboard payload.",
      );
    }
    const input = parsed.data;

    if (input.appId) {
      const appExists = await this.db
        .selectFrom("_sys_apps")
        .select("id")
        .where("id", "=", input.appId)
        .executeTakeFirst();
      if (!appExists) {
        throw new DashboardError("APP_NOT_FOUND", `App "${input.appId}" not found.`);
      }
    }

    const existing = await this.db
      .selectFrom("_sys_dashboards")
      .select("id")
      .where("name", "=", input.name)
      .executeTakeFirst();
    if (existing) {
      throw new DashboardError(
        "DASHBOARD_NAME_TAKEN",
        `Dashboard name "${input.name}" is already taken.`,
      );
    }

    const id = generateId();
    const inserted = await this.db
      .insertInto("_sys_dashboards")
      .values({
        id,
        app_id: input.appId ?? null,
        name: input.name,
        label: input.label,
        description: input.description ?? null,
        widgets: JSON.stringify(input.widgets) as unknown as SysDashboardsTable["widgets"],
        allowed_roles: JSON.stringify(
          input.allowedRoles,
        ) as unknown as SysDashboardsTable["allowed_roles"],
        enabled: input.enabled,
        revision: 1,
        created_by: actorId,
        updated_by: actorId,
      })
      .returningAll()
      .executeTakeFirstOrThrow();

    return toDto(inserted);
  }

  async updateDashboard(
    dashboardId: string,
    rawInput: unknown,
    actorId: string | null,
  ): Promise<DashboardDto> {
    const parsed = UpdateDashboardInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new DashboardError(
        "INVALID_INPUT",
        parsed.error.issues[0]?.message ?? "Invalid dashboard update payload.",
      );
    }
    const input = parsed.data;

    const current = await this.db
      .selectFrom("_sys_dashboards")
      .selectAll()
      .where("id", "=", dashboardId)
      .executeTakeFirst();
    if (!current) {
      throw new DashboardError("DASHBOARD_NOT_FOUND", `Dashboard "${dashboardId}" not found.`);
    }

    assertPackageItemUnlocked(current.package_managed, "dashboard");
    if (current.revision !== input.baseRevision) {
      throw new DashboardError(
        "PLAN_STALE",
        `Dashboard "${current.name}" was modified by another user (expected revision ${input.baseRevision}, current ${current.revision}).`,
      );
    }

    if (input.name !== undefined && input.name !== current.name) {
      const taken = await this.db
        .selectFrom("_sys_dashboards")
        .select("id")
        .where("name", "=", input.name)
        .where("id", "!=", dashboardId)
        .executeTakeFirst();
      if (taken) {
        throw new DashboardError(
          "DASHBOARD_NAME_TAKEN",
          `Dashboard name "${input.name}" is already taken.`,
        );
      }
    }

    if (input.appId) {
      const appExists = await this.db
        .selectFrom("_sys_apps")
        .select("id")
        .where("id", "=", input.appId)
        .executeTakeFirst();
      if (!appExists) {
        throw new DashboardError("APP_NOT_FOUND", `App "${input.appId}" not found.`);
      }
    }

    const updated = await this.db
      .updateTable("_sys_dashboards")
      .set({
        ...(input.appId !== undefined ? { app_id: input.appId } : {}),
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.label !== undefined ? { label: input.label } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.widgets !== undefined
          ? {
              widgets: JSON.stringify(input.widgets) as unknown as SysDashboardsTable["widgets"],
            }
          : {}),
        ...(input.allowedRoles !== undefined
          ? {
              allowed_roles: JSON.stringify(
                input.allowedRoles,
              ) as unknown as SysDashboardsTable["allowed_roles"],
            }
          : {}),
        ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
        revision: current.revision + 1,
        updated_by: actorId,
        updated_at: sql`now()`,
      })
      .where("id", "=", dashboardId)
      .where("revision", "=", input.baseRevision)
      .returningAll()
      .executeTakeFirst();

    if (!updated) {
      throw new DashboardError(
        "PLAN_STALE",
        `Dashboard "${current.name}" was modified concurrently.`,
      );
    }

    return toDto(updated);
  }

  async deleteDashboard(dashboardId: string): Promise<void> {
    const existing = await this.db
      .selectFrom("_sys_dashboards")
      .select(["id", "package_managed"])
      .where("id", "=", dashboardId)
      .executeTakeFirst();
    if (!existing) {
      throw new DashboardError("DASHBOARD_NOT_FOUND", `Dashboard "${dashboardId}" not found.`);
    }
    assertPackageItemUnlocked(existing.package_managed, "dashboard");
    await this.db.deleteFrom("_sys_dashboards").where("id", "=", dashboardId).execute();
  }
}
