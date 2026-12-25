import {
  type AppDto,
  type CreateAppInput,
  CreateAppInputSchema,
  type CreateModelInput,
  CreateModelInputSchema,
  type ModelDto,
  type ModelWithFieldsDto,
  type UpdateAppInput,
  UpdateAppInputSchema,
} from "@erp/shared";
import { sql } from "kysely";
import type { DbClient } from "../db/client.js";
import { assertAppUnlocked } from "../packages/locks.js";
import { validateAppIconConfig } from "./app-icon.js";
import {
  type DdlFieldPlanInput,
  type DdlStatement,
  planCreateAppSchema,
  planCreateModel,
} from "./ddl.js";
import { MetadataError } from "./errors.js";
import {
  assertValidModelFormulas,
  assertValidModelRelatedFields,
  validateFieldDefinition,
  verifyFieldSequences,
} from "./field-types.js";
import { generateId, physicalJunctionTableName } from "./ids.js";
import { validateApiName } from "./names.js";
import {
  type DbExecutor,
  findAppByApiName,
  findAppById,
  findModelById,
  getModelWithFields,
  type InsertFieldParams,
  type InsertRelationParams,
  insertApp,
  insertChangeLog,
  insertFields,
  insertModel,
  insertRelations,
  listApps as repoListApps,
  listModelsByAppId,
} from "./repository.js";

const DDL_ADVISORY_LOCK_KEY = 7357001;

async function acquireDdlLock(trx: DbExecutor): Promise<void> {
  await sql`SELECT pg_advisory_xact_lock(${DDL_ADVISORY_LOCK_KEY})`.execute(trx);
}

export interface CreateAppHooks {
  onAfterCatalogInsert?: () => Promise<void>;
}

export interface CreateModelHooks {
  onBeforeDdlStatement?: (stmt: DdlStatement, index: number) => Promise<void>;
  appliedBy?: string | null;
}

async function executeDdlStatements(
  trx: DbExecutor,
  statements: DdlStatement[],
  onBeforeStatement?: (stmt: DdlStatement, index: number) => Promise<void>,
): Promise<void> {
  for (let i = 0; i < statements.length; i += 1) {
    const stmt = statements[i];
    if (!stmt) {
      continue;
    }
    if (onBeforeStatement) {
      await onBeforeStatement(stmt, i);
    }
    await sql.raw(stmt.sql).execute(trx);
  }
}

export class MetadataService {
  constructor(private readonly db: DbClient) {}

  async createApp(input: CreateAppInput, hooks?: CreateAppHooks): Promise<AppDto> {
    const parsed = CreateAppInputSchema.safeParse(input);
    if (!parsed.success) {
      if (typeof input.apiName === "string") {
        validateApiName(input.apiName, "app");
      }
      const msg = parsed.error.issues.map((i) => i.message).join("; ");
      throw new MetadataError("INVALID_INPUT", msg);
    }

    validateApiName(parsed.data.apiName, "app");

    return this.db.transaction().execute(async (trx) => {
      await acquireDdlLock(trx);

      const existing = await findAppByApiName(trx, parsed.data.apiName);
      if (existing) {
        throw new MetadataError(
          "APP_NAME_TAKEN",
          `App with api_name "${parsed.data.apiName}" already exists`,
        );
      }

      const validatedIconConfig =
        parsed.data.iconConfig !== undefined ? validateAppIconConfig(parsed.data.iconConfig) : null;

      const appId = generateId();
      const app = await insertApp(trx, {
        id: appId,
        apiName: parsed.data.apiName,
        label: parsed.data.label,
        ...(validatedIconConfig !== null ? { iconConfig: validatedIconConfig } : {}),
      });

      if (hooks?.onAfterCatalogInsert) {
        await hooks.onAfterCatalogInsert();
      }

      const ddl = planCreateAppSchema(appId);
      await executeDdlStatements(trx, ddl);

      return app;
    });
  }

  async listApps(): Promise<AppDto[]> {
    return repoListApps(this.db);
  }

  async getApp(appId: string): Promise<AppDto> {
    const app = await findAppById(this.db, appId);
    if (!app) {
      throw new MetadataError("APP_NOT_FOUND", `App "${appId}" not found`);
    }
    return app;
  }

  async updateApp(
    appId: string,
    rawInput: UpdateAppInput,
    appliedBy: string | null = null,
  ): Promise<AppDto> {
    const parsed = UpdateAppInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      const msg = parsed.error.issues.map((i) => i.message).join("; ");
      throw new MetadataError("INVALID_INPUT", msg);
    }

    const validatedIconConfig =
      parsed.data.iconConfig !== undefined
        ? validateAppIconConfig(parsed.data.iconConfig)
        : undefined;

    return this.db.transaction().execute(async (trx) => {
      await acquireDdlLock(trx);

      const existing = await findAppById(trx, appId);
      if (!existing) {
        throw new MetadataError("APP_NOT_FOUND", `App "${appId}" not found`);
      }

      await assertAppUnlocked(trx, appId, "update");

      const nextLabel = parsed.data.label ?? existing.label;
      const nextIconConfig =
        validatedIconConfig !== undefined ? validatedIconConfig : (existing.iconConfig ?? null);
      let nextDefaultDashboardId = existing.defaultDashboardId ?? null;

      if (parsed.data.defaultDashboardId !== undefined) {
        if (parsed.data.defaultDashboardId === null) {
          nextDefaultDashboardId = null;
        } else {
          const dashboardRow = await trx
            .selectFrom("_sys_dashboards")
            .select(["id", "app_id", "enabled"])
            .where("id", "=", parsed.data.defaultDashboardId)
            .executeTakeFirst();
          if (!dashboardRow) {
            throw new MetadataError(
              "INVALID_INPUT",
              `Dashboard "${parsed.data.defaultDashboardId}" not found`,
            );
          }
          if (dashboardRow.app_id !== appId) {
            throw new MetadataError(
              "INVALID_INPUT",
              `Dashboard "${parsed.data.defaultDashboardId}" does not belong to app "${existing.apiName}"`,
            );
          }
          if (!dashboardRow.enabled) {
            throw new MetadataError(
              "INVALID_INPUT",
              `Dashboard "${parsed.data.defaultDashboardId}" is disabled and cannot be set as the main screen`,
            );
          }
          nextDefaultDashboardId = dashboardRow.id;
        }
      }

      await trx
        .updateTable("_sys_apps")
        .set({
          label: nextLabel,
          icon_config: nextIconConfig,
          default_dashboard_id: nextDefaultDashboardId,
        })
        .where("id", "=", appId)
        .execute();

      const updated = await findAppById(trx, appId);
      if (!updated) {
        throw new MetadataError("APP_NOT_FOUND", `App "${appId}" not found`);
      }

      await insertChangeLog(trx, {
        id: generateId(),
        appId,
        modelId: null,
        revisionFrom: 0,
        revisionTo: 0,
        planHash: "update_app",
        highestClass: "metadata_only",
        steps: [
          {
            id: "s1",
            op: "update_app",
            class: "metadata_only",
            description: `Update app "${existing.apiName}" (${existing.label} -> ${nextLabel})`,
            sql: [],
          },
        ],
        appliedBy,
      });

      return updated;
    });
  }

  async createModel(
    appId: string,
    input: CreateModelInput,
    hooks?: CreateModelHooks,
  ): Promise<ModelWithFieldsDto> {
    const parsed = CreateModelInputSchema.safeParse(input);
    if (!parsed.success) {
      if (typeof input.apiName === "string") {
        validateApiName(input.apiName, "model");
      }
      const msg = parsed.error.issues.map((i) => i.message).join("; ");
      throw new MetadataError("INVALID_INPUT", msg);
    }

    validateApiName(parsed.data.apiName, "model");

    const seenFieldNames = new Set<string>();
    const validatedFields = parsed.data.fields.map((field, position) => {
      validateApiName(field.apiName, "field");
      if (seenFieldNames.has(field.apiName)) {
        throw new MetadataError(
          "FIELD_NAME_TAKEN",
          `Duplicate field api_name "${field.apiName}" in model "${parsed.data.apiName}"`,
        );
      }
      seenFieldNames.add(field.apiName);

      const validated = validateFieldDefinition(field);
      return {
        id: generateId(),
        input: field,
        validated,
        position,
      };
    });

    assertValidModelFormulas(
      validatedFields.map((f) => ({
        apiName: f.input.apiName,
        type: f.validated.type,
        config: f.validated.config,
      })),
    );
    assertValidModelRelatedFields(
      validatedFields.map((f) => ({
        apiName: f.input.apiName,
        type: f.validated.type,
        config: f.validated.config,
      })),
    );

    return this.db.transaction().execute(async (trx) => {
      await acquireDdlLock(trx);

      const app = await findAppById(trx, appId);
      if (!app) {
        throw new MetadataError("APP_NOT_FOUND", `App "${appId}" not found`);
      }

      await verifyFieldSequences(
        trx,
        appId,
        validatedFields.map((f) => ({ apiName: f.input.apiName, config: f.validated.config })),
      );

      const existingModel = await trx
        .selectFrom("_sys_models")
        .select("id")
        .where("app_id", "=", appId)
        .where("api_name", "=", parsed.data.apiName)
        .where("status", "=", "active")
        .executeTakeFirst();

      if (existingModel) {
        throw new MetadataError(
          "MODEL_NAME_TAKEN",
          `Model "${parsed.data.apiName}" already exists in app "${app.apiName}"`,
        );
      }

      const modelId = generateId();
      await insertModel(trx, {
        id: modelId,
        appId,
        apiName: parsed.data.apiName,
        label: parsed.data.label,
        scope: parsed.data.scope,
        revision: 1,
      });

      const fieldRows: InsertFieldParams[] = [];
      const relationRows: InsertRelationParams[] = [];
      const ddlFields: DdlFieldPlanInput[] = [];

      for (const item of validatedFields) {
        let resolvedRelation: DdlFieldPlanInput["relation"];
        let storedConfig = item.validated.config;

        if (item.validated.relation) {
          const requestedTargetId = item.validated.relation.targetModelId;
          let targetAppId: string;
          let targetModelId: string;
          let targetScope: "shared" | "company";

          if (requestedTargetId === "self") {
            targetAppId = appId;
            targetModelId = modelId;
            targetScope = parsed.data.scope;
            storedConfig = { ...storedConfig, targetModelId: modelId };
          } else {
            const targetModel = await findModelById(trx, requestedTargetId);
            if (!targetModel || targetModel.status !== "active") {
              throw new MetadataError(
                "RELATION_TARGET_NOT_FOUND",
                `Relation target model "${requestedTargetId}" not found`,
              );
            }
            if (parsed.data.scope === "shared" && targetModel.scope === "company") {
              throw new MetadataError(
                "SHARED_REFERENCES_COMPANY_MODEL",
                `Shared model "${parsed.data.apiName}" cannot have a relation targeting company-scoped model "${targetModel.apiName}"`,
              );
            }
            targetAppId = targetModel.appId;
            targetModelId = targetModel.id;
            targetScope = targetModel.scope;
          }

          let junctionTable: string | null = null;
          let inverseFieldId: string | null = null;

          if (item.validated.relation.kind === "one_to_many") {
            inverseFieldId = item.validated.relation.inverseFieldId ?? null;
            if (!inverseFieldId) {
              throw new MetadataError(
                "INVALID_FIELD_CONFIG",
                `one_to_many field "${item.input.apiName}" requires inverseFieldId`,
              );
            }
            const invField = await trx
              .selectFrom("_sys_fields as f")
              .innerJoin("_sys_relations as r", "r.field_id", "f.id")
              .select(["f.id", "f.type", "r.target_model_id"])
              .where("f.id", "=", inverseFieldId)
              .where("f.model_id", "=", targetModelId)
              .where("f.status", "=", "active")
              .executeTakeFirst();
            if (
              !invField ||
              invField.type !== "many_to_one" ||
              invField.target_model_id !== modelId
            ) {
              throw new MetadataError(
                "INVALID_FIELD_CONFIG",
                `inverseFieldId "${inverseFieldId}" must be an active many_to_one field on target model targeting this model`,
              );
            }
          } else if (item.validated.relation.kind === "many_to_many") {
            junctionTable = physicalJunctionTableName(item.id);
          }

          resolvedRelation = {
            kind: item.validated.relation.kind,
            targetAppId,
            targetModelId,
            targetScope,
            onDelete: item.validated.relation.onDelete,
          };

          relationRows.push({
            fieldId: item.id,
            targetModelId,
            onDelete: item.validated.relation.onDelete,
            kind: item.validated.relation.kind,
            inverseFieldId,
            junctionTable,
          });
        }

        fieldRows.push({
          id: item.id,
          modelId,
          apiName: item.input.apiName,
          label: item.input.label,
          type: item.input.type,
          required: item.input.required,
          isUnique: item.input.unique,
          config: storedConfig,
          position: item.position,
          readableRoles: item.input.readableRoles ?? null,
          writableRoles: item.input.writableRoles ?? null,
        });

        ddlFields.push({
          id: item.id,
          sqlType: item.validated.sqlType,
          required: item.input.required,
          unique: item.input.unique,
          ...(resolvedRelation ? { relation: resolvedRelation } : {}),
        });
      }

      await insertFields(trx, fieldRows);
      await insertRelations(trx, relationRows);

      const ddl = planCreateModel({
        appId,
        modelId,
        scope: parsed.data.scope,
        fields: ddlFields,
      });
      await executeDdlStatements(trx, ddl, hooks?.onBeforeDdlStatement);

      await insertChangeLog(trx, {
        id: generateId(),
        appId,
        modelId,
        revisionFrom: 0,
        revisionTo: 1,
        planHash: "create_model",
        highestClass: "safe",
        steps: [
          {
            id: "s1",
            op: "create_model",
            class: "safe",
            description: `Create model "${parsed.data.label}" (${parsed.data.apiName}) with ${fieldRows.length} field(s)`,
            sql: ddl.map((s) => s.sql),
          },
        ],
        appliedBy: hooks?.appliedBy ?? null,
      });

      const created = await getModelWithFields(trx, modelId);
      if (!created) {
        throw new Error(`Created model "${modelId}" could not be reloaded`);
      }
      return created;
    });
  }

  async listModels(appId: string): Promise<ModelDto[]> {
    await this.getApp(appId);
    return listModelsByAppId(this.db, appId);
  }

  async getModel(
    modelId: string,
    options?: { includeRelationTargets?: boolean },
  ): Promise<ModelWithFieldsDto> {
    const model = await getModelWithFields(this.db, modelId, options);
    if (!model) {
      throw new MetadataError("MODEL_NOT_FOUND", `Model "${modelId}" not found`);
    }
    return model;
  }
}
