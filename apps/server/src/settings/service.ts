import { randomUUID } from "node:crypto";
import {
  type AppSettingsResponseDto,
  type AuthUser,
  CreateSettingDefinitionInputSchema,
  type ModelSettingsGroupDto,
  type ResolvedSettingDto,
  type SettingDefinitionDto,
  type SettingOption,
  UpdateAppSettingsValuesInputSchema,
  UpdateSettingDefinitionInputSchema,
  validateSettingValue,
} from "@erp/shared";
import type { DbClient } from "../db/client.js";
import { AppSettingError } from "./errors.js";

function isBuilderOrAdmin(actor: AuthUser): boolean {
  return actor.roles.includes("admin") || actor.roles.includes("builder");
}

function normalizeOptions(raw: unknown): SettingOption[] {
  if (!Array.isArray(raw)) return [];
  return raw as SettingOption[];
}

export class AppSettingsService {
  constructor(private readonly db: DbClient) {}

  async listDefinitions(appId: string, modelId?: string): Promise<SettingDefinitionDto[]> {
    const app = await this.db
      .selectFrom("_sys_apps")
      .select(["id"])
      .where("id", "=", appId)
      .executeTakeFirst();

    if (!app) {
      throw new AppSettingError("APP_NOT_FOUND", `App "${appId}" not found`, 404);
    }

    let query = this.db
      .selectFrom("_sys_setting_definitions as sd")
      .leftJoin("_sys_models as m", "m.id", "sd.model_id")
      .select([
        "sd.id",
        "sd.app_id",
        "sd.model_id",
        "m.api_name as model_api_name",
        "m.label as model_label",
        "sd.key",
        "sd.label",
        "sd.label_ar",
        "sd.description",
        "sd.field_type",
        "sd.options_json",
        "sd.default_value_json",
        "sd.group_name",
        "sd.sequence",
        "sd.package_managed",
      ])
      .where("sd.app_id", "=", appId);

    if (modelId !== undefined) {
      query = query.where("sd.model_id", "=", modelId);
    }

    const rows = await query.orderBy("sd.sequence", "asc").orderBy("sd.key", "asc").execute();

    return rows.map((r) => ({
      id: r.id,
      appId: r.app_id,
      modelId: r.model_id,
      modelApiName: r.model_api_name ?? null,
      modelLabel: r.model_label ?? null,
      key: r.key,
      label: r.label,
      labelAr: r.label_ar,
      description: r.description,
      fieldType: r.field_type,
      options: normalizeOptions(r.options_json),
      defaultValue: r.default_value_json ?? null,
      groupName: r.group_name,
      sequence: r.sequence,
      packageManaged: r.package_managed,
    }));
  }

  async createDefinition(appId: string, rawInput: unknown): Promise<SettingDefinitionDto> {
    const parsed = CreateSettingDefinitionInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new AppSettingError(
        "INVALID_INPUT",
        parsed.error.issues[0]?.message ?? "Invalid setting definition input",
        400,
      );
    }
    const input = parsed.data;

    const app = await this.db
      .selectFrom("_sys_apps")
      .select(["id"])
      .where("id", "=", appId)
      .executeTakeFirst();
    if (!app) {
      throw new AppSettingError("APP_NOT_FOUND", `App "${appId}" not found`, 404);
    }

    const targetModelId = input.modelId ?? null;
    if (targetModelId !== null) {
      const model = await this.db
        .selectFrom("_sys_models")
        .select(["id"])
        .where("id", "=", targetModelId)
        .where("app_id", "=", appId)
        .where("status", "!=", "archived")
        .executeTakeFirst();
      if (!model) {
        throw new AppSettingError(
          "MODEL_NOT_FOUND",
          `Model "${targetModelId}" not found in app "${appId}"`,
          404,
        );
      }
    }

    if (input.defaultValue !== undefined && input.defaultValue !== null) {
      const valErr = validateSettingValue(input.fieldType, input.options, input.defaultValue);
      if (valErr) {
        throw new AppSettingError("SETTING_VALUE_INVALID", valErr, 400);
      }
    }

    let dupQuery = this.db
      .selectFrom("_sys_setting_definitions")
      .select(["id"])
      .where("app_id", "=", appId)
      .where("key", "=", input.key);
    dupQuery =
      targetModelId === null
        ? dupQuery.where("model_id", "is", null)
        : dupQuery.where("model_id", "=", targetModelId);
    const dup = await dupQuery.executeTakeFirst();
    if (dup) {
      throw new AppSettingError(
        "SETTING_KEY_DUPLICATE",
        `Setting key "${input.key}" already exists for this scope`,
        409,
      );
    }

    const id = `sd_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
    await this.db
      .insertInto("_sys_setting_definitions")
      .values({
        id,
        app_id: appId,
        model_id: targetModelId,
        key: input.key,
        label: input.label,
        label_ar: input.labelAr ?? null,
        description: input.description ?? null,
        field_type: input.fieldType,
        options_json: JSON.stringify(input.options) as unknown as SettingOption[],
        default_value_json:
          input.defaultValue === undefined ? null : JSON.stringify(input.defaultValue),
        group_name: input.groupName ?? null,
        sequence: input.sequence,
        package_managed: false,
      })
      .execute();

    const list = await this.listDefinitions(appId);
    const created = list.find((d) => d.id === id);
    if (!created) {
      throw new AppSettingError("INTERNAL_ERROR", "Failed to load created setting definition", 500);
    }
    return created;
  }

  async updateDefinition(definitionId: string, rawInput: unknown): Promise<SettingDefinitionDto> {
    const parsed = UpdateSettingDefinitionInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new AppSettingError(
        "INVALID_INPUT",
        parsed.error.issues[0]?.message ?? "Invalid setting definition update",
        400,
      );
    }
    const input = parsed.data;

    const existing = await this.db
      .selectFrom("_sys_setting_definitions")
      .selectAll()
      .where("id", "=", definitionId)
      .executeTakeFirst();
    if (!existing) {
      throw new AppSettingError(
        "SETTING_DEFINITION_NOT_FOUND",
        `Setting definition "${definitionId}" not found`,
        404,
      );
    }

    const nextFieldType = input.fieldType ?? existing.field_type;
    const nextOptions = input.options ?? normalizeOptions(existing.options_json);
    const nextDefault =
      input.defaultValue !== undefined ? input.defaultValue : existing.default_value_json;

    if (nextDefault !== undefined && nextDefault !== null) {
      const valErr = validateSettingValue(nextFieldType, nextOptions, nextDefault);
      if (valErr) {
        throw new AppSettingError("SETTING_VALUE_INVALID", valErr, 400);
      }
    }

    await this.db
      .updateTable("_sys_setting_definitions")
      .set({
        ...(input.label !== undefined ? { label: input.label } : {}),
        ...(input.labelAr !== undefined ? { label_ar: input.labelAr } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.fieldType !== undefined ? { field_type: input.fieldType } : {}),
        ...(input.options !== undefined
          ? { options_json: JSON.stringify(input.options) as unknown as SettingOption[] }
          : {}),
        ...(input.defaultValue !== undefined
          ? {
              default_value_json:
                input.defaultValue === null ? null : JSON.stringify(input.defaultValue),
            }
          : {}),
        ...(input.groupName !== undefined ? { group_name: input.groupName } : {}),
        ...(input.sequence !== undefined ? { sequence: input.sequence } : {}),
        updated_at: new Date(),
      })
      .where("id", "=", definitionId)
      .execute();

    const list = await this.listDefinitions(existing.app_id);
    const updated = list.find((d) => d.id === definitionId);
    if (!updated) {
      throw new AppSettingError("SETTING_DEFINITION_NOT_FOUND", "Setting definition missing", 404);
    }
    return updated;
  }

  async deleteDefinition(definitionId: string): Promise<void> {
    const existing = await this.db
      .selectFrom("_sys_setting_definitions")
      .select(["id"])
      .where("id", "=", definitionId)
      .executeTakeFirst();
    if (!existing) {
      throw new AppSettingError(
        "SETTING_DEFINITION_NOT_FOUND",
        `Setting definition "${definitionId}" not found`,
        404,
      );
    }
    await this.db.deleteFrom("_sys_setting_definitions").where("id", "=", definitionId).execute();
  }

  private async assertUserHasAppAccess(appId: string, actor: AuthUser): Promise<void> {
    if (isBuilderOrAdmin(actor)) return;
    if (actor.roles.length === 0) {
      throw new AppSettingError("PERMISSION_DENIED", "Access denied to app settings", 403);
    }
    const readable = await this.db
      .selectFrom("_sys_permissions as p")
      .innerJoin("_sys_models as m", "m.id", "p.model_id")
      .select(["p.model_id"])
      .where("m.app_id", "=", appId)
      .where("m.status", "!=", "archived")
      .where("p.role", "in", actor.roles)
      .where("p.can_read", "=", true)
      .limit(1)
      .executeTakeFirst();
    if (!readable) {
      throw new AppSettingError("PERMISSION_DENIED", "Access denied to app settings", 403);
    }
  }

  async getAppSettings(
    appSlug: string,
    actor: AuthUser,
    companyId: string | null,
  ): Promise<AppSettingsResponseDto> {
    const app = await this.db
      .selectFrom("_sys_apps")
      .select(["id", "api_name", "label"])
      .where("api_name", "=", appSlug)
      .executeTakeFirst();

    if (!app) {
      throw new AppSettingError("APP_NOT_FOUND", `App "${appSlug}" not found`, 404);
    }

    await this.assertUserHasAppAccess(app.id, actor);

    const defs = await this.listDefinitions(app.id);
    const defIds = defs.map((d) => d.id);

    const companyValues = new Map<string, unknown>();
    const globalValues = new Map<string, unknown>();

    if (defIds.length > 0) {
      const valueRows = await this.db
        .selectFrom("_sys_setting_values")
        .select(["definition_id", "company_id", "value_json"])
        .where("definition_id", "in", defIds)
        .where((eb) =>
          companyId
            ? eb.or([eb("company_id", "=", companyId), eb("company_id", "is", null)])
            : eb("company_id", "is", null),
        )
        .execute();

      for (const row of valueRows) {
        if (row.company_id !== null && row.company_id === companyId) {
          companyValues.set(row.definition_id, row.value_json ?? null);
        } else if (row.company_id === null) {
          globalValues.set(row.definition_id, row.value_json ?? null);
        }
      }
    }

    const resolveDef = (def: SettingDefinitionDto): ResolvedSettingDto => {
      if (companyValues.has(def.id)) {
        return {
          ...def,
          value: companyValues.get(def.id) ?? null,
          isOverridden: true,
          resolvedScope: "company",
        };
      }
      if (globalValues.has(def.id)) {
        return {
          ...def,
          value: globalValues.get(def.id) ?? null,
          isOverridden: true,
          resolvedScope: "global",
        };
      }
      return {
        ...def,
        value: def.defaultValue ?? null,
        isOverridden: false,
        resolvedScope: "default",
      };
    };

    const appSettings: ResolvedSettingDto[] = [];
    const byModel = new Map<string, ModelSettingsGroupDto>();

    for (const def of defs) {
      const resolved = resolveDef(def);
      if (!def.modelId) {
        appSettings.push(resolved);
      } else {
        let group = byModel.get(def.modelId);
        if (!group) {
          group = {
            modelId: def.modelId,
            modelApiName: def.modelApiName ?? def.modelId,
            modelLabel: def.modelLabel ?? def.modelApiName ?? def.modelId,
            settings: [],
          };
          byModel.set(def.modelId, group);
        }
        group.settings.push(resolved);
      }
    }

    const modelSettings = [...byModel.values()].sort((a, b) =>
      a.modelLabel.localeCompare(b.modelLabel),
    );

    return {
      appId: app.id,
      appSlug: app.api_name,
      appLabel: app.label,
      canEdit: isBuilderOrAdmin(actor),
      appSettings,
      modelSettings,
    };
  }

  async updateAppSettingsValues(
    appSlug: string,
    rawInput: unknown,
    actor: AuthUser,
    companyId: string | null,
  ): Promise<AppSettingsResponseDto> {
    if (!isBuilderOrAdmin(actor)) {
      throw new AppSettingError(
        "PERMISSION_DENIED",
        "Only admins and builders can modify app settings",
        403,
      );
    }

    const parsed = UpdateAppSettingsValuesInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new AppSettingError(
        "INVALID_INPUT",
        parsed.error.issues[0]?.message ?? "Invalid setting values payload",
        400,
      );
    }
    const input = parsed.data;

    if (input.scope === "company" && !companyId) {
      throw new AppSettingError(
        "INVALID_COMPANY_ID",
        "Active company is required for company-scoped settings",
        400,
      );
    }

    const app = await this.db
      .selectFrom("_sys_apps")
      .select(["id"])
      .where("api_name", "=", appSlug)
      .executeTakeFirst();
    if (!app) {
      throw new AppSettingError("APP_NOT_FOUND", `App "${appSlug}" not found`, 404);
    }

    const defs = await this.listDefinitions(app.id);
    const defsById = new Map(defs.map((d) => [d.id, d]));

    const targetCompanyId = input.scope === "global" ? null : companyId;

    await this.db.transaction().execute(async (trx) => {
      for (const entry of input.values) {
        const def = defsById.get(entry.definitionId);
        if (!def) {
          throw new AppSettingError(
            "SETTING_DEFINITION_NOT_FOUND",
            `Setting definition "${entry.definitionId}" not found in app "${appSlug}"`,
            404,
          );
        }

        let existingQuery = trx
          .selectFrom("_sys_setting_values")
          .select(["id"])
          .where("definition_id", "=", def.id);
        existingQuery =
          targetCompanyId === null
            ? existingQuery.where("company_id", "is", null)
            : existingQuery.where("company_id", "=", targetCompanyId);
        const existingRow = await existingQuery.executeTakeFirst();

        if (entry.reset) {
          if (existingRow) {
            await trx.deleteFrom("_sys_setting_values").where("id", "=", existingRow.id).execute();
          }
          continue;
        }

        const valErr = validateSettingValue(def.fieldType, def.options, entry.value);
        if (valErr) {
          throw new AppSettingError(
            "SETTING_VALUE_INVALID",
            `Invalid value for setting "${def.key}": ${valErr}`,
            400,
          );
        }

        const jsonPayload =
          entry.value === null || entry.value === undefined ? null : JSON.stringify(entry.value);

        if (existingRow) {
          await trx
            .updateTable("_sys_setting_values")
            .set({
              value_json: jsonPayload,
              updated_by: actor.id,
              updated_at: new Date(),
            })
            .where("id", "=", existingRow.id)
            .execute();
        } else {
          await trx
            .insertInto("_sys_setting_values")
            .values({
              definition_id: def.id,
              company_id: targetCompanyId,
              value_json: jsonPayload,
              updated_by: actor.id,
            })
            .execute();
        }
      }
    });

    return this.getAppSettings(appSlug, actor, companyId);
  }

  /**
   * Read-only lookup for QuickJS `settings.get(key, modelSlug?)` host bridge.
   */
  async getSettingValueForScript(
    appId: string,
    companyId: string | null,
    key: string,
    modelSlug?: string,
  ): Promise<unknown> {
    let modelId: string | null = null;
    if (modelSlug !== undefined && modelSlug !== "") {
      const model = await this.db
        .selectFrom("_sys_models")
        .select(["id"])
        .where("app_id", "=", appId)
        .where("api_name", "=", modelSlug)
        .where("status", "!=", "archived")
        .executeTakeFirst();
      if (!model) {
        return null;
      }
      modelId = model.id;
    }

    let defQuery = this.db
      .selectFrom("_sys_setting_definitions")
      .select(["id", "default_value_json"])
      .where("app_id", "=", appId)
      .where("key", "=", key);
    defQuery =
      modelId === null
        ? defQuery.where("model_id", "is", null)
        : defQuery.where("model_id", "=", modelId);

    const def = await defQuery.executeTakeFirst();
    if (!def) {
      return null;
    }

    const valueRows = await this.db
      .selectFrom("_sys_setting_values")
      .select(["company_id", "value_json"])
      .where("definition_id", "=", def.id)
      .where((eb) =>
        companyId
          ? eb.or([eb("company_id", "=", companyId), eb("company_id", "is", null)])
          : eb("company_id", "is", null),
      )
      .execute();

    if (companyId) {
      const companyRow = valueRows.find((r) => r.company_id === companyId);
      if (companyRow) {
        return companyRow.value_json ?? null;
      }
    }
    const globalRow = valueRows.find((r) => r.company_id === null);
    if (globalRow) {
      return globalRow.value_json ?? null;
    }
    return def.default_value_json ?? null;
  }
}
