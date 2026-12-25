import { randomUUID } from "node:crypto";
import {
  CreateCustomViewInputSchema,
  type CustomViewDto,
  type RuntimeCustomViewDto,
  UpdateCustomViewInputSchema,
} from "@erp/shared";
import { type Selectable, sql } from "kysely";
import type { DbClient, SysCustomViewsTable } from "../db/client.js";
import { assertAppUnlocked, assertPackageItemUnlocked } from "../packages/locks.js";
import { compileCustomViewTs } from "./compiler.js";
import { CustomViewError } from "./errors.js";

function toDto(row: Selectable<SysCustomViewsTable>): CustomViewDto {
  return {
    id: row.id,
    appId: row.app_id,
    apiName: row.api_name,
    label: row.label,
    description: row.description,
    icon: row.icon,
    sourceHtml: row.source_html,
    sourceCss: row.source_css,
    sourceTs: row.source_ts,
    compiledJs: row.compiled_js,
    allowedRoles: Array.isArray(row.allowed_roles) ? row.allowed_roles : [],
    fullScreen: row.full_screen,
    packageManaged: row.package_managed,
    enabled: row.enabled,
    revision: row.revision,
    createdBy: row.created_by,
    updatedBy: row.updated_by,
    createdAt:
      row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    updatedAt:
      row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at),
  };
}

function isUniqueViolation(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  const code = (err as { code?: unknown }).code;
  return code === "23505";
}

export class CustomViewService {
  constructor(private readonly db: DbClient) {}

  async listByApp(appId: string): Promise<CustomViewDto[]> {
    const app = await this.db
      .selectFrom("_sys_apps")
      .select(["id"])
      .where("id", "=", appId)
      .executeTakeFirst();
    if (!app) {
      throw new CustomViewError("NOT_FOUND", `App "${appId}" not found`, 404);
    }

    const rows = await this.db
      .selectFrom("_sys_custom_views")
      .selectAll()
      .where("app_id", "=", appId)
      .orderBy("api_name", "asc")
      .execute();

    return rows.map(toDto);
  }

  async getById(id: string): Promise<CustomViewDto> {
    const row = await this.db
      .selectFrom("_sys_custom_views")
      .selectAll()
      .where("id", "=", id)
      .executeTakeFirst();
    if (!row) {
      throw new CustomViewError("NOT_FOUND", `Custom view "${id}" not found`, 404);
    }
    return toDto(row);
  }

  async create(appId: string, rawInput: unknown, actorId: string | null): Promise<CustomViewDto> {
    const input = CreateCustomViewInputSchema.parse(rawInput);

    const app = await this.db
      .selectFrom("_sys_apps")
      .select(["id"])
      .where("id", "=", appId)
      .executeTakeFirst();
    if (!app) {
      throw new CustomViewError("NOT_FOUND", `App "${appId}" not found`, 404);
    }

    await assertAppUnlocked(this.db, appId, "create custom view in");

    const compiledJs = await compileCustomViewTs(input.sourceTs);
    const id = `cv_${randomUUID().replaceAll("-", "")}`;

    try {
      const inserted = await this.db
        .insertInto("_sys_custom_views")
        .values({
          id,
          app_id: appId,
          api_name: input.apiName,
          label: input.label,
          description: input.description ?? null,
          icon: input.icon ?? null,
          source_html: input.sourceHtml,
          source_css: input.sourceCss,
          source_ts: input.sourceTs,
          compiled_js: compiledJs,
          allowed_roles: sql`${JSON.stringify(input.allowedRoles)}::jsonb`,
          full_screen: input.fullScreen,
          package_managed: false,
          enabled: input.enabled,
          revision: 1,
          created_by: actorId,
          updated_by: actorId,
        })
        .returningAll()
        .executeTakeFirstOrThrow();

      return toDto(inserted);
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new CustomViewError(
          "NAME_TAKEN",
          `Custom view "${input.apiName}" already exists in this app`,
          409,
        );
      }
      throw err;
    }
  }

  async update(id: string, rawInput: unknown, actorId: string | null): Promise<CustomViewDto> {
    const input = UpdateCustomViewInputSchema.parse(rawInput);

    const existing = await this.db
      .selectFrom("_sys_custom_views")
      .selectAll()
      .where("id", "=", id)
      .executeTakeFirst();
    if (!existing) {
      throw new CustomViewError("NOT_FOUND", `Custom view "${id}" not found`, 404);
    }

    assertPackageItemUnlocked(existing.package_managed, "custom view");
    await assertAppUnlocked(this.db, existing.app_id, "update custom view in");

    const nextSourceTs = input.sourceTs !== undefined ? input.sourceTs : existing.source_ts;
    const nextCompiledJs =
      input.sourceTs !== undefined
        ? await compileCustomViewTs(input.sourceTs)
        : existing.compiled_js;

    const updated = await this.db
      .updateTable("_sys_custom_views")
      .set({
        ...(input.label !== undefined ? { label: input.label } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.icon !== undefined ? { icon: input.icon } : {}),
        ...(input.sourceHtml !== undefined ? { source_html: input.sourceHtml } : {}),
        ...(input.sourceCss !== undefined ? { source_css: input.sourceCss } : {}),
        source_ts: nextSourceTs,
        compiled_js: nextCompiledJs,
        ...(input.allowedRoles !== undefined
          ? { allowed_roles: sql`${JSON.stringify(input.allowedRoles)}::jsonb` }
          : {}),
        ...(input.fullScreen !== undefined ? { full_screen: input.fullScreen } : {}),
        ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
        revision: existing.revision + 1,
        updated_by: actorId,
        updated_at: new Date(),
      })
      .where("id", "=", id)
      .returningAll()
      .executeTakeFirstOrThrow();

    return toDto(updated);
  }

  async delete(id: string): Promise<void> {
    const existing = await this.db
      .selectFrom("_sys_custom_views")
      .select(["id", "app_id", "package_managed"])
      .where("id", "=", id)
      .executeTakeFirst();
    if (!existing) {
      throw new CustomViewError("NOT_FOUND", `Custom view "${id}" not found`, 404);
    }

    assertPackageItemUnlocked(existing.package_managed, "custom view");
    await assertAppUnlocked(this.db, existing.app_id, "delete custom view in");

    await this.db.deleteFrom("_sys_custom_views").where("id", "=", id).execute();
  }

  async getRuntimeView(
    appApiName: string,
    viewApiName: string,
    callerRoles: string[],
  ): Promise<RuntimeCustomViewDto> {
    const row = await this.db
      .selectFrom("_sys_custom_views as v")
      .innerJoin("_sys_apps as a", "a.id", "v.app_id")
      .select([
        "v.id",
        "a.api_name as app_api_name",
        "v.api_name",
        "v.label",
        "v.description",
        "v.icon",
        "v.source_html",
        "v.source_css",
        "v.compiled_js",
        "v.allowed_roles",
        "v.full_screen",
        "v.enabled",
        "v.revision",
      ])
      .where("a.api_name", "=", appApiName)
      .where("a.installed_state", "=", "installed")
      .where("v.api_name", "=", viewApiName)
      .executeTakeFirst();

    if (!row || !row.enabled) {
      throw new CustomViewError(
        "NOT_FOUND",
        `Custom view "${appApiName}/${viewApiName}" not found`,
        404,
      );
    }

    const isAdmin = callerRoles.includes("admin");
    const allowedRoles = Array.isArray(row.allowed_roles) ? row.allowed_roles : [];
    const permitted =
      isAdmin || allowedRoles.length === 0 || allowedRoles.some((r) => callerRoles.includes(r));

    if (!permitted) {
      throw new CustomViewError(
        "FORBIDDEN",
        `You do not have permission to open custom view "${appApiName}/${viewApiName}"`,
        403,
      );
    }

    return {
      id: row.id,
      appApiName: row.app_api_name,
      apiName: row.api_name,
      label: row.label,
      description: row.description,
      icon: row.icon,
      sourceHtml: row.source_html,
      sourceCss: row.source_css,
      compiledJs: row.compiled_js,
      fullScreen: row.full_screen,
      revision: row.revision,
    };
  }
}
