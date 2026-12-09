import {
  type ActionDto,
  type ActionFormLocation,
  type ActionPermission,
  type ActionPlacement,
  type ActionVariant,
  type CreateActionInput,
  ExpressionSyntaxError,
  extractExpressionFieldRefs,
  parseExpression,
  type UpdateActionInput,
} from "@erp/shared";
import type { DbClient } from "../db/client.js";
import { generateId } from "../metadata/ids.js";
import { assertPackageItemUnlocked } from "../packages/locks.js";
import { ActionError } from "./errors.js";

const SYSTEM_FIELD_NAMES = new Set([
  "id",
  "company_id",
  "companyId",
  "created_at",
  "createdAt",
  "updated_at",
  "updatedAt",
  "created_by",
  "createdBy",
  "updated_by",
  "updatedBy",
]);

function mapPgCode(err: unknown): string | undefined {
  if (typeof err === "object" && err !== null && "code" in err) {
    const code = (err as { code?: unknown }).code;
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
}

export interface ListActionsQuery {
  modelId?: string;
  placement?: ActionPlacement;
  enabled?: boolean;
  limit: number;
  offset: number;
  withTotal: boolean;
}

function toActionDto(row: {
  id: string;
  app_id: string;
  model_id: string;
  script_id: string;
  name: string;
  label: string;
  placement: ActionPlacement;
  form_location: ActionFormLocation;
  variant: ActionVariant;
  required_permission: ActionPermission;
  allowed_roles: string[];
  visibility_expr: string | null;
  confirm_title: string | null;
  confirm_message: string | null;
  position: number;
  package_managed?: boolean;
  enabled: boolean;
  revision: number;
  created_by: string | null;
  updated_by: string | null;
  created_at: Date;
  updated_at: Date;
}): ActionDto {
  return {
    id: row.id,
    appId: row.app_id,
    modelId: row.model_id,
    scriptId: row.script_id,
    name: row.name,
    label: row.label,
    placement: row.placement,
    formLocation: row.form_location ?? "bar",
    variant: row.variant,
    requiredPermission: row.required_permission,
    allowedRoles: Array.isArray(row.allowed_roles) ? row.allowed_roles : [],
    visibilityExpr: row.visibility_expr,
    confirmTitle: row.confirm_title,
    confirmMessage: row.confirm_message,
    position: row.position,
    packageManaged: row.package_managed ?? false,
    enabled: row.enabled,
    revision: row.revision,
    createdBy: row.created_by,
    updatedBy: row.updated_by,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export class ActionService {
  constructor(private readonly db: DbClient) {}

  private async getActiveModelAndFields(modelId: string): Promise<{
    appId: string;
    activeFieldNames: Set<string>;
  }> {
    const model = await this.db
      .selectFrom("_sys_models")
      .select(["id", "app_id", "status"])
      .where("id", "=", modelId)
      .where("status", "=", "active")
      .executeTakeFirst();

    if (!model) {
      throw new ActionError("MODEL_NOT_FOUND", `Model "${modelId}" was not found`, 404);
    }

    const fields = await this.db
      .selectFrom("_sys_fields")
      .select(["api_name"])
      .where("model_id", "=", modelId)
      .where("status", "=", "active")
      .execute();

    return {
      appId: model.app_id,
      activeFieldNames: new Set(fields.map((f) => f.api_name)),
    };
  }

  private async validateActionScript(scriptId: string, appId: string): Promise<void> {
    const script = await this.db
      .selectFrom("_sys_scripts")
      .select(["id", "app_id", "trigger"])
      .where("id", "=", scriptId)
      .executeTakeFirst();

    if (!script) {
      throw new ActionError("SCRIPT_NOT_FOUND", `Script "${scriptId}" was not found`, 404);
    }
    if (script.app_id !== appId) {
      throw new ActionError(
        "INVALID_INPUT",
        `Script "${scriptId}" does not belong to app "${appId}"`,
        400,
      );
    }
    if (script.trigger !== "action") {
      throw new ActionError(
        "INVALID_INPUT",
        `Script "${scriptId}" must have trigger "action" (got "${script.trigger}")`,
        400,
      );
    }
  }

  private validateVisibilityExpr(expr: string | null, activeFieldNames: Set<string>): void {
    if (expr === null) {
      return;
    }
    try {
      const ast = parseExpression(expr);
      const refs = extractExpressionFieldRefs(ast);
      for (const ref of refs) {
        if (SYSTEM_FIELD_NAMES.has(ref)) {
          throw new ActionError(
            "INVALID_INPUT",
            `Visibility expression cannot reference system field "${ref}"`,
            400,
          );
        }
        if (!activeFieldNames.has(ref)) {
          throw new ActionError(
            "INVALID_INPUT",
            `Visibility expression references unknown field "${ref}"`,
            400,
          );
        }
      }
    } catch (err) {
      if (err instanceof ActionError) {
        throw err;
      }
      if (err instanceof ExpressionSyntaxError) {
        throw new ActionError("RULE_EXPRESSION_INVALID", err.message, 400);
      }
      throw err;
    }
  }

  async listActions(query: ListActionsQuery): Promise<{ data: ActionDto[]; total?: number }> {
    let q = this.db.selectFrom("_sys_actions").selectAll();
    let countQ = this.db
      .selectFrom("_sys_actions")
      .select((eb) => eb.fn.countAll<string>().as("cnt"));

    if (query.modelId !== undefined) {
      q = q.where("model_id", "=", query.modelId);
      countQ = countQ.where("model_id", "=", query.modelId);
    }
    if (query.placement !== undefined) {
      q = q.where("placement", "=", query.placement);
      countQ = countQ.where("placement", "=", query.placement);
    }
    if (query.enabled !== undefined) {
      q = q.where("enabled", "=", query.enabled);
      countQ = countQ.where("enabled", "=", query.enabled);
    }

    const rows = await q
      .orderBy("position", "asc")
      .orderBy("name", "asc")
      .limit(query.limit)
      .offset(query.offset)
      .execute();

    const data = rows.map(toActionDto);
    if (!query.withTotal) {
      return { data };
    }
    const countRow = await countQ.executeTakeFirst();
    const total = Number(countRow?.cnt ?? 0);
    return { data, total };
  }

  async getAction(actionId: string): Promise<ActionDto> {
    const row = await this.db
      .selectFrom("_sys_actions")
      .selectAll()
      .where("id", "=", actionId)
      .executeTakeFirst();

    if (!row) {
      throw new ActionError("ACTION_NOT_FOUND", `Action "${actionId}" was not found`, 404);
    }
    return toActionDto(row);
  }

  async createAction(input: CreateActionInput, actorId: string | null): Promise<ActionDto> {
    const { appId, activeFieldNames } = await this.getActiveModelAndFields(input.modelId);
    if (appId !== input.appId) {
      throw new ActionError(
        "INVALID_INPUT",
        `Model "${input.modelId}" does not belong to app "${input.appId}"`,
        400,
      );
    }

    await this.validateActionScript(input.scriptId, input.appId);
    const visibilityExpr = input.visibilityExpr ?? null;
    this.validateVisibilityExpr(visibilityExpr, activeFieldNames);

    const id = generateId();
    try {
      const inserted = await this.db
        .insertInto("_sys_actions")
        .values({
          id,
          app_id: input.appId,
          model_id: input.modelId,
          script_id: input.scriptId,
          name: input.name,
          label: input.label,
          placement: input.placement,
          form_location: input.formLocation,
          variant: input.variant,
          required_permission: input.requiredPermission,
          allowed_roles: JSON.stringify(input.allowedRoles) as unknown as string[],
          visibility_expr: visibilityExpr,
          confirm_title: input.confirmTitle ?? null,
          confirm_message: input.confirmMessage ?? null,
          position: input.position,
          enabled: input.enabled ?? true,
          revision: 1,
          created_by: actorId,
          updated_by: actorId,
        })
        .returningAll()
        .executeTakeFirstOrThrow();

      return toActionDto(inserted);
    } catch (err) {
      if (mapPgCode(err) === "23505") {
        throw new ActionError(
          "ACTION_NAME_TAKEN",
          `Action "${input.name}" already exists on this model`,
          409,
        );
      }
      throw err;
    }
  }

  async updateAction(
    actionId: string,
    input: UpdateActionInput,
    actorId: string | null,
  ): Promise<ActionDto> {
    const existing = await this.db
      .selectFrom("_sys_actions")
      .selectAll()
      .where("id", "=", actionId)
      .executeTakeFirst();

    if (!existing) {
      throw new ActionError("ACTION_NOT_FOUND", `Action "${actionId}" was not found`, 404);
    }

    assertPackageItemUnlocked(existing.package_managed, "action");

    const { activeFieldNames } = await this.getActiveModelAndFields(existing.model_id);
    if (input.scriptId !== undefined) {
      await this.validateActionScript(input.scriptId, existing.app_id);
    }
    const nextVisibilityExpr =
      input.visibilityExpr !== undefined ? input.visibilityExpr : existing.visibility_expr;
    this.validateVisibilityExpr(nextVisibilityExpr, activeFieldNames);

    const updated = await this.db
      .updateTable("_sys_actions")
      .set({
        ...(input.scriptId !== undefined ? { script_id: input.scriptId } : {}),
        ...(input.label !== undefined ? { label: input.label } : {}),
        ...(input.placement !== undefined ? { placement: input.placement } : {}),
        ...(input.formLocation !== undefined ? { form_location: input.formLocation } : {}),
        ...(input.variant !== undefined ? { variant: input.variant } : {}),
        ...(input.requiredPermission !== undefined
          ? { required_permission: input.requiredPermission }
          : {}),
        ...(input.allowedRoles !== undefined
          ? { allowed_roles: JSON.stringify(input.allowedRoles) as unknown as string[] }
          : {}),
        ...(input.visibilityExpr !== undefined ? { visibility_expr: input.visibilityExpr } : {}),
        ...(input.confirmTitle !== undefined ? { confirm_title: input.confirmTitle } : {}),
        ...(input.confirmMessage !== undefined ? { confirm_message: input.confirmMessage } : {}),
        ...(input.position !== undefined ? { position: input.position } : {}),
        ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
        revision: existing.revision + 1,
        updated_by: actorId,
        updated_at: new Date(),
      })
      .where("id", "=", actionId)
      .where("revision", "=", input.baseRevision)
      .returningAll()
      .executeTakeFirst();

    if (!updated) {
      throw new ActionError(
        "PLAN_STALE",
        `Action "${actionId}" was modified concurrently; refresh and retry`,
        409,
      );
    }

    return toActionDto(updated);
  }

  async deleteAction(actionId: string): Promise<void> {
    const existing = await this.db
      .selectFrom("_sys_actions")
      .select(["id", "package_managed"])
      .where("id", "=", actionId)
      .executeTakeFirst();

    if (!existing) {
      throw new ActionError("ACTION_NOT_FOUND", `Action "${actionId}" was not found`, 404);
    }

    assertPackageItemUnlocked(existing.package_managed, "action");

    await this.db.deleteFrom("_sys_actions").where("id", "=", actionId).execute();
  }
}
