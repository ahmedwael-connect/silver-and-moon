import type { AuthUser, DataRecord, ListDataResponse } from "@erp/shared";
import type { Kysely } from "kysely";
import { DataError } from "../data/errors.js";
import type { DataAction, PermissionService } from "../data/permissions.js";
import { type ListQueryInput, QueryService } from "../data/query.js";
import type { ModelRuntime, ModelRuntimeCache } from "../data/runtime.js";
import type { Database, DbClient } from "../db/client.js";
import type { DbExecutor } from "../metadata/repository.js";
import { JobService } from "../jobs/service.js";
import { enqueueEmailJob, sendInAppNotification } from "../notifications/service.js";
import { SequenceService } from "../sequences/service.js";
import type { HookBudget, ScriptDispatcher } from "./dispatcher.js";
import { ScriptError } from "./errors.js";
import type { HostBridgeHandler } from "./runner.js";

const MAX_GET_MANY_IDS = 100;

export interface CreateSdkHostHandlersOptions {
  trx: DbExecutor;
  cache: ModelRuntimeCache;
  permissions: PermissionService;
  dispatcher: ScriptDispatcher;
  actor: AuthUser;
  companyId: string | null;
  correlationId: string | null;
  depth: number;
  budget: HookBudget;
  maxDbCalls?: number;
  readOnly?: boolean;
  appId?: string;
  logError?: (err: unknown) => void;
}

function asNonEmptyString(value: unknown, label: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new ScriptError("INVALID_INPUT", `Expected non-empty string for "${label}"`, 400);
  }
  return value;
}

function asRecordObject(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new ScriptError("INVALID_INPUT", "Expected an object argument", 400);
  }
  return value as Record<string, unknown>;
}

function normalizeListQuery(rawOptions: unknown): ListQueryInput {
  if (rawOptions === undefined || rawOptions === null) {
    return {};
  }
  const opts = asRecordObject(rawOptions);
  const query: ListQueryInput = {};

  if (opts.filter !== undefined && opts.filter !== null) {
    query.filter = typeof opts.filter === "string" ? opts.filter : JSON.stringify(opts.filter);
  }
  if (opts.sort !== undefined && opts.sort !== null) {
    query.sort = Array.isArray(opts.sort)
      ? opts.sort.map((s) => String(s)).join(",")
      : String(opts.sort);
  }
  if (opts.fields !== undefined && opts.fields !== null) {
    query.fields = Array.isArray(opts.fields)
      ? opts.fields.map((f) => String(f)).join(",")
      : String(opts.fields);
  }
  if (opts.limit !== undefined) {
    query.limit = opts.limit;
  }
  if (opts.offset !== undefined) {
    query.offset = opts.offset;
  }

  return query;
}

export function createSdkHostHandlers(
  options: CreateSdkHostHandlersOptions,
): Record<string, HostBridgeHandler> {
  const {
    trx,
    cache,
    permissions,
    dispatcher,
    actor,
    companyId,
    correlationId,
    depth,
    budget,
    maxDbCalls = 50,
    readOnly = false,
    appId,
    logError,
  } = options;

  function assertWritable(): void {
    if (readOnly) {
      throw new ScriptError(
        "SCRIPT_READ_ONLY",
        "Database writes are not allowed in read-only scripts",
        400,
      );
    }
  }

  const queries = new QueryService(trx, cache, logError);
  let dbCallCount = 0;

  function recordDbCall(): void {
    dbCallCount += 1;
    if (dbCallCount > maxDbCalls) {
      throw new ScriptError(
        "SCRIPT_DB_LIMIT",
        `Script exceeded maximum of ${maxDbCalls} database calls`,
        400,
      );
    }
  }

  async function resolveAndAuthorize(
    appApiName: string,
    modelApiName: string,
    action: DataAction,
  ): Promise<ModelRuntime> {
    const runtime = await cache.resolveByApiName(trx, appApiName, modelApiName);
    if (!runtime) {
      throw new DataError("MODEL_NOT_FOUND", `Model "${appApiName}.${modelApiName}" not found`);
    }
    await permissions.assertPermission(actor, runtime.modelId, action);
    if (runtime.scope === "company" && !companyId) {
      throw new DataError(
        "NO_COMPANY_ACCESS",
        "An active company membership is required to access this model",
      );
    }
    return runtime;
  }

  const assertExpandRead = (targetModelId: string): Promise<void> =>
    permissions.assertPermission(actor, targetModelId, "read");

  return {
    "db.get": async (rawArgs: unknown): Promise<DataRecord> => {
      recordDbCall();
      const args = asRecordObject(rawArgs);
      const app = asNonEmptyString(args.app, "app");
      const model = asNonEmptyString(args.model, "model");
      const id = asNonEmptyString(args.id, "id");
      const runtime = await resolveAndAuthorize(app, model, "read");
      return queries.getRecord(app, model, id, {}, assertExpandRead, runtime, companyId);
    },

    "db.getMany": async (rawArgs: unknown): Promise<DataRecord[]> => {
      recordDbCall();
      const args = asRecordObject(rawArgs);
      const app = asNonEmptyString(args.app, "app");
      const model = asNonEmptyString(args.model, "model");
      if (!Array.isArray(args.ids)) {
        throw new ScriptError("INVALID_INPUT", "db.getMany requires an array of IDs", 400);
      }
      if (args.ids.length > MAX_GET_MANY_IDS) {
        throw new ScriptError(
          "INVALID_INPUT",
          `db.getMany accepts at most ${MAX_GET_MANY_IDS} IDs`,
          400,
        );
      }
      const uniqueIds = Array.from(new Set(args.ids.map((v) => asNonEmptyString(v, "ids[]"))));
      const runtime = await resolveAndAuthorize(app, model, "read");
      if (uniqueIds.length === 0) {
        return [];
      }
      const res = await queries.listRecords(
        app,
        model,
        {
          filter: JSON.stringify({ field: "id", op: "in", value: uniqueIds }),
          limit: uniqueIds.length,
        },
        assertExpandRead,
        runtime,
        companyId,
      );
      return res.data;
    },

    "db.query": async (rawArgs: unknown): Promise<ListDataResponse> => {
      recordDbCall();
      const args = asRecordObject(rawArgs);
      const app = asNonEmptyString(args.app, "app");
      const model = asNonEmptyString(args.model, "model");
      const runtime = await resolveAndAuthorize(app, model, "read");
      const query = normalizeListQuery(args.options);
      return queries.listRecords(app, model, query, assertExpandRead, runtime, companyId);
    },

    "db.create": async (rawArgs: unknown): Promise<DataRecord> => {
      assertWritable();
      recordDbCall();
      const args = asRecordObject(rawArgs);
      const app = asNonEmptyString(args.app, "app");
      const model = asNonEmptyString(args.model, "model");
      await resolveAndAuthorize(app, model, "create");
      return dispatcher.createRecordWithHooks({
        trx,
        appApiName: app,
        modelApiName: model,
        body: args.data,
        actor,
        companyId,
        correlationId,
        depth: depth + 1,
        budget,
      });
    },

    "db.update": async (rawArgs: unknown): Promise<DataRecord> => {
      assertWritable();
      recordDbCall();
      const args = asRecordObject(rawArgs);
      const app = asNonEmptyString(args.app, "app");
      const model = asNonEmptyString(args.model, "model");
      const id = asNonEmptyString(args.id, "id");
      await resolveAndAuthorize(app, model, "update");
      return dispatcher.updateRecordWithHooks({
        trx,
        appApiName: app,
        modelApiName: model,
        id,
        body: args.data,
        actor,
        companyId,
        ifMatch: null,
        correlationId,
        depth: depth + 1,
        budget,
      });
    },

    "db.delete": async (rawArgs: unknown): Promise<{ deleted: true }> => {
      assertWritable();
      recordDbCall();
      const args = asRecordObject(rawArgs);
      const app = asNonEmptyString(args.app, "app");
      const model = asNonEmptyString(args.model, "model");
      const id = asNonEmptyString(args.id, "id");
      await resolveAndAuthorize(app, model, "delete");
      await dispatcher.deleteRecordWithHooks({
        trx,
        appApiName: app,
        modelApiName: model,
        id,
        actor,
        companyId,
        ifMatch: null,
        correlationId,
        depth: depth + 1,
        budget,
      });
      return { deleted: true };
    },

    "seq.next": async (rawArgs) => {
      assertWritable();
      recordDbCall();
      if (!appId) {
        throw new ScriptError("INVALID_INPUT", "Sequence allocation requires an app context", 400);
      }
      const args = asRecordObject(rawArgs);
      const name = asNonEmptyString(args.name, "name");
      const seqService = new SequenceService(trx as DbClient);
      return seqService.nextValue(trx as Kysely<Database>, {
        appId,
        name,
        companyId,
      });
    },

    "jobs.enqueue": async (rawArgs) => {
      assertWritable();
      recordDbCall();
      if (!appId) {
        throw new ScriptError("INVALID_INPUT", "Job enqueue requires an app context", 400);
      }
      const args = asRecordObject(rawArgs);
      const scriptName = asNonEmptyString(args.scriptName, "scriptName");
      const payload =
        args.payload !== undefined && args.payload !== null ? asRecordObject(args.payload) : {};
      const opts =
        args.options !== undefined && args.options !== null ? asRecordObject(args.options) : {};

      let delaySeconds = 0;
      if (opts.delaySeconds !== undefined && opts.delaySeconds !== null) {
        if (
          typeof opts.delaySeconds !== "number" ||
          !Number.isFinite(opts.delaySeconds) ||
          opts.delaySeconds < 0
        ) {
          throw new ScriptError(
            "INVALID_INPUT",
            "options.delaySeconds must be a non-negative number",
            400,
          );
        }
        delaySeconds = opts.delaySeconds;
      }

      let dedupeKey: string | null = null;
      if (opts.dedupeKey !== undefined && opts.dedupeKey !== null) {
        dedupeKey = asNonEmptyString(opts.dedupeKey, "options.dedupeKey");
      }

      let maxAttempts = 3;
      if (opts.maxAttempts !== undefined && opts.maxAttempts !== null) {
        if (
          typeof opts.maxAttempts !== "number" ||
          !Number.isInteger(opts.maxAttempts) ||
          opts.maxAttempts < 1 ||
          opts.maxAttempts > 20
        ) {
          throw new ScriptError(
            "INVALID_INPUT",
            "options.maxAttempts must be an integer between 1 and 20",
            400,
          );
        }
        maxAttempts = opts.maxAttempts;
      }

      const targetScript = await trx
        .selectFrom("_sys_scripts")
        .select(["id"])
        .where("app_id", "=", appId)
        .where("name", "=", scriptName)
        .executeTakeFirst();

      if (!targetScript) {
        throw new ScriptError(
          "SCRIPT_NOT_FOUND",
          `Script "${scriptName}" not found in app "${appId}"`,
          404,
        );
      }

      const runAt = delaySeconds > 0 ? new Date(Date.now() + delaySeconds * 1000) : new Date();
      const enqueued = await JobService.enqueueJob(trx, {
        kind: "script",
        appId,
        scriptId: targetScript.id,
        companyId,
        actorId: actor.id,
        payload,
        dedupeKey,
        maxAttempts,
        runAt,
      });

      return enqueued.id;
    },

    "notify.send": async (rawArgs) => {
      assertWritable();
      recordDbCall();
      const args = asRecordObject(rawArgs);
      const title = asNonEmptyString(args.title, "title");
      const body = typeof args.body === "string" ? args.body : "";
      const userId =
        args.userId !== undefined && args.userId !== null
          ? asNonEmptyString(args.userId, "userId")
          : undefined;
      const role =
        args.role !== undefined && args.role !== null
          ? asNonEmptyString(args.role, "role")
          : undefined;
      const variant =
        args.variant !== undefined && args.variant !== null
          ? (asNonEmptyString(args.variant, "variant") as "info" | "success" | "warning" | "error")
          : undefined;
      const linkPath =
        args.linkPath !== undefined && args.linkPath !== null
          ? asNonEmptyString(args.linkPath, "linkPath")
          : undefined;

      return sendInAppNotification(trx, {
        ...(userId !== undefined ? { userId } : {}),
        ...(role !== undefined ? { role } : {}),
        companyId,
        title,
        body,
        ...(variant !== undefined ? { variant } : {}),
        ...(linkPath !== undefined ? { linkPath } : {}),
      });
    },

    "notify.email": async (rawArgs) => {
      assertWritable();
      recordDbCall();
      const args = asRecordObject(rawArgs);
      const to = asNonEmptyString(args.to, "to");
      const subject = asNonEmptyString(args.subject, "subject");
      const text = asNonEmptyString(args.text, "text");
      const html =
        args.html !== undefined && args.html !== null
          ? asNonEmptyString(args.html, "html")
          : undefined;
      const dedupeKey =
        args.dedupeKey !== undefined && args.dedupeKey !== null
          ? asNonEmptyString(args.dedupeKey, "dedupeKey")
          : undefined;

      return enqueueEmailJob(trx, {
        appId: appId ?? "__system__",
        companyId,
        actorId: actor.id,
        to,
        subject,
        text,
        ...(html !== undefined ? { html } : {}),
        ...(dedupeKey !== undefined ? { dedupeKey } : {}),
      });
    },
  };
}
