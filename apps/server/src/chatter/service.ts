import {
  type ActivityTypeDto,
  type AuthUser,
  type ChatterMention,
  type ChatterMessageDto,
  type ChatterTimelineItem,
  type ChatterTimelineResponse,
  CompleteRecordActivityInputSchema,
  CreateActivityTypeInputSchema,
  CreateChatterNoteInputSchema,
  CreateRecordActivityInputSchema,
  DEFAULT_ACTIVITY_TYPES,
  LATEST_SDK_VERSION,
  type MentionableUserDto,
  PLATFORM_VERSION,
  type RecordActivityDto,
  type ScriptLogItem,
  UpdateActivityTypeInputSchema,
} from "@erp/shared";
import { CompiledQuery, type Kysely, type Selectable, sql } from "kysely";
import { recordCompatNotices } from "../compat/service.js";
import { DataError } from "../data/errors.js";
import { canReadField, stripUnreadableHistoryChanges } from "../data/field-acl.js";
import { type DataAction, PermissionService } from "../data/permissions.js";
import { QueryService } from "../data/query.js";
import { compileRecordRuleCondition } from "../data/record-rules.js";
import { extractDisplayLabel, getDisplayFieldColumn } from "../data/relations.js";
import { type ModelRuntime, type ModelRuntimeCache } from "../data/runtime.js";
import { applyCompanyScope } from "../data/scope.js";
import { tableRefSql } from "../data/service.js";
import type { Database, DbClient, SysActivityTypesTable } from "../db/client.js";
import { withCompanyDbContext } from "../db/rls.js";
import { generateId } from "../metadata/ids.js";
import { sendInAppNotification } from "../notifications/service.js";
import { assertPackageItemUnlocked } from "../packages/locks.js";
import {
  DEFAULT_MAX_DB_CALLS,
  type HookBudget,
  type PendingScriptLog,
  ScriptDispatcher,
} from "../scripting/dispatcher.js";
import { ScriptError } from "../scripting/errors.js";
import { scrubScriptLogs, scrubSecrets } from "../scripting/redact.js";
import { runSandboxedScript } from "../scripting/runner.js";
import { createSdkHostHandlers, type HttpFetchTransport } from "../scripting/sdk-handlers.js";
import type { AppSecretsService } from "../scripting/secrets.js";
import { ChatterError } from "./errors.js";

type DbExecutor = Kysely<Database>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stableRowSignature(item: unknown): string {
  if (!isPlainObject(item)) {
    return JSON.stringify(item);
  }
  const filtered: Record<string, unknown> = {};
  for (const key of Object.keys(item).sort()) {
    if (key === "_labels") continue;
    filtered[key] = item[key];
  }
  return JSON.stringify(filtered);
}

function formatChangeCounts(added: number, updated: number, removed: number): string | null {
  const parts: string[] = [];
  if (added > 0) parts.push(`${added} added`);
  if (updated > 0) parts.push(`${updated} updated`);
  if (removed > 0) parts.push(`${removed} removed`);
  return parts.length > 0 ? parts.join(", ") : null;
}

function formatO2mDiffSummary(
  oldVal: unknown,
  newVal: unknown,
): { old: string | null; new: string | null } | null {
  const oldNullish = oldVal === null || oldVal === undefined;
  const newNullish = newVal === null || newVal === undefined;

  if (oldNullish && newNullish) {
    return null;
  }

  // Case 1: Mutation descriptor object ({ create, update, delete, link, unlink })
  if (isPlainObject(newVal)) {
    const added =
      (Array.isArray(newVal.create) ? newVal.create.length : 0) +
      (Array.isArray(newVal.link) ? newVal.link.length : 0);
    const updated = Array.isArray(newVal.update) ? newVal.update.length : 0;
    const removed =
      (Array.isArray(newVal.delete) ? newVal.delete.length : 0) +
      (Array.isArray(newVal.unlink) ? newVal.unlink.length : 0);
    const hasMutationKeys =
      "create" in newVal ||
      "update" in newVal ||
      "delete" in newVal ||
      "link" in newVal ||
      "unlink" in newVal;
    if (hasMutationKeys) {
      const summary = formatChangeCounts(added, updated, removed);
      return summary ? { old: null, new: summary } : null;
    }
    if (isPlainObject(oldVal) && stableRowSignature(oldVal) === stableRowSignature(newVal)) {
      return null;
    }
    return { old: null, new: "Updated" };
  }

  // Case 2: Hydrated child record arrays
  if (Array.isArray(oldVal) || Array.isArray(newVal)) {
    const oldArr = Array.isArray(oldVal) ? oldVal : [];
    const newArr = Array.isArray(newVal) ? newVal : [];

    if (oldArr.length === 0 && newArr.length === 0) {
      return null;
    }
    if (oldNullish && newArr.length > 0) {
      return { old: null, new: `${newArr.length} added` };
    }
    if (newNullish && oldArr.length > 0) {
      return {
        old: `${oldArr.length} ${oldArr.length === 1 ? "item" : "items"}`,
        new: `${oldArr.length} removed`,
      };
    }

    const oldById = new Map<string, string>();
    const newById = new Map<string, string>();
    let allKeyedById = true;

    for (const item of oldArr) {
      if (isPlainObject(item) && typeof item.id === "string") {
        oldById.set(item.id, stableRowSignature(item));
      } else {
        allKeyedById = false;
        break;
      }
    }
    if (allKeyedById) {
      for (const item of newArr) {
        if (isPlainObject(item) && typeof item.id === "string") {
          newById.set(item.id, stableRowSignature(item));
        } else {
          allKeyedById = false;
          break;
        }
      }
    }

    if (allKeyedById) {
      let added = 0;
      let updated = 0;
      let removed = 0;
      for (const [id, sig] of newById) {
        const prevSig = oldById.get(id);
        if (prevSig === undefined) {
          added += 1;
        } else if (prevSig !== sig) {
          updated += 1;
        }
      }
      for (const id of oldById.keys()) {
        if (!newById.has(id)) {
          removed += 1;
        }
      }
      const summary = formatChangeCounts(added, updated, removed);
      if (!summary) {
        return null;
      }
      return {
        old: `${oldArr.length} ${oldArr.length === 1 ? "item" : "items"}`,
        new: summary,
      };
    }

    const oldSig = JSON.stringify(oldArr.map(stableRowSignature));
    const newSig = JSON.stringify(newArr.map(stableRowSignature));
    if (oldSig === newSig) {
      return null;
    }
    return { old: null, new: "Updated" };
  }

  if (Object.is(oldVal, newVal)) {
    return null;
  }
  return { old: null, new: "Updated" };
}

function mapPgCode(err: unknown): string | undefined {
  if (typeof err === "object" && err !== null && "code" in err) {
    const code = (err as { code?: unknown }).code;
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
}

function toActivityTypeDto(row: {
  id: string;
  app_id: string;
  model_id: string;
  name: string;
  label: string;
  icon: string;
  color: string;
  default_due_days: number;
  script_id: string | null;
  is_default: boolean;
  enabled: boolean;
  position: number;
  package_managed: boolean;
  created_at: Date;
  updated_at: Date;
}): ActivityTypeDto {
  return {
    id: row.id,
    appId: row.app_id,
    modelId: row.model_id,
    name: row.name,
    label: row.label,
    icon: row.icon,
    color: row.color,
    defaultDueDays: row.default_due_days,
    scriptId: row.script_id,
    isDefault: row.is_default,
    enabled: row.enabled,
    position: row.position,
    packageManaged: row.package_managed,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function toRecordActivityDto(
  row: {
    id: string;
    app_id: string;
    model_id: string;
    record_id: string;
    company_id: string | null;
    activity_type_id: string;
    activity_type_name: string;
    activity_type_label: string;
    summary: string;
    note: string | null;
    due_date: string | Date;
    assigned_to: string | null;
    status: "open" | "done" | "cancelled";
    done_feedback: string | null;
    done_at: Date | null;
    done_by: string | null;
    created_by: string | null;
    created_at: Date;
  },
  assignedToName: string | null,
): RecordActivityDto {
  const dueDateStr =
    row.due_date instanceof Date ? row.due_date.toISOString().slice(0, 10) : String(row.due_date);
  return {
    id: row.id,
    appId: row.app_id,
    modelId: row.model_id,
    recordId: row.record_id,
    companyId: row.company_id,
    activityTypeId: row.activity_type_id,
    activityTypeName: row.activity_type_name,
    activityTypeLabel: row.activity_type_label,
    summary: row.summary,
    note: row.note,
    dueDate: dueDateStr,
    assignedTo: row.assigned_to,
    assignedToName,
    status: row.status,
    doneFeedback: row.done_feedback,
    doneAt: row.done_at ? row.done_at.toISOString() : null,
    doneBy: row.done_by,
    createdBy: row.created_by,
    createdAt: row.created_at.toISOString(),
  };
}

export interface ChatterServiceOptions {
  db: DbClient;
  dataDb?: DbClient;
  cache: ModelRuntimeCache;
  logError?: (err: unknown) => void;
  secretsService?: AppSecretsService;
  httpFetchTransport?: HttpFetchTransport;
}

export class ChatterService {
  private readonly db: DbClient;
  private readonly dataDb?: DbClient;
  private readonly cache: ModelRuntimeCache;
  private readonly logError?: (err: unknown) => void;
  private readonly secretsService?: AppSecretsService;
  private readonly httpFetchTransport?: HttpFetchTransport;

  constructor(options: ChatterServiceOptions) {
    this.db = options.db;
    this.cache = options.cache;
    if (options.dataDb) this.dataDb = options.dataDb;
    if (options.logError) this.logError = options.logError;
    if (options.secretsService) this.secretsService = options.secretsService;
    if (options.httpFetchTransport) this.httpFetchTransport = options.httpFetchTransport;
  }

  private async getActiveModel(modelId: string): Promise<{ id: string; app_id: string }> {
    const model = await this.db
      .selectFrom("_sys_models")
      .select(["id", "app_id", "status"])
      .where("id", "=", modelId)
      .executeTakeFirst();
    if (!model || model.status !== "active") {
      throw new ChatterError("MODEL_NOT_FOUND", `Model "${modelId}" not found`, 404);
    }
    return { id: model.id, app_id: model.app_id };
  }

  private async materializeDefaultActivityTypes(
    executor: DbExecutor,
    model: { id: string; app_id: string },
  ): Promise<void> {
    const existing = await executor
      .selectFrom("_sys_activity_types")
      .select("id")
      .where("model_id", "=", model.id)
      .limit(1)
      .executeTakeFirst();
    if (existing) {
      return;
    }
    for (const def of DEFAULT_ACTIVITY_TYPES) {
      await executor
        .insertInto("_sys_activity_types")
        .values({
          id: generateId(),
          app_id: model.app_id,
          model_id: model.id,
          name: def.name,
          label: def.label,
          icon: def.icon,
          color: def.color,
          default_due_days: def.defaultDueDays,
          script_id: null,
          is_default: true,
          enabled: true,
          position: def.position,
          package_managed: false,
        })
        .onConflict((oc) => oc.columns(["model_id", "name"]).doNothing())
        .execute();
    }
  }

  async listActivityTypes(
    modelId: string,
    dbExec: DbExecutor = this.db,
  ): Promise<ActivityTypeDto[]> {
    const model = await this.getActiveModel(modelId);
    const res = await sql<Selectable<SysActivityTypesTable>>`
      SELECT *
      FROM "public"."sm_hook_list_activity_types"(${model.id}::text)
      ORDER BY position ASC, name ASC
    `.execute(dbExec);
    const rows = res.rows;

    if (rows.length > 0) {
      return rows.map(toActivityTypeDto);
    }

    return DEFAULT_ACTIVITY_TYPES.map((def) => ({
      id: `default:${def.name}`,
      appId: model.app_id,
      modelId: model.id,
      name: def.name,
      label: def.label,
      icon: def.icon,
      color: def.color,
      defaultDueDays: def.defaultDueDays,
      scriptId: null,
      isDefault: true,
      enabled: true,
      position: def.position,
      packageManaged: false,
    }));
  }

  async createActivityType(modelId: string, rawInput: unknown): Promise<ActivityTypeDto> {
    const model = await this.getActiveModel(modelId);
    const input = CreateActivityTypeInputSchema.parse(rawInput);

    if (input.scriptId) {
      const script = await this.db
        .selectFrom("_sys_scripts")
        .select(["id", "app_id"])
        .where("id", "=", input.scriptId)
        .executeTakeFirst();
      if (!script || script.app_id !== model.app_id) {
        throw new ChatterError(
          "SCRIPT_NOT_FOUND",
          `Script "${input.scriptId}" not found in this app`,
          404,
        );
      }
    }

    await this.materializeDefaultActivityTypes(this.db, model);

    try {
      const inserted = await this.db
        .insertInto("_sys_activity_types")
        .values({
          id: generateId(),
          app_id: model.app_id,
          model_id: model.id,
          name: input.name,
          label: input.label,
          icon: input.icon ?? "check-square",
          color: input.color ?? "slate",
          default_due_days: input.defaultDueDays ?? 1,
          script_id: input.scriptId ?? null,
          is_default: false,
          enabled: input.enabled ?? true,
          position: input.position ?? 10,
          package_managed: false,
        })
        .returningAll()
        .executeTakeFirstOrThrow();

      return toActivityTypeDto(inserted);
    } catch (err) {
      if (mapPgCode(err) === "23505") {
        throw new ChatterError(
          "INVALID_INPUT",
          `Activity type "${input.name}" already exists on this model`,
          409,
        );
      }
      throw err;
    }
  }

  async updateActivityType(
    modelId: string,
    typeId: string,
    rawInput: unknown,
  ): Promise<ActivityTypeDto> {
    const model = await this.getActiveModel(modelId);
    const input = UpdateActivityTypeInputSchema.parse(rawInput);

    await this.materializeDefaultActivityTypes(this.db, model);

    let existing = await this.db
      .selectFrom("_sys_activity_types")
      .selectAll()
      .where("model_id", "=", model.id)
      .where("id", "=", typeId)
      .executeTakeFirst();

    if (!existing && typeId.startsWith("default:")) {
      const name = typeId.slice("default:".length);
      existing = await this.db
        .selectFrom("_sys_activity_types")
        .selectAll()
        .where("model_id", "=", model.id)
        .where("name", "=", name)
        .executeTakeFirst();
    }

    if (!existing) {
      throw new ChatterError("ACTIVITY_TYPE_NOT_FOUND", `Activity type "${typeId}" not found`, 404);
    }

    assertPackageItemUnlocked(existing.package_managed, "activity type");

    if (input.scriptId) {
      const script = await this.db
        .selectFrom("_sys_scripts")
        .select(["id", "app_id"])
        .where("id", "=", input.scriptId)
        .executeTakeFirst();
      if (!script || script.app_id !== model.app_id) {
        throw new ChatterError(
          "SCRIPT_NOT_FOUND",
          `Script "${input.scriptId}" not found in this app`,
          404,
        );
      }
    }

    const updated = await this.db
      .updateTable("_sys_activity_types")
      .set({
        ...(input.label !== undefined ? { label: input.label } : {}),
        ...(input.icon !== undefined ? { icon: input.icon } : {}),
        ...(input.color !== undefined ? { color: input.color } : {}),
        ...(input.defaultDueDays !== undefined ? { default_due_days: input.defaultDueDays } : {}),
        ...(input.scriptId !== undefined ? { script_id: input.scriptId } : {}),
        ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
        ...(input.position !== undefined ? { position: input.position } : {}),
        updated_at: new Date(),
      })
      .where("id", "=", existing.id)
      .returningAll()
      .executeTakeFirstOrThrow();

    return toActivityTypeDto(updated);
  }

  async deleteActivityType(modelId: string, typeId: string): Promise<{ ok: true }> {
    const model = await this.getActiveModel(modelId);
    await this.materializeDefaultActivityTypes(this.db, model);

    let existing = await this.db
      .selectFrom("_sys_activity_types")
      .selectAll()
      .where("model_id", "=", model.id)
      .where("id", "=", typeId)
      .executeTakeFirst();

    if (!existing && typeId.startsWith("default:")) {
      const name = typeId.slice("default:".length);
      existing = await this.db
        .selectFrom("_sys_activity_types")
        .selectAll()
        .where("model_id", "=", model.id)
        .where("name", "=", name)
        .executeTakeFirst();
    }

    if (!existing) {
      throw new ChatterError("ACTIVITY_TYPE_NOT_FOUND", `Activity type "${typeId}" not found`, 404);
    }

    assertPackageItemUnlocked(existing.package_managed, "activity type");

    await this.db.deleteFrom("_sys_activity_types").where("id", "=", existing.id).execute();
    return { ok: true };
  }

  private async verifyRecordAccess(
    appApiName: string,
    modelApiName: string,
    recordId: string,
    actor: AuthUser,
    companyId: string | null,
    requiredAction: DataAction = "read",
  ): Promise<ModelRuntime> {
    const runtime = await this.cache.resolveByApiName(this.db, appApiName, modelApiName);
    if (!runtime) {
      throw new DataError("MODEL_NOT_FOUND", `Model "${appApiName}.${modelApiName}" not found`);
    }
    const permissions = new PermissionService(this.db);
    await permissions.assertPermission(actor, runtime.modelId, requiredAction);
    const queries = new QueryService(this.db, this.cache, this.logError, this.dataDb);
    await queries.getRecord(
      appApiName,
      modelApiName,
      recordId,
      {},
      (targetModelId) => permissions.assertPermission(actor, targetModelId, "read"),
      runtime,
      companyId,
    );
    return runtime;
  }

  private async resolveHistoryM2oLabels(
    runtime: ModelRuntime,
    historyRows: ReadonlyArray<{ changes: unknown }>,
    actor: AuthUser,
    companyId: string | null,
  ): Promise<Map<string, Map<string, string>>> {
    const result = new Map<string, Map<string, string>>();
    const m2oFields = runtime.fields.filter(
      (f) => f.type === "many_to_one" && f.relation !== undefined && canReadField(actor, f),
    );
    if (m2oFields.length === 0 || historyRows.length === 0) {
      return result;
    }

    const permissions = new PermissionService(this.db);

    for (const field of m2oFields) {
      if (!field.relation) continue;

      const ids = new Set<string>();
      for (const h of historyRows) {
        if (!isPlainObject(h.changes)) continue;
        const entry = h.changes[field.apiName];
        if (!isPlainObject(entry)) continue;
        if (typeof entry.old === "string" && UUID_RE.test(entry.old)) {
          ids.add(entry.old);
        }
        if (typeof entry.new === "string" && UUID_RE.test(entry.new)) {
          ids.add(entry.new);
        }
      }
      if (ids.size === 0) continue;

      try {
        await permissions.assertPermission(actor, field.relation.targetModelId, "read");
      } catch {
        continue;
      }

      const targetRt = await this.cache.getById(this.db, field.relation.targetModelId);
      if (!targetRt) continue;
      if (targetRt.scope === "company" && !companyId) continue;

      const df = getDisplayFieldColumn(targetRt, actor);
      const selectExpr = df ? `"id", "${df.physicalColumn}"` : '"id"';
      let condSql = '"id" = ANY($1::uuid[])';
      const condParams: unknown[] = [Array.from(ids)];

      const ruleCond = await compileRecordRuleCondition(
        this.db,
        targetRt,
        actor,
        "read",
        companyId,
        condParams.length,
      );
      if (ruleCond) {
        condSql += ` AND (${ruleCond.sql})`;
        condParams.push(...ruleCond.params);
      }

      const scoped = applyCompanyScope(targetRt, companyId, {
        sql: condSql,
        params: condParams,
      });

      const res = await this.db.executeQuery<Record<string, unknown>>(
        CompiledQuery.raw(
          `SELECT ${selectExpr} FROM ${tableRefSql(targetRt)} WHERE ${scoped.sql}`,
          scoped.params,
        ),
      );

      const labelMap = new Map<string, string>();
      for (const row of res.rows) {
        const idVal = row.id;
        if (typeof idVal === "string") {
          labelMap.set(idVal, extractDisplayLabel(row, targetRt, actor));
        }
      }
      if (labelMap.size > 0) {
        result.set(field.apiName, labelMap);
      }
    }

    return result;
  }

  private async resolveUserDisplayNames(
    userIds: Array<string | null>,
    dbExec: DbExecutor = this.db,
  ): Promise<Map<string, string>> {
    const uuids = Array.from(
      new Set(userIds.filter((id): id is string => typeof id === "string" && UUID_RE.test(id))),
    );
    const map = new Map<string, string>();
    if (uuids.length === 0) {
      return map;
    }
    const res = await sql<{ id: string; display_name: string; email: string }>`
      SELECT id, display_name, email
      FROM "public"."sm_hook_resolve_user_labels"(${uuids}::uuid[], NULL::uuid)
    `.execute(dbExec);
    for (const r of res.rows) {
      map.set(r.id, r.display_name || r.email);
    }
    return map;
  }

  private async flushLogs(logs: readonly PendingScriptLog[]): Promise<void> {
    if (logs.length === 0) {
      return;
    }
    await this.db
      .insertInto("_sys_script_logs")
      .values(
        logs.map((entry) => ({
          script_id: entry.scriptId,
          script_name: entry.scriptName,
          revision: entry.revision,
          trigger: entry.trigger,
          status: entry.status,
          duration_ms: entry.durationMs,
          user_id: entry.userId,
          company_id: entry.companyId,
          correlation_id: entry.correlationId,
          error_code: entry.errorCode,
          error_message: entry.errorMessage,
          logs: JSON.stringify(entry.logs) as unknown as ScriptLogItem[],
        })),
      )
      .execute();
  }

  async listMentionableUsers(companyId: string | null): Promise<MentionableUserDto[]> {
    let q = this.db
      .selectFrom("_sys_users as u")
      .select(["u.id", "u.display_name", "u.email"])
      .where("u.is_active", "=", true);

    if (companyId) {
      q = q
        .innerJoin("_sys_user_companies as uc", "uc.user_id", "u.id")
        .where("uc.company_id", "=", companyId);
    }

    const rows = await q.orderBy("u.display_name", "asc").execute();
    return rows.map((r) => ({
      id: r.id,
      displayName: r.display_name,
      email: r.email,
    }));
  }

  async getChatterTimeline(
    appApiName: string,
    modelApiName: string,
    recordId: string,
    actor: AuthUser,
    companyId: string | null,
  ): Promise<ChatterTimelineResponse> {
    const runtime = await this.verifyRecordAccess(
      appApiName,
      modelApiName,
      recordId,
      actor,
      companyId,
    );

    let msgQ = this.db
      .selectFrom("_sys_chatter_messages")
      .selectAll()
      .where("model_id", "=", runtime.modelId)
      .where("record_id", "=", recordId);
    if (runtime.scope === "company" && companyId) {
      msgQ = msgQ.where("company_id", "=", companyId);
    }
    const messages = await msgQ.orderBy("created_at", "desc").execute();

    let histQ = this.db
      .selectFrom("_sys_record_history")
      .selectAll()
      .where("model_id", "=", runtime.modelId)
      .where("record_id", "=", recordId);
    if (runtime.scope === "company" && companyId) {
      histQ = histQ.where("company_id", "=", companyId);
    }
    const history = await histQ.orderBy("created_at", "desc").execute();

    let countQ = this.db
      .selectFrom("_sys_record_activities")
      .select((eb) => eb.fn.countAll<string>().as("cnt"))
      .where("model_id", "=", runtime.modelId)
      .where("record_id", "=", recordId)
      .where("status", "=", "open");
    if (runtime.scope === "company" && companyId) {
      countQ = countQ.where("company_id", "=", companyId);
    }
    const countRow = await countQ.executeTakeFirst();
    const openActivityCount = Number(countRow?.cnt ?? "0");

    const nameMap = await this.resolveUserDisplayNames([
      ...messages.map((m) => m.author_id),
      ...history.map((h) => h.actor_id),
    ]);
    const m2oLabelMaps = await this.resolveHistoryM2oLabels(runtime, history, actor, companyId);

    const items: ChatterTimelineItem[] = [
      ...messages.map((m): ChatterTimelineItem => {
        const mentionsRaw = Array.isArray(m.mentions) ? (m.mentions as ChatterMention[]) : [];
        const messageKind = m.message_kind === "email" ? ("email" as const) : ("note" as const);
        const emailMeta =
          m.email_meta && typeof m.email_meta === "object"
            ? (m.email_meta as NonNullable<ChatterTimelineItem & { kind: "note" }>["emailMeta"])
            : null;
        return {
          kind: "note",
          id: m.id,
          createdAt: m.created_at.toISOString(),
          actorId: m.author_id,
          actorName: m.author_id ? (nameMap.get(m.author_id) ?? m.author_id) : null,
          body: m.body,
          mentions: mentionsRaw,
          messageKind,
          ...(emailMeta ? { emailMeta } : {}),
        };
      }),
      ...history.map((h): ChatterTimelineItem => {
        const rawChanges = isPlainObject(h.changes)
          ? stripUnreadableHistoryChanges(
              actor,
              runtime,
              h.changes as Record<string, { old: unknown; new: unknown }>,
            )
          : null;

        let changedFields: Record<string, { old: unknown; new: unknown }> | null = null;
        if (rawChanges) {
          const formatted: Record<string, { old: unknown; new: unknown }> = {};
          for (const [fieldName, diff] of Object.entries(rawChanges)) {
            const field = runtime.fieldsByApiName.get(fieldName);
            if (field?.type === "one_to_many") {
              const summary = formatO2mDiffSummary(diff.old, diff.new);
              if (summary !== null) {
                formatted[fieldName] = summary;
              }
              continue;
            }
            if (field?.type === "many_to_one") {
              const labelMap = m2oLabelMaps.get(fieldName);
              const oldFormatted =
                typeof diff.old === "string" && labelMap?.has(diff.old)
                  ? labelMap.get(diff.old)
                  : diff.old;
              const newFormatted =
                typeof diff.new === "string" && labelMap?.has(diff.new)
                  ? labelMap.get(diff.new)
                  : diff.new;
              formatted[fieldName] = { old: oldFormatted, new: newFormatted };
              continue;
            }
            formatted[fieldName] = diff;
          }
          changedFields = Object.keys(formatted).length > 0 ? formatted : null;
        }

        return {
          kind: "audit",
          id: h.id,
          createdAt: h.created_at.toISOString(),
          actorId: h.actor_id,
          actorName: h.actor_id ? (nameMap.get(h.actor_id) ?? h.actor_id) : null,
          action: h.action,
          changedFields,
        };
      }),
    ];

    items.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));

    return {
      items,
      openActivityCount,
    };
  }

  async createChatterNote(
    appApiName: string,
    modelApiName: string,
    recordId: string,
    rawInput: unknown,
    actor: AuthUser,
    companyId: string | null,
  ): Promise<ChatterMessageDto> {
    const runtime = await this.verifyRecordAccess(
      appApiName,
      modelApiName,
      recordId,
      actor,
      companyId,
      "update",
    );
    const input = CreateChatterNoteInputSchema.parse(rawInput);

    // Resolve valid active mentioned users in the current company
    const resolvedMentions: ChatterMention[] = [];
    const candidateIds = Array.from(new Set(input.mentionUserIds ?? [])).filter((id) =>
      UUID_RE.test(id),
    );
    if (candidateIds.length > 0) {
      const userRes = await sql<{ id: string; display_name: string; email: string }>`
        SELECT id, display_name, email
        FROM "public"."sm_hook_resolve_user_labels"(${candidateIds}::uuid[], ${companyId}::uuid)
      `.execute(this.db);
      for (const u of userRes.rows) {
        resolvedMentions.push({
          userId: u.id,
          displayName: u.display_name,
          email: u.email,
        });
      }
    }

    const insertedRes = await sql<{
      id: string;
      app_id: string;
      model_id: string;
      record_id: string;
      company_id: string | null;
      author_id: string | null;
      body: string;
      mentions: ChatterMention[];
      created_at: Date;
    }>`
      SELECT id, app_id, model_id, record_id, company_id, author_id, body, mentions, created_at
      FROM "public"."sm_hook_insert_chatter_note"(
        ${runtime.appId}::text,
        ${runtime.modelId}::text,
        ${recordId}::uuid,
        ${companyId}::uuid,
        ${actor.id}::text,
        ${input.body}::text,
        ${JSON.stringify(resolvedMentions)}::jsonb
      )
    `.execute(this.db);
    const inserted = insertedRes.rows[0];
    if (!inserted) {
      throw new ChatterError("INTERNAL_SERVER_ERROR", "Failed to insert chatter note", 500);
    }

    const authorName =
      actor.displayName ??
      (await this.resolveUserDisplayNames([actor.id])).get(actor.id) ??
      actor.id;

    // Send in-app notifications to all valid @mentioned users
    const snippet = input.body.length > 160 ? `${input.body.slice(0, 157)}...` : input.body;
    for (const mention of resolvedMentions) {
      await sendInAppNotification(this.db, {
        userId: mention.userId,
        companyId: companyId ?? null,
        title: `${authorName} mentioned you on ${runtime.modelApiName}`,
        body: snippet,
        variant: "info",
        linkPath: `/apps/${appApiName}/${modelApiName}/${recordId}`,
      });
    }

    return {
      id: inserted.id,
      appId: inserted.app_id,
      modelId: inserted.model_id,
      recordId: inserted.record_id,
      companyId: inserted.company_id,
      authorId: inserted.author_id,
      authorName,
      body: inserted.body,
      mentions: resolvedMentions,
      createdAt: inserted.created_at.toISOString(),
    };
  }

  async listRecordActivities(
    appApiName: string,
    modelApiName: string,
    recordId: string,
    actor: AuthUser,
    companyId: string | null,
  ): Promise<RecordActivityDto[]> {
    const runtime = await this.verifyRecordAccess(
      appApiName,
      modelApiName,
      recordId,
      actor,
      companyId,
    );

    let q = this.db
      .selectFrom("_sys_record_activities")
      .selectAll()
      .where("model_id", "=", runtime.modelId)
      .where("record_id", "=", recordId);
    if (runtime.scope === "company" && companyId) {
      q = q.where("company_id", "=", companyId);
    }

    const rows = await q
      .orderBy("status", "asc")
      .orderBy("due_date", "asc")
      .orderBy("created_at", "desc")
      .execute();

    const nameMap = await this.resolveUserDisplayNames(rows.map((r) => r.assigned_to));
    return rows.map((r) =>
      toRecordActivityDto(r, r.assigned_to ? (nameMap.get(r.assigned_to) ?? null) : null),
    );
  }

  async createRecordActivity(
    appApiName: string,
    modelApiName: string,
    recordId: string,
    rawInput: unknown,
    actor: AuthUser,
    companyId: string | null,
  ): Promise<RecordActivityDto> {
    const runtime = await this.verifyRecordAccess(
      appApiName,
      modelApiName,
      recordId,
      actor,
      companyId,
      "update",
    );
    const input = CreateRecordActivityInputSchema.parse(rawInput);

    // Resolve activity type (from DB or virtual defaults)
    const types = await this.listActivityTypes(runtime.modelId);
    const matchedType = types.find(
      (t) =>
        t.enabled &&
        (t.id === input.activityTypeId ||
          (input.activityTypeId.startsWith("default:") &&
            t.name === input.activityTypeId.slice("default:".length))),
    );
    if (!matchedType) {
      throw new ChatterError(
        "ACTIVITY_TYPE_NOT_FOUND",
        `Activity type "${input.activityTypeId}" not found`,
        404,
      );
    }

    let assignedToName: string | null = null;
    if (input.assignedTo) {
      const userRes = await sql<{ id: string; display_name: string; email: string }>`
        SELECT id, display_name, email
        FROM "public"."sm_hook_resolve_user_labels"(${[input.assignedTo]}::uuid[], ${companyId}::uuid)
      `.execute(this.db);
      const assignedUser = userRes.rows[0];
      if (!assignedUser) {
        throw new ChatterError(
          "INVALID_REFERENCE",
          `Assigned user "${input.assignedTo}" is not an active member of this company`,
          400,
        );
      }
      assignedToName = assignedUser.display_name || assignedUser.email;
    }

    const insertedRes = await sql<{
      id: string;
      app_id: string;
      model_id: string;
      record_id: string;
      company_id: string | null;
      activity_type_id: string;
      activity_type_name: string;
      activity_type_label: string;
      summary: string;
      note: string | null;
      due_date: string;
      assigned_to: string | null;
      status: "open" | "done" | "cancelled";
      done_feedback: string | null;
      done_at: Date | null;
      done_by: string | null;
      created_by: string | null;
      created_at: Date;
    }>`
      SELECT *
      FROM "public"."sm_hook_insert_record_activity"(
        ${runtime.appId}::text,
        ${runtime.modelId}::text,
        ${recordId}::uuid,
        ${companyId}::uuid,
        ${matchedType.id}::text,
        ${matchedType.name}::text,
        ${matchedType.label}::text,
        ${input.summary}::text,
        ${input.note ?? null}::text,
        ${input.dueDate}::date,
        ${input.assignedTo ?? null}::uuid,
        ${actor.id}::text
      )
    `.execute(this.db);
    const inserted = insertedRes.rows[0];
    if (!inserted) {
      throw new ChatterError("INTERNAL_SERVER_ERROR", "Failed to create activity", 500);
    }

    return toRecordActivityDto(inserted, assignedToName);
  }

  async completeRecordActivity(
    appApiName: string,
    modelApiName: string,
    recordId: string,
    activityId: string,
    rawInput: unknown,
    actor: AuthUser,
    companyId: string | null,
    correlationId = "activity-done",
  ): Promise<RecordActivityDto> {
    const runtime = await this.verifyRecordAccess(
      appApiName,
      modelApiName,
      recordId,
      actor,
      companyId,
      "update",
    );
    const input = CompleteRecordActivityInputSchema.parse(rawInput ?? {});
    const feedback = input.feedback ?? null;
    const budget: HookBudget = { hookCount: 0, logs: [] };

    try {
      return await withCompanyDbContext(
        {
          db: this.db,
          dataDb: this.dataDb,
          companyId,
        },
        async (trx) => {
          const scopedCompanyId = runtime.scope === "company" ? companyId : null;
          const existingRes = await sql<{
            id: string;
            app_id: string;
            model_id: string;
            record_id: string;
            company_id: string | null;
            activity_type_id: string;
            activity_type_name: string;
            activity_type_label: string;
            summary: string;
            note: string | null;
            due_date: string;
            assigned_to: string | null;
            status: "open" | "done" | "cancelled";
            done_feedback: string | null;
            done_at: Date | null;
            done_by: string | null;
            created_by: string | null;
            created_at: Date;
          }>`
            SELECT *
            FROM "public"."sm_hook_get_record_activity"(
              ${activityId}::uuid,
              ${runtime.modelId}::text,
              ${recordId}::uuid,
              ${scopedCompanyId}::uuid
            )
          `.execute(trx);
          const existing = existingRes.rows[0];
          if (!existing) {
            throw new ChatterError("ACTIVITY_NOT_FOUND", `Activity "${activityId}" not found`, 404);
          }
          if (existing.status !== "open") {
            throw new ChatterError(
              "ACTIVITY_ALREADY_CLOSED",
              `Activity "${activityId}" is already ${existing.status}`,
              409,
            );
          }

          const now = new Date();
          const updatedRes = await sql<{
            id: string;
            app_id: string;
            model_id: string;
            record_id: string;
            company_id: string | null;
            activity_type_id: string;
            activity_type_name: string;
            activity_type_label: string;
            summary: string;
            note: string | null;
            due_date: string;
            assigned_to: string | null;
            status: "open" | "done" | "cancelled";
            done_feedback: string | null;
            done_at: Date | null;
            done_by: string | null;
            created_by: string | null;
            created_at: Date;
          }>`
            SELECT *
            FROM "public"."sm_hook_complete_record_activity"(
              ${existing.id}::uuid,
              ${feedback}::text,
              ${now}::timestamptz,
              ${actor.id}::text
            )
          `.execute(trx);
          const updated = updatedRes.rows[0];
          if (!updated) {
            throw new ChatterError("ACTIVITY_NOT_FOUND", `Activity "${activityId}" not found`, 404);
          }

          // Log chatter note
          const noteBody = feedback
            ? `Completed ${existing.activity_type_label}: ${existing.summary} — ${feedback}`
            : `Completed ${existing.activity_type_label}: ${existing.summary}`;

          await sql`
            SELECT "public"."sm_hook_insert_chatter_note"(
              ${runtime.appId}::text,
              ${runtime.modelId}::text,
              ${recordId}::uuid,
              ${companyId}::uuid,
              ${actor.id}::text,
              ${noteBody}::text,
              '[]'::jsonb
            )
          `.execute(trx);

          // Execute optional wired QuickJS script on the activity type atomically in the same trx
          const actTypesRes = await sql<Selectable<SysActivityTypesTable>>`
            SELECT *
            FROM "public"."sm_hook_list_activity_types"(${runtime.modelId}::text)
          `.execute(trx);
          const actType = actTypesRes.rows.find((t) => t.id === existing.activity_type_id);

          if (actType?.script_id) {
            const script = await trx
              .selectFrom("_sys_scripts")
              .select(["id", "name", "revision", "trigger", "compiled_js", "sdk_version"])
              .where("id", "=", actType.script_id)
              .executeTakeFirst();

            if (!script) {
              throw new ChatterError(
                "SCRIPT_NOT_FOUND",
                `Script "${actType.script_id}" not found`,
                404,
              );
            }

            const trxPermissions = new PermissionService(trx);
            const queries = new QueryService(trx, this.cache, this.logError, this.dataDb);
            const initialRecord = await queries.getRecord(
              appApiName,
              modelApiName,
              recordId,
              {},
              (targetModelId) => trxPermissions.assertPermission(actor, targetModelId, "read"),
              runtime,
              companyId,
            );

            const dispatcher = new ScriptDispatcher(trx, this.cache, {
              ...(this.logError ? { logError: this.logError } : {}),
              ...(this.dataDb ? { dataDb: this.dataDb } : {}),
              ...(this.secretsService ? { secretsService: this.secretsService } : {}),
              ...(this.httpFetchTransport ? { httpFetchTransport: this.httpFetchTransport } : {}),
            });

            const retrievedSecrets = new Set<string>();
            const hostHandlers = createSdkHostHandlers({
              trx,
              ...(this.dataDb ? { dataDb: this.dataDb } : {}),
              cache: this.cache,
              permissions: trxPermissions,
              dispatcher,
              actor,
              companyId,
              correlationId,
              depth: 0,
              budget,
              maxDbCalls: DEFAULT_MAX_DB_CALLS,
              appId: runtime.appId,
              trigger: "action",
              dryRun: false,
              ...(this.secretsService ? { secretsService: this.secretsService } : {}),
              ...(this.httpFetchTransport ? { httpFetchTransport: this.httpFetchTransport } : {}),
              onSecretRetrieved: (val) => retrievedSecrets.add(val),
              ...(this.logError ? { logError: this.logError } : {}),
            });

            const appRow = await trx
              .selectFrom("_sys_apps")
              .select(["sdk_version"])
              .where("id", "=", runtime.appId)
              .executeTakeFirst();
            const effectiveSdkVersion =
              script.sdk_version ?? appRow?.sdk_version ?? LATEST_SDK_VERSION;

            const runRes = await runSandboxedScript({
              compiledJs: script.compiled_js,
              sdkVersion: effectiveSdkVersion,
              platformVersion: PLATFORM_VERSION,
              ctx: {
                app: appApiName,
                model: modelApiName,
                trigger: "action",
                action: `activity_done:${existing.activity_type_name}`,
                record: initialRecord,
                confirmed: true,
                payload: {
                  activityId: existing.id,
                  activityType: existing.activity_type_name,
                  summary: existing.summary,
                  feedback,
                },
                user: { id: actor.id, roles: actor.roles },
                companyId,
              },
              hostHandlers,
            });

            if (runRes.compatNotices && runRes.compatNotices.length > 0) {
              try {
                await recordCompatNotices(this.db, {
                  appId: runtime.appId,
                  scriptId: script.id,
                  notices: runRes.compatNotices,
                });
              } catch (err) {
                this.logError?.(err);
              }
            }

            const secretList = Array.from(retrievedSecrets);
            const cleanLogs = scrubScriptLogs(runRes.logs, secretList);
            const cleanError =
              runRes.errorMessage !== null ? scrubSecrets(runRes.errorMessage, secretList) : null;

            budget.logs.push({
              scriptId: script.id,
              scriptName: script.name,
              revision: script.revision,
              trigger: script.trigger,
              status: runRes.status,
              durationMs: runRes.durationMs,
              userId: actor.id,
              companyId,
              correlationId,
              errorCode: runRes.errorCode,
              errorMessage: cleanError,
              logs: cleanLogs,
            });

            if (runRes.status !== "ok") {
              throw new ScriptError(
                runRes.errorCode ?? "SCRIPT_RUNTIME_ERROR",
                cleanError ?? "Activity script execution failed",
                runRes.errorStatusCode ?? 400,
                runRes.fieldErrors,
              );
            }
          }

          const nameMap = await this.resolveUserDisplayNames([updated.assigned_to], trx);
          return toRecordActivityDto(
            updated,
            updated.assigned_to ? (nameMap.get(updated.assigned_to) ?? null) : null,
          );
        },
      );
    } finally {
      await this.flushLogs(budget.logs);
    }
  }

  async deleteRecordActivity(
    appApiName: string,
    modelApiName: string,
    recordId: string,
    activityId: string,
    actor: AuthUser,
    companyId: string | null,
  ): Promise<{ ok: true }> {
    const runtime = await this.verifyRecordAccess(
      appApiName,
      modelApiName,
      recordId,
      actor,
      companyId,
      "update",
    );

    let selQ = this.db
      .selectFrom("_sys_record_activities")
      .select(["id", "created_by", "assigned_to"])
      .where("id", "=", activityId)
      .where("model_id", "=", runtime.modelId)
      .where("record_id", "=", recordId);
    if (runtime.scope === "company" && companyId) {
      selQ = selQ.where("company_id", "=", companyId);
    }

    const existing = await selQ.executeTakeFirst();
    if (!existing) {
      throw new ChatterError("ACTIVITY_NOT_FOUND", `Activity "${activityId}" not found`, 404);
    }

    const isAdmin = actor.roles.includes("admin");
    const isCreator = existing.created_by === actor.id;
    const isAssignee = existing.assigned_to !== null && existing.assigned_to === actor.id;
    if (!isAdmin && !isCreator && !isAssignee) {
      throw new ChatterError(
        "FORBIDDEN",
        "Only the activity creator, assignee, or an administrator can delete this activity",
        403,
      );
    }

    let delQ = this.db
      .deleteFrom("_sys_record_activities")
      .where("id", "=", existing.id)
      .where("model_id", "=", runtime.modelId)
      .where("record_id", "=", recordId);
    if (runtime.scope === "company" && companyId) {
      delQ = delQ.where("company_id", "=", companyId);
    }

    await delQ.executeTakeFirst();
    return { ok: true };
  }
}
