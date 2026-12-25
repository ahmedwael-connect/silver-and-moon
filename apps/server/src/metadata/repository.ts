import {
  type AppDto,
  type AppIconConfig,
  type ChangeLogEntryDto,
  type FieldDto,
  type FieldType,
  type GlobalChangeLogListResponse,
  type MetaOverviewResponseDto,
  type ModelDto,
  type ModelScope,
  type ModelSettings,
  ModelSettingsSchema,
  type ModelWithFieldsDto,
  type OnDeleteAction,
  type OverviewModelDto,
  type PlanStep,
  type RelationKind,
  type StepClass,
} from "@erp/shared";
import { type Kysely, sql } from "kysely";
import { parseAdminChangeLogQuery } from "../auth/admin-query.js";
import type { Database } from "../db/client.js";
import { physicalColumnName, physicalSchemaName, physicalTableName } from "./ids.js";
import { parseStoredIconConfig } from "./app-icon.js";

export type DbExecutor = Kysely<Database>;

export interface InsertAppParams {
  id: string;
  apiName: string;
  label: string;
  version?: string;
  iconConfig?: AppIconConfig | null;
}

export interface InsertModelParams {
  id: string;
  appId: string;
  apiName: string;
  label: string;
  scope?: ModelScope;
  revision?: number;
}

export interface InsertFieldParams {
  id: string;
  modelId: string;
  apiName: string;
  label: string;
  type: FieldType;
  required: boolean;
  isUnique: boolean;
  config: Record<string, unknown>;
  position: number;
  readableRoles?: string[] | null;
  writableRoles?: string[] | null;
}

export interface InsertRelationParams {
  fieldId: string;
  targetModelId: string;
  onDelete: OnDeleteAction;
  kind?: RelationKind;
  inverseFieldId?: string | null;
  junctionTable?: string | null;
}

function toAppDto(row: {
  id: string;
  api_name: string;
  label: string;
  version: string;
  icon_config?: unknown;
  default_dashboard_id?: string | null;
  is_locked?: boolean;
  publisher_key_id?: string | null;
  publisher_name?: string | null;
  requires_license?: boolean;
  created_at: Date;
}): AppDto {
  return {
    id: row.id,
    apiName: row.api_name,
    label: row.label,
    version: row.version,
    physicalSchema: physicalSchemaName(row.id),
    iconConfig: parseStoredIconConfig(row.icon_config),
    defaultDashboardId: row.default_dashboard_id ?? null,
    isLocked: row.is_locked ?? false,
    publisherKeyId: row.publisher_key_id ?? null,
    publisherName: row.publisher_name ?? null,
    requiresLicense: row.requires_license ?? false,
    createdAt: row.created_at.toISOString(),
  };
}

export function parseStoredSettings(raw: unknown): ModelSettings {
  let obj: unknown = raw;
  if (typeof raw === "string") {
    try {
      obj = JSON.parse(raw);
    } catch {
      return {};
    }
  }
  const parsed = ModelSettingsSchema.safeParse(obj);
  return parsed.success ? parsed.data : {};
}

function toModelDto(row: {
  id: string;
  app_id: string;
  api_name: string;
  label: string;
  scope: ModelScope;
  status: string;
  revision: number;
  settings?: unknown;
  package_managed?: boolean;
  created_at: Date;
}): ModelDto {
  return {
    id: row.id,
    appId: row.app_id,
    apiName: row.api_name,
    label: row.label,
    scope: row.scope,
    status: row.status,
    revision: row.revision,
    settings: parseStoredSettings(row.settings),
    physicalSchema: physicalSchemaName(row.app_id),
    physicalTable: physicalTableName(row.id),
    packageManaged: row.package_managed ?? false,
    createdAt: row.created_at.toISOString(),
  };
}

export async function insertApp(db: DbExecutor, params: InsertAppParams): Promise<AppDto> {
  const row = await db
    .insertInto("_sys_apps")
    .values({
      id: params.id,
      api_name: params.apiName,
      label: params.label,
      ...(params.version !== undefined ? { version: params.version } : {}),
      ...(params.iconConfig !== undefined ? { icon_config: params.iconConfig } : {}),
    })
    .returningAll()
    .executeTakeFirstOrThrow();

  return toAppDto(row);
}

export async function findAppById(db: DbExecutor, appId: string): Promise<AppDto | null> {
  const row = await db
    .selectFrom("_sys_apps")
    .selectAll()
    .where("id", "=", appId)
    .executeTakeFirst();

  return row ? toAppDto(row) : null;
}

export async function findAppByApiName(db: DbExecutor, apiName: string): Promise<AppDto | null> {
  const row = await db
    .selectFrom("_sys_apps")
    .selectAll()
    .where("api_name", "=", apiName)
    .executeTakeFirst();

  return row ? toAppDto(row) : null;
}

export async function listApps(db: DbExecutor): Promise<AppDto[]> {
  const rows = await db.selectFrom("_sys_apps").selectAll().orderBy("created_at", "asc").execute();
  return rows.map(toAppDto);
}

export async function insertModel(db: DbExecutor, params: InsertModelParams): Promise<ModelDto> {
  const row = await db
    .insertInto("_sys_models")
    .values({
      id: params.id,
      app_id: params.appId,
      api_name: params.apiName,
      label: params.label,
      scope: params.scope ?? "shared",
      ...(params.revision !== undefined ? { revision: params.revision } : {}),
    })
    .returningAll()
    .executeTakeFirstOrThrow();

  return toModelDto(row);
}

export async function findModelById(db: DbExecutor, modelId: string): Promise<ModelDto | null> {
  const row = await db
    .selectFrom("_sys_models")
    .selectAll()
    .where("id", "=", modelId)
    .executeTakeFirst();

  return row ? toModelDto(row) : null;
}

export async function findModelByApiName(
  db: DbExecutor,
  appApiName: string,
  modelApiName: string,
): Promise<ModelDto | null> {
  const row = await db
    .selectFrom("_sys_models as m")
    .innerJoin("_sys_apps as a", "a.id", "m.app_id")
    .select([
      "m.id",
      "m.app_id",
      "m.api_name",
      "m.label",
      "m.scope",
      "m.status",
      "m.revision",
      "m.settings",
      "m.created_at",
    ])
    .where("a.api_name", "=", appApiName)
    .where("m.api_name", "=", modelApiName)
    .where("m.status", "=", "active")
    .executeTakeFirst();

  return row ? toModelDto(row) : null;
}

export async function listModelsByAppId(db: DbExecutor, appId: string): Promise<ModelDto[]> {
  const rows = await db
    .selectFrom("_sys_models")
    .selectAll()
    .where("app_id", "=", appId)
    .where("status", "=", "active")
    .orderBy("created_at", "asc")
    .execute();

  return rows.map(toModelDto);
}

export async function listAllModels(db: DbExecutor): Promise<ModelDto[]> {
  const rows = await db
    .selectFrom("_sys_models")
    .selectAll()
    .where("status", "=", "active")
    .orderBy("created_at", "asc")
    .execute();

  return rows.map(toModelDto);
}

export async function insertFields(db: DbExecutor, fields: InsertFieldParams[]): Promise<void> {
  if (fields.length === 0) {
    return;
  }

  await db
    .insertInto("_sys_fields")
    .values(
      fields.map((f) => ({
        id: f.id,
        model_id: f.modelId,
        api_name: f.apiName,
        label: f.label,
        type: f.type,
        required: f.required,
        is_unique: f.isUnique,
        config: f.config,
        position: f.position,
        readable_roles:
          f.readableRoles && f.readableRoles.length > 0
            ? (JSON.stringify(f.readableRoles) as unknown as string[])
            : null,
        writable_roles:
          f.writableRoles && f.writableRoles.length > 0
            ? (JSON.stringify(f.writableRoles) as unknown as string[])
            : null,
      })),
    )
    .execute();
}

export async function insertRelations(
  db: DbExecutor,
  relations: InsertRelationParams[],
): Promise<void> {
  if (relations.length === 0) {
    return;
  }

  await db
    .insertInto("_sys_relations")
    .values(
      relations.map((r) => ({
        field_id: r.fieldId,
        target_model_id: r.targetModelId,
        on_delete: r.onDelete,
        kind: r.kind ?? "many_to_one",
        inverse_field_id: r.inverseFieldId ?? null,
        junction_table: r.junctionTable ?? null,
      })),
    )
    .execute();
}

export async function getModelWithFields(
  db: DbExecutor,
  modelId: string,
  options?: { includeRelationTargets?: boolean },
): Promise<ModelWithFieldsDto | null> {
  const model = await findModelById(db, modelId);
  if (!model) {
    return null;
  }

  const rows = await db
    .selectFrom("_sys_fields as f")
    .leftJoin("_sys_relations as r", "r.field_id", "f.id")
    .leftJoin("_sys_models as tm", "tm.id", "r.target_model_id")
    .leftJoin("_sys_apps as ta", "ta.id", "tm.app_id")
    .select([
      "f.id",
      "f.model_id",
      "f.api_name",
      "f.label",
      "f.type",
      "f.required",
      "f.is_unique",
      "f.config",
      "f.position",
      "f.status",
      "f.readable_roles",
      "f.writable_roles",
      "f.package_managed",
      "f.created_at",
      "r.target_model_id",
      "r.on_delete",
      "r.kind as relation_kind",
      "r.inverse_field_id",
      "r.junction_table",
      "tm.api_name as target_model_api_name",
      "tm.label as target_model_label",
      "ta.api_name as target_app_api_name",
    ])
    .where("f.model_id", "=", modelId)
    .where("f.status", "=", "active")
    .orderBy("f.position", "asc")
    .execute();

  const fields: FieldDto[] = rows.map((row) => ({
    id: row.id,
    modelId: row.model_id,
    apiName: row.api_name,
    label: row.label,
    type: row.type,
    required: row.required,
    unique: row.is_unique,
    config: row.config,
    position: row.position,
    status: row.status,
    physicalColumn:
      row.type === "one_to_many" || row.type === "many_to_many" ? "" : physicalColumnName(row.id),
    readableRoles: row.readable_roles ?? null,
    writableRoles: row.writable_roles ?? null,
    packageManaged: row.package_managed,
    createdAt: row.created_at.toISOString(),
    ...(row.target_model_id !== null && row.on_delete !== null
      ? {
          relation: {
            fieldId: row.id,
            targetModelId: row.target_model_id,
            onDelete: row.on_delete,
            ...(row.relation_kind && row.relation_kind !== "many_to_one"
              ? { kind: row.relation_kind }
              : {}),
            ...(row.inverse_field_id !== null ? { inverseFieldId: row.inverse_field_id } : {}),
            ...(row.junction_table !== null ? { junctionTable: row.junction_table } : {}),
            ...(options?.includeRelationTargets && row.target_model_api_name !== null
              ? { targetModelApiName: row.target_model_api_name }
              : {}),
            ...(options?.includeRelationTargets && row.target_model_label !== null
              ? { targetModelLabel: row.target_model_label }
              : {}),
            ...(options?.includeRelationTargets && row.target_app_api_name !== null
              ? { targetAppApiName: row.target_app_api_name }
              : {}),
          },
        }
      : {}),
  }));

  return {
    ...model,
    fields,
  };
}

export interface InsertArchiveParams {
  id: string;
  kind: "field" | "model";
  modelId: string;
  fieldId: string | null;
  physicalName: string;
  originalType: string | null;
  reason: string;
  revision: number;
}

export async function insertArchive(db: DbExecutor, params: InsertArchiveParams): Promise<void> {
  await db
    .insertInto("_sys_archives")
    .values({
      id: params.id,
      kind: params.kind,
      model_id: params.modelId,
      field_id: params.fieldId,
      physical_name: params.physicalName,
      original_type: params.originalType,
      reason: params.reason,
      revision: params.revision,
    })
    .execute();
}

export interface InsertChangeLogParams {
  id: string;
  appId: string | null;
  modelId: string | null;
  revisionFrom: number;
  revisionTo: number;
  planHash: string;
  highestClass: string;
  steps: unknown;
  appliedBy: string | null;
}

export async function insertChangeLog(
  db: DbExecutor,
  params: InsertChangeLogParams,
): Promise<void> {
  await db
    .insertInto("_sys_change_log")
    .values({
      id: params.id,
      app_id: params.appId,
      model_id: params.modelId,
      revision_from: params.revisionFrom,
      revision_to: params.revisionTo,
      plan_hash: params.planHash,
      highest_class: params.highestClass,
      steps: JSON.stringify(params.steps),
      applied_by: params.appliedBy,
    })
    .execute();
}

export function summarizeChangeSteps(steps: PlanStep[], fallback: string): string {
  const descriptions = steps
    .map((s) =>
      s.description.replace(/\b(a|m|f|ix|ixc|uq)_[0-9a-f]+\b(\.[a-z0-9_]+)?/gi, "").trim(),
    )
    .filter((d) => d.length > 0);
  if (
    steps.some((s) => s.op === "create_model") &&
    descriptions.some((d) => d.startsWith("Create table"))
  ) {
    return "Create model";
  }
  return descriptions.length > 0 ? descriptions.join("; ") : fallback;
}

export async function getMetaOverview(db: DbExecutor): Promise<MetaOverviewResponseDto> {
  const [apps, models] = await Promise.all([
    db
      .selectFrom("_sys_apps")
      .select([
        "id",
        "api_name",
        "label",
        "icon_config",
        "default_dashboard_id",
        "is_locked",
        "publisher_key_id",
        "publisher_name",
        "requires_license",
      ])
      .orderBy("created_at", "asc")
      .execute(),
    db
      .selectFrom("_sys_models as m")
      .leftJoin("_sys_fields as f", (join) =>
        join.onRef("f.model_id", "=", "m.id").on("f.status", "=", "active"),
      )
      .select([
        "m.id",
        "m.app_id",
        "m.api_name",
        "m.label",
        "m.scope",
        "m.revision",
        "m.package_managed",
        sql<string>`count(f.id)`.as("field_count"),
      ])
      .where("m.status", "=", "active")
      .groupBy([
        "m.id",
        "m.app_id",
        "m.api_name",
        "m.label",
        "m.scope",
        "m.revision",
        "m.package_managed",
        "m.created_at",
      ])
      .orderBy("m.created_at", "asc")
      .execute(),
  ]);

  const modelsByApp = new Map<string, OverviewModelDto[]>();
  for (const row of models) {
    const list = modelsByApp.get(row.app_id) ?? [];
    list.push({
      id: row.id,
      apiName: row.api_name,
      label: row.label,
      scope: row.scope,
      revision: row.revision,
      fieldCount: Number(row.field_count),
      packageManaged: row.package_managed,
    });
    modelsByApp.set(row.app_id, list);
  }

  return {
    apps: apps.map((app) => ({
      id: app.id,
      apiName: app.api_name,
      label: app.label,
      iconConfig: parseStoredIconConfig(app.icon_config),
      defaultDashboardId: app.default_dashboard_id ?? null,
      isLocked: app.is_locked,
      publisherKeyId: app.publisher_key_id,
      publisherName: app.publisher_name,
      requiresLicense: app.requires_license,
      models: modelsByApp.get(app.id) ?? [],
    })),
  };
}

export async function listChangeLogsByModelId(
  db: DbExecutor,
  modelId: string,
): Promise<ChangeLogEntryDto[]> {
  const rows = await db
    .selectFrom("_sys_change_log as c")
    .leftJoin("_sys_users as u", (join) => join.on(sql<boolean>`u.id::text = c.applied_by`))
    .select([
      "c.id",
      "c.app_id",
      "c.model_id",
      "c.revision_from",
      "c.revision_to",
      "c.plan_hash",
      "c.highest_class",
      "c.steps",
      "c.applied_by",
      "c.applied_at",
      "u.display_name as applied_by_name",
    ])
    .where("c.model_id", "=", modelId)
    .orderBy("c.revision_to", "desc")
    .execute();

  return rows.map((row) => {
    const steps = (typeof row.steps === "string" ? JSON.parse(row.steps) : row.steps) as PlanStep[];
    return {
      id: row.id,
      appId: row.app_id,
      modelId: row.model_id,
      revisionFrom: row.revision_from,
      revisionTo: row.revision_to,
      planHash: row.plan_hash,
      highestClass: row.highest_class as StepClass,
      steps,
      summary: summarizeChangeSteps(steps, row.plan_hash),
      appliedBy: row.applied_by,
      appliedByName: row.applied_by_name ?? null,
      appliedAt: row.applied_at.toISOString(),
    };
  });
}

export async function listGlobalChangeLogs(
  db: DbExecutor,
  rawQuery: unknown,
): Promise<GlobalChangeLogListResponse> {
  const query = parseAdminChangeLogQuery(rawQuery);

  let base = db
    .selectFrom("_sys_change_log as c")
    .innerJoin("_sys_apps as a", "a.id", "c.app_id")
    .innerJoin("_sys_models as m", "m.id", "c.model_id")
    .leftJoin("_sys_users as u", (join) => join.on(sql<boolean>`u.id::text = c.applied_by`));

  if (query.appId !== undefined) {
    base = base.where("c.app_id", "=", query.appId);
  }
  if (query.modelId !== undefined) {
    base = base.where("c.model_id", "=", query.modelId);
  }
  if (query.highestClass !== undefined) {
    base = base.where("c.highest_class", "=", query.highestClass);
  }

  const rows = await base
    .select([
      "c.id",
      "c.app_id",
      "a.api_name as app_api_name",
      "a.label as app_label",
      "c.model_id",
      "m.api_name as model_api_name",
      "m.label as model_label",
      "c.revision_from",
      "c.revision_to",
      "c.plan_hash",
      "c.highest_class",
      "c.steps",
      "c.applied_by",
      "c.applied_at",
      "u.display_name as applied_by_name",
      sql<number>`COUNT(*) OVER()::int`.as("total_count"),
    ])
    .orderBy("c.applied_at", "desc")
    .orderBy("c.id", "desc")
    .limit(query.limit + 1)
    .offset(query.offset)
    .execute();

  const hasMore = rows.length > query.limit;
  const pageRows = hasMore ? rows.slice(0, query.limit) : rows;

  let total: number | undefined;
  if (query.withTotal) {
    if (pageRows[0] !== undefined) {
      total = Number(pageRows[0].total_count);
    } else if (query.offset === 0) {
      total = 0;
    } else {
      const countRow = await base
        .select(sql<number>`COUNT(*)::int`.as("cnt"))
        .executeTakeFirstOrThrow();
      total = Number(countRow.cnt);
    }
  }

  return {
    data: pageRows.map((row) => {
      const rawSteps = (
        typeof row.steps === "string" ? JSON.parse(row.steps) : row.steps
      ) as PlanStep[];
      return {
        id: row.id,
        appId: row.app_id ?? "",
        appApiName: row.app_api_name,
        appLabel: row.app_label,
        modelId: row.model_id ?? "",
        modelApiName: row.model_api_name,
        modelLabel: row.model_label,
        revisionFrom: row.revision_from,
        revisionTo: row.revision_to,
        highestClass: row.highest_class as StepClass,
        summary: summarizeChangeSteps(rawSteps, row.plan_hash),
        steps: rawSteps.map((step) => ({
          kind: step.op,
          class: step.class,
          description: step.description,
        })),
        appliedBy: row.applied_by,
        appliedByName: row.applied_by_name ?? null,
        appliedAt: row.applied_at.toISOString(),
      };
    }),
    page: {
      limit: query.limit,
      offset: query.offset,
      hasMore,
      ...(total !== undefined ? { total } : {}),
    },
  };
}

export async function purgeAppAndSchema(db: DbExecutor, appId: string): Promise<void> {
  const schemaName = physicalSchemaName(appId);
  const quotedSchema = `"${schemaName.replace(/"/g, '""')}"`;

  await db.transaction().execute(async (trx) => {
    await sql.raw(`DROP SCHEMA IF EXISTS ${quotedSchema} CASCADE`).execute(trx);

    const modelRows = await trx
      .selectFrom("_sys_models")
      .select(["id"])
      .where("app_id", "=", appId)
      .execute();
    const modelIds = modelRows.map((m) => m.id);

    if (modelIds.length > 0) {
      const fieldRows = await trx
        .selectFrom("_sys_fields")
        .select(["id"])
        .where("model_id", "in", modelIds)
        .execute();
      const fieldIds = fieldRows.map((f) => f.id);

      if (fieldIds.length > 0) {
        await trx.deleteFrom("_sys_relations").where("field_id", "in", fieldIds).execute();
      }
      await trx.deleteFrom("_sys_relations").where("target_model_id", "in", modelIds).execute();
      await trx.deleteFrom("_sys_archives").where("model_id", "in", modelIds).execute();
      await trx.deleteFrom("_sys_change_log").where("model_id", "in", modelIds).execute();
      await trx.deleteFrom("_sys_fields").where("model_id", "in", modelIds).execute();
      await trx.deleteFrom("_sys_models").where("app_id", "=", appId).execute();
    }

    await trx.deleteFrom("_sys_change_log").where("app_id", "=", appId).execute();
    await trx.deleteFrom("_sys_apps").where("id", "=", appId).execute();
  });
}
