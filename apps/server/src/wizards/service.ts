import type {
  CreateWizardInput,
  UpdateWizardInput,
  WizardDto,
  WizardField,
  WizardLaunchActionSummary,
} from "@erp/shared";
import type { DbClient } from "../db/client.js";
import { MetadataError } from "../metadata/errors.js";
import { validateFieldDefinition } from "../metadata/field-types.js";
import { generateId } from "../metadata/ids.js";
import { assertPackageItemUnlocked } from "../packages/locks.js";
import { compileScriptSource } from "../scripting/compiler.js";
import { WizardError } from "./errors.js";

function mapPgCode(err: unknown): string | undefined {
  if (typeof err === "object" && err !== null && "code" in err) {
    const code = (err as { code?: unknown }).code;
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
}

export interface ListWizardsQuery {
  appId?: string;
  enabled?: boolean;
  limit: number;
  offset: number;
  withTotal: boolean;
}

function toWizardDto(row: {
  id: string;
  app_id: string;
  script_id: string;
  name: string;
  title: string;
  description: string | null;
  submit_label: string | null;
  fields: WizardField[];
  allowed_roles: string[];
  package_managed?: boolean;
  enabled: boolean;
  revision: number;
  created_by: string | null;
  updated_by: string | null;
  created_at: Date;
  updated_at: Date;
}): WizardDto {
  return {
    id: row.id,
    appId: row.app_id,
    scriptId: row.script_id,
    name: row.name,
    title: row.title,
    description: row.description,
    submitLabel: row.submit_label,
    fields: Array.isArray(row.fields) ? row.fields : [],
    allowedRoles: Array.isArray(row.allowed_roles) ? row.allowed_roles : [],
    packageManaged: row.package_managed ?? false,
    enabled: row.enabled,
    revision: row.revision,
    createdBy: row.created_by,
    updatedBy: row.updated_by,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export class WizardService {
  constructor(private readonly db: DbClient) {}

  private async validateActionScript(scriptId: string, appId: string): Promise<void> {
    const script = await this.db
      .selectFrom("_sys_scripts")
      .select(["id", "app_id", "trigger"])
      .where("id", "=", scriptId)
      .executeTakeFirst();

    if (!script) {
      throw new WizardError("SCRIPT_NOT_FOUND", `Script "${scriptId}" was not found`, 404);
    }
    if (script.app_id !== appId) {
      throw new WizardError(
        "INVALID_INPUT",
        `Script "${scriptId}" does not belong to app "${appId}"`,
        400,
      );
    }
    if (script.trigger !== "action") {
      throw new WizardError(
        "INVALID_INPUT",
        `Wizard script "${scriptId}" must have trigger "action" (found "${script.trigger}")`,
        400,
      );
    }
  }

  private async validateFields(fields: readonly WizardField[]): Promise<WizardField[]> {
    const validated: WizardField[] = [];
    for (const field of fields) {
      try {
        const spec = validateFieldDefinition({
          apiName: field.apiName,
          label: field.label,
          type: field.type,
          required: field.required,
          unique: false,
          config: field.config,
        });
        if (spec.relation) {
          const target = await this.db
            .selectFrom("_sys_models")
            .select(["id", "status"])
            .where("id", "=", spec.relation.targetModelId)
            .where("status", "=", "active")
            .executeTakeFirst();
          if (!target) {
            throw new WizardError(
              "INVALID_FIELD_CONFIG",
              `Target model "${spec.relation.targetModelId}" for field "${field.apiName}" was not found`,
              400,
            );
          }
        }
        validated.push({
          apiName: field.apiName,
          label: field.label,
          type: field.type,
          required: field.required,
          config: spec.config,
        });
      } catch (err) {
        if (err instanceof MetadataError) {
          throw new WizardError("INVALID_FIELD_CONFIG", err.message, 400);
        }
        throw err;
      }
    }
    return validated;
  }

  async listWizards(query: ListWizardsQuery): Promise<{
    data: WizardDto[];
    page: { limit: number; offset: number; hasMore: boolean; total?: number };
  }> {
    let baseQuery = this.db.selectFrom("_sys_wizards").selectAll();
    if (query.appId !== undefined) {
      baseQuery = baseQuery.where("app_id", "=", query.appId);
    }
    if (query.enabled !== undefined) {
      baseQuery = baseQuery.where("enabled", "=", query.enabled);
    }

    const rows = await baseQuery
      .orderBy("name", "asc")
      .orderBy("id", "asc")
      .limit(query.limit + 1)
      .offset(query.offset)
      .execute();

    const hasMore = rows.length > query.limit;
    const sliced = hasMore ? rows.slice(0, query.limit) : rows;

    let total: number | undefined;
    if (query.withTotal) {
      let countQuery = this.db
        .selectFrom("_sys_wizards")
        .select((eb) => eb.fn.countAll<number>().as("total"));
      if (query.appId !== undefined) {
        countQuery = countQuery.where("app_id", "=", query.appId);
      }
      if (query.enabled !== undefined) {
        countQuery = countQuery.where("enabled", "=", query.enabled);
      }
      const countRow = await countQuery.executeTakeFirstOrThrow();
      total = Number(countRow.total);
    }

    return {
      data: sliced.map(toWizardDto),
      page: {
        limit: query.limit,
        offset: query.offset,
        hasMore,
        ...(total !== undefined ? { total } : {}),
      },
    };
  }

  async getWizard(id: string): Promise<WizardDto> {
    const row = await this.db
      .selectFrom("_sys_wizards")
      .selectAll()
      .where("id", "=", id)
      .executeTakeFirst();

    if (!row) {
      throw new WizardError("WIZARD_NOT_FOUND", `Wizard "${id}" was not found`, 404);
    }
    return toWizardDto(row);
  }

  async createWizard(input: CreateWizardInput, actorId: string | null): Promise<WizardDto> {
    const app = await this.db
      .selectFrom("_sys_apps")
      .select(["id"])
      .where("id", "=", input.appId)
      .executeTakeFirst();

    if (!app) {
      throw new WizardError("APP_NOT_FOUND", `App "${input.appId}" was not found`, 404);
    }

    await this.validateActionScript(input.scriptId, input.appId);
    const validatedFields = await this.validateFields(input.fields);
    const launchButton = input.launchButton;
    let launchScriptName: string | null = null;
    let launchSourceTs: string | null = null;
    let launchCompiledJs: string | null = null;

    if (launchButton) {
      const targetModel = await this.db
        .selectFrom("_sys_models")
        .select(["id", "app_id", "status", "package_managed"])
        .where("id", "=", launchButton.modelId)
        .executeTakeFirst();

      if (!targetModel || targetModel.status !== "active") {
        throw new WizardError(
          "INVALID_INPUT",
          `Target model "${launchButton.modelId}" was not found`,
          404,
        );
      }
      if (targetModel.app_id !== input.appId) {
        throw new WizardError(
          "INVALID_INPUT",
          `Target model "${launchButton.modelId}" does not belong to app "${input.appId}"`,
          400,
        );
      }
      assertPackageItemUnlocked(targetModel.package_managed, "model");

      launchScriptName = `open_${input.name}`;
      launchSourceTs = `ui.openWizard(${JSON.stringify(input.name)}, { title: ${JSON.stringify(input.title)}, initialValues: { record_id: ctx.record?.id } });\n`;
      launchCompiledJs = await compileScriptSource(launchSourceTs, {
        trigger: "action",
        selfLibraryName: launchScriptName,
      });
    }

    const wizardId = generateId();

    try {
      return await this.db.transaction().execute(async (trx) => {
        const inserted = await trx
          .insertInto("_sys_wizards")
          .values({
            id: wizardId,
            app_id: input.appId,
            script_id: input.scriptId,
            name: input.name,
            title: input.title,
            description: input.description ?? null,
            submit_label: input.submitLabel ?? null,
            fields: JSON.stringify(validatedFields) as unknown as WizardField[],
            allowed_roles: JSON.stringify(input.allowedRoles) as unknown as string[],
            enabled: input.enabled ?? true,
            revision: 1,
            created_by: actorId,
            updated_by: actorId,
          })
          .returningAll()
          .executeTakeFirstOrThrow();

        const dto = toWizardDto(inserted);

        if (launchButton && launchScriptName && launchSourceTs && launchCompiledJs) {
          const launchScriptId = generateId();
          const launchVersionId = generateId();
          const launchActionId = generateId();

          await trx
            .insertInto("_sys_scripts")
            .values({
              id: launchScriptId,
              app_id: input.appId,
              model_id: launchButton.modelId,
              name: launchScriptName,
              label: launchButton.label,
              trigger: "action",
              watch_fields: null,
              source_ts: launchSourceTs,
              compiled_js: launchCompiledJs,
              enabled: true,
              revision: 1,
              created_by: actorId,
              updated_by: actorId,
            })
            .execute();

          await trx
            .insertInto("_sys_script_versions")
            .values({
              id: launchVersionId,
              script_id: launchScriptId,
              revision: 1,
              source_ts: launchSourceTs,
              compiled_js: launchCompiledJs,
              created_by: actorId,
            })
            .execute();

          await trx
            .insertInto("_sys_actions")
            .values({
              id: launchActionId,
              app_id: input.appId,
              model_id: launchButton.modelId,
              script_id: launchScriptId,
              name: launchScriptName,
              label: launchButton.label,
              placement: launchButton.placement,
              form_location: "bar",
              variant: launchButton.variant,
              required_permission: "read",
              allowed_roles: JSON.stringify(input.allowedRoles) as unknown as string[],
              visibility_expr: null,
              confirm_title: null,
              confirm_message: null,
              position: 100,
              enabled: true,
              revision: 1,
              created_by: actorId,
              updated_by: actorId,
            })
            .execute();

          const launchAction: WizardLaunchActionSummary = {
            actionId: launchActionId,
            scriptId: launchScriptId,
            scriptName: launchScriptName,
            modelId: launchButton.modelId,
            label: launchButton.label,
            placement: launchButton.placement,
            variant: launchButton.variant,
          };

          return { ...dto, launchAction };
        }

        return dto;
      });
    } catch (err) {
      if (mapPgCode(err) === "23505") {
        const pgErr = err as { constraint?: unknown; detail?: unknown };
        const constraint = typeof pgErr.constraint === "string" ? pgErr.constraint : "";
        const detail = typeof pgErr.detail === "string" ? pgErr.detail : "";
        if (constraint.includes("scripts") || detail.includes(`open_${input.name}`)) {
          throw new WizardError(
            "WIZARD_SCRIPT_NAME_TAKEN",
            `Launch script "open_${input.name}" already exists in this app`,
            409,
          );
        }
        throw new WizardError(
          "WIZARD_NAME_TAKEN",
          `Wizard "${input.name}" already exists in this app`,
          409,
        );
      }
      throw err;
    }
  }

  async updateWizard(
    id: string,
    input: UpdateWizardInput,
    actorId: string | null,
  ): Promise<WizardDto> {
    const existing = await this.db
      .selectFrom("_sys_wizards")
      .selectAll()
      .where("id", "=", id)
      .executeTakeFirst();

    if (!existing) {
      throw new WizardError("WIZARD_NOT_FOUND", `Wizard "${id}" was not found`, 404);
    }

    assertPackageItemUnlocked(existing.package_managed, "wizard");

    if (existing.revision !== input.baseRevision) {
      throw new WizardError(
        "PLAN_STALE",
        `Wizard revision mismatch: expected ${input.baseRevision}, found ${existing.revision}`,
        409,
      );
    }

    if (input.scriptId !== undefined) {
      await this.validateActionScript(input.scriptId, existing.app_id);
    }

    const validatedFields =
      input.fields !== undefined ? await this.validateFields(input.fields) : undefined;

    const updated = await this.db
      .updateTable("_sys_wizards")
      .set({
        script_id: input.scriptId ?? existing.script_id,
        title: input.title ?? existing.title,
        description: input.description !== undefined ? input.description : existing.description,
        submit_label: input.submitLabel !== undefined ? input.submitLabel : existing.submit_label,
        fields:
          validatedFields !== undefined
            ? (JSON.stringify(validatedFields) as unknown as WizardField[])
            : (JSON.stringify(existing.fields) as unknown as WizardField[]),
        allowed_roles:
          input.allowedRoles !== undefined
            ? (JSON.stringify(input.allowedRoles) as unknown as string[])
            : (JSON.stringify(existing.allowed_roles) as unknown as string[]),
        enabled: input.enabled !== undefined ? input.enabled : existing.enabled,
        revision: existing.revision + 1,
        updated_by: actorId,
        updated_at: new Date(),
      })
      .where("id", "=", id)
      .where("revision", "=", input.baseRevision)
      .returningAll()
      .executeTakeFirst();

    if (!updated) {
      throw new WizardError("PLAN_STALE", "Wizard was modified concurrently", 409);
    }

    return toWizardDto(updated);
  }

  async deleteWizard(id: string): Promise<void> {
    const existing = await this.db
      .selectFrom("_sys_wizards")
      .select(["id", "package_managed"])
      .where("id", "=", id)
      .executeTakeFirst();

    if (!existing) {
      throw new WizardError("WIZARD_NOT_FOUND", `Wizard "${id}" was not found`, 404);
    }

    assertPackageItemUnlocked(existing.package_managed, "wizard");

    await this.db.deleteFrom("_sys_wizards").where("id", "=", id).execute();
  }
}
