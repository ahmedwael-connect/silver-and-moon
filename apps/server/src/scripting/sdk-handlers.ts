import type {
  AggregateResult,
  AuthUser,
  DataRecord,
  ListDataResponse,
  ScriptTrigger,
} from "@erp/shared";
import {
  CreatePortalLinkInputSchema,
  ORM_MAX_INCLUDE_FIELDS,
  calendarAddDays,
  calendarTodayUtc,
} from "@erp/shared";
import type { Kysely } from "kysely";
import { AttachmentService } from "../attachments/service.js";
import { createAttachmentStorage } from "../attachments/storage.js";
import { ChatterError } from "../chatter/errors.js";
import { ChatterService } from "../chatter/service.js";
import { AggregateService } from "../data/aggregate.js";
import { DataError } from "../data/errors.js";
import type { DataAction, PermissionService } from "../data/permissions.js";
import { type ListQueryInput, QueryService } from "../data/query.js";
import { hydrateOrmIncludes } from "../data/relations.js";
import type { ModelRuntime, ModelRuntimeCache, RuntimeField } from "../data/runtime.js";
import { buildXlsxBuffer } from "../data/xlsx.js";
import type { Database, DbClient } from "../db/client.js";
import { assertSafeWebhookUrl } from "../integrations/ssrf.js";
import { EmailTemplateService } from "../email/service.js";
import { JobService } from "../jobs/service.js";
import type { DbExecutor } from "../metadata/repository.js";
import { enqueueEmailJob, sendInAppNotification } from "../notifications/service.js";
import { ChromiumPdfRenderer, type PdfRenderer } from "../print/pdf.js";
import { PrintTemplateService } from "../print/service.js";
import { SequenceService } from "../sequences/service.js";
import { AppSettingsService } from "../settings/service.js";
import { CurrencyService } from "../currencies/service.js";
import { LedgerService } from "../ledger/service.js";
import { DocConversionError } from "../doc-conversions/errors.js";
import { DocConversionService } from "../doc-conversions/service.js";
import { PortalLinkError } from "../portal/errors.js";
import { PortalLinkService } from "../portal/service.js";
import { WorkflowExecutor } from "../workflows/executor.js";
import type { HookBudget, ScriptDispatcher } from "./dispatcher.js";
import { ScriptError } from "./errors.js";
import type { HostBridgeHandler } from "./runner.js";
import type { AppSecretsService } from "./secrets.js";

const MAX_GET_MANY_IDS = 100;
const MAX_BULK_UPDATE_RECORDS = 100;
const MAX_HTTP_CALLS = 5;
const MAX_HTTP_TIMEOUT_MS = 5000;
const MAX_HTTP_RESPONSE_BYTES = 256 * 1024;
const ALLOWED_HTTP_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"]);
const MAX_PDF_RENDERS = 1;
const MAX_EXCEL_EXPORTS = 1;
const MAX_EXCEL_EXPORT_ROWS = 2000;
const MAX_REL_LINES_LIMIT = 200;
const XLSX_MIME_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export interface HttpFetchRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
  timeoutMs: number;
}

export interface HttpFetchResponse {
  status: number;
  headers: Record<string, string>;
  body: Buffer | string;
}

export type HttpFetchTransport = (req: HttpFetchRequest) => Promise<HttpFetchResponse>;

async function defaultHttpFetchTransport(req: HttpFetchRequest): Promise<HttpFetchResponse> {
  const response = await fetch(req.url, {
    method: req.method,
    headers: req.headers,
    ...(req.body !== undefined ? { body: req.body } : {}),
    redirect: "manual",
    signal: AbortSignal.timeout(req.timeoutMs),
  });

  if (response.status >= 300 && response.status < 400) {
    throw new ScriptError(
      "WEBHOOK_URL_BLOCKED",
      `HTTP redirects are not allowed in http.fetch (received ${response.status})`,
      403,
    );
  }

  const reader = response.body?.getReader();
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  if (reader) {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_HTTP_RESPONSE_BYTES) {
        await reader.cancel();
        throw new ScriptError(
          "INVALID_INPUT",
          `http.fetch response exceeded maximum size of ${MAX_HTTP_RESPONSE_BYTES} bytes`,
          400,
        );
      }
      chunks.push(Buffer.from(value));
    }
  }

  const headers: Record<string, string> = {};
  response.headers.forEach((value, key) => {
    headers[key.toLowerCase()] = value;
  });

  return {
    status: response.status,
    headers,
    body: Buffer.concat(chunks),
  };
}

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
  trigger?: ScriptTrigger;
  dryRun?: boolean;
  secretsService?: AppSecretsService;
  httpFetchTransport?: HttpFetchTransport;
  printService?: PrintTemplateService;
  attachmentService?: AttachmentService;
  pdfRenderer?: PdfRenderer;
  defaultAppApiName?: string;
  defaultModelApiName?: string;
  defaultRecordId?: string;
  onSecretRetrieved?: (secretValue: string) => void;
  logError?: (err: unknown) => void;
  bypassWorkflowStateGuard?: boolean;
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
    trigger,
    dryRun = false,
    secretsService,
    httpFetchTransport,
    printService,
    attachmentService,
    pdfRenderer,
    defaultAppApiName,
    defaultModelApiName,
    defaultRecordId,
    onSecretRetrieved,
    logError,
    bypassWorkflowStateGuard = false,
  } = options;

  function assertPrivilegedIntegrationAllowed(fnName: string): void {
    if (dryRun) {
      throw new ScriptError("SCRIPT_READ_ONLY", `${fnName} is not allowed in dry-run mode`, 403);
    }
    const allowed =
      trigger === "action" ||
      trigger === "scheduled" ||
      trigger === "after_create" ||
      trigger === "after_update" ||
      trigger === "after_delete";
    if (!allowed) {
      throw new ScriptError(
        "SCRIPT_FORBIDDEN_CONSTRUCT",
        `${fnName} is not allowed in '${trigger ?? "unknown"}' scripts (allowed only in action, scheduled, and after_* hooks)`,
        403,
      );
    }
  }

  function assertWritable(): void {
    if (readOnly) {
      throw new ScriptError(
        "SCRIPT_READ_ONLY",
        "Database writes are not allowed in read-only scripts",
        400,
      );
    }
  }

  function assertWriteSideEffectAllowed(fnName: string): void {
    if (dryRun) {
      throw new ScriptError("SCRIPT_READ_ONLY", `${fnName} is not allowed in dry-run mode`, 403);
    }
    if (
      readOnly ||
      trigger === "on_load" ||
      trigger === "field_change" ||
      trigger === "before_create" ||
      trigger === "before_update" ||
      trigger === "before_delete"
    ) {
      throw new ScriptError(
        "SCRIPT_READ_ONLY",
        `${fnName} is not allowed in read-only trigger '${trigger ?? "unknown"}'`,
        403,
      );
    }
  }

  const queries = new QueryService(trx, cache, logError);
  const aggregateService = new AggregateService(trx as DbClient);
  let dbCallCount = 0;
  let httpCallCount = 0;
  let pdfRenderCount = 0;
  let excelExportCount = 0;
  let cachedCurrentAppApiName: string | null = null;
  let cachedAttachmentService: AttachmentService | null = attachmentService ?? null;
  let cachedPrintService: PrintTemplateService | null = printService ?? null;

  function getAttachmentService(): AttachmentService {
    if (!cachedAttachmentService) {
      cachedAttachmentService = new AttachmentService(
        trx as DbClient,
        cache,
        createAttachmentStorage(),
        logError ? { logError } : {},
      );
    }
    return cachedAttachmentService;
  }

  function getPrintService(): PrintTemplateService {
    if (!cachedPrintService) {
      const renderer = pdfRenderer ?? new ChromiumPdfRenderer();
      cachedPrintService = new PrintTemplateService(trx as DbClient, cache, renderer);
    }
    return cachedPrintService;
  }

  function resolveAppAndModelArgs(args: Record<string, unknown>): {
    app: string;
    model: string;
  } {
    const rawApp =
      typeof args.app === "string" && args.app.length > 0
        ? args.app
        : (defaultAppApiName ?? "__current__");
    const rawModel =
      typeof args.model === "string" && args.model.length > 0 ? args.model : defaultModelApiName;
    if (!rawModel) {
      throw new ScriptError("INVALID_INPUT", 'Expected non-empty string for "model"', 400);
    }
    return { app: rawApp, model: rawModel };
  }

  async function resolveAppApiName(rawApp: string): Promise<string> {
    if (rawApp !== "__current__") {
      return rawApp;
    }
    if (cachedCurrentAppApiName !== null) {
      return cachedCurrentAppApiName;
    }
    if (!appId) {
      throw new ScriptError(
        "INVALID_INPUT",
        "env.current / env.model() requires an app context",
        400,
      );
    }
    const row = await trx
      .selectFrom("_sys_apps")
      .select("api_name")
      .where("id", "=", appId)
      .executeTakeFirst();
    if (!row) {
      throw new DataError("MODEL_NOT_FOUND", `App "${appId}" not found`);
    }
    cachedCurrentAppApiName = row.api_name;
    return row.api_name;
  }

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
    const effectiveApp = await resolveAppApiName(appApiName);
    const runtime = await cache.resolveByApiName(trx, effectiveApp, modelApiName);
    if (!runtime) {
      throw new DataError("MODEL_NOT_FOUND", `Model "${effectiveApp}.${modelApiName}" not found`);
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

  function parseIncludeFields(runtime: ModelRuntime, rawInclude: unknown): RuntimeField[] {
    if (rawInclude === undefined || rawInclude === null) {
      return [];
    }
    if (!Array.isArray(rawInclude)) {
      throw new ScriptError(
        "INVALID_INPUT",
        "include must be an array of relation field names",
        400,
      );
    }
    const uniqueNames: string[] = [];
    const seen = new Set<string>();
    for (const item of rawInclude) {
      const name = asNonEmptyString(item, "include[]");
      if (!seen.has(name)) {
        seen.add(name);
        uniqueNames.push(name);
      }
    }
    if (uniqueNames.length > ORM_MAX_INCLUDE_FIELDS) {
      throw new ScriptError(
        "INVALID_INPUT",
        `include accepts at most ${ORM_MAX_INCLUDE_FIELDS} relation fields`,
        400,
      );
    }
    const resolved: RuntimeField[] = [];
    for (const name of uniqueNames) {
      const field = runtime.fieldsByApiName.get(name);
      if (
        !field ||
        !field.relation ||
        (field.type !== "many_to_one" &&
          field.type !== "one_to_many" &&
          field.type !== "many_to_many")
      ) {
        throw new ScriptError(
          "INVALID_INPUT",
          `Field "${name}" is not a relation field on "${runtime.modelApiName}"`,
          400,
        );
      }
      resolved.push(field);
    }
    return resolved;
  }

  async function authorizeAndSplitIncludes(
    runtime: ModelRuntime,
    rawInclude: unknown,
  ): Promise<{ m2oNames: string[]; nonPhysicalIncludes: RuntimeField[] }> {
    const includeFields = parseIncludeFields(runtime, rawInclude);
    const m2oNames: string[] = [];
    const nonPhysicalIncludes: RuntimeField[] = [];
    for (const field of includeFields) {
      if (!field.relation) continue;
      await permissions.assertPermission(actor, field.relation.targetModelId, "read");
      if (field.type === "many_to_one") {
        m2oNames.push(field.apiName);
      } else {
        nonPhysicalIncludes.push(field);
      }
    }
    return { m2oNames, nonPhysicalIncludes };
  }

  async function hydrateIncludedRelations(
    runtime: ModelRuntime,
    records: DataRecord[],
    nonPhysicalIncludes: readonly RuntimeField[],
    isSingleGet: boolean,
  ): Promise<void> {
    return hydrateOrmIncludes({
      trx,
      cache,
      runtime,
      records,
      nonPhysicalIncludes,
      companyId,
      isSingleGet,
    });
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
      const { m2oNames, nonPhysicalIncludes } = await authorizeAndSplitIncludes(
        runtime,
        args.include,
      );
      const record = await queries.getRecord(
        runtime.appApiName,
        model,
        id,
        m2oNames.length > 0 ? { expand: m2oNames.join(",") } : {},
        assertExpandRead,
        runtime,
        companyId,
        actor,
      );
      await hydrateIncludedRelations(runtime, [record], nonPhysicalIncludes, true);
      return record;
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
      const { m2oNames, nonPhysicalIncludes } = await authorizeAndSplitIncludes(
        runtime,
        args.include,
      );
      if (uniqueIds.length === 0) {
        return [];
      }
      const res = await queries.listRecords(
        runtime.appApiName,
        model,
        {
          filter: JSON.stringify({ field: "id", op: "in", value: uniqueIds }),
          limit: uniqueIds.length,
          ...(m2oNames.length > 0 ? { expand: m2oNames.join(",") } : {}),
        },
        assertExpandRead,
        runtime,
        companyId,
        actor,
      );
      await hydrateIncludedRelations(runtime, res.data, nonPhysicalIncludes, false);
      return res.data;
    },

    "db.query": async (rawArgs: unknown): Promise<ListDataResponse> => {
      recordDbCall();
      const args = asRecordObject(rawArgs);
      const app = asNonEmptyString(args.app, "app");
      const model = asNonEmptyString(args.model, "model");
      const runtime = await resolveAndAuthorize(app, model, "read");
      const rawInclude =
        args.include ??
        (typeof args.options === "object" && args.options !== null
          ? (args.options as Record<string, unknown>).include
          : undefined);
      const { m2oNames, nonPhysicalIncludes } = await authorizeAndSplitIncludes(
        runtime,
        rawInclude,
      );
      const query = normalizeListQuery(args.options);
      if (m2oNames.length > 0) {
        query.expand = m2oNames.join(",");
      }
      const res = await queries.listRecords(
        runtime.appApiName,
        model,
        query,
        assertExpandRead,
        runtime,
        companyId,
        actor,
      );
      await hydrateIncludedRelations(runtime, res.data, nonPhysicalIncludes, false);
      return res;
    },

    "db.create": async (rawArgs: unknown): Promise<DataRecord> => {
      assertWritable();
      recordDbCall();
      const args = asRecordObject(rawArgs);
      const app = asNonEmptyString(args.app, "app");
      const model = asNonEmptyString(args.model, "model");
      const runtime = await resolveAndAuthorize(app, model, "create");
      return dispatcher.createRecordWithHooks({
        trx,
        appApiName: runtime.appApiName,
        modelApiName: model,
        body: args.data,
        actor,
        companyId,
        correlationId,
        depth: depth + 1,
        budget,
        ...(bypassWorkflowStateGuard ? { bypassWorkflowStateGuard: true } : {}),
      });
    },

    "db.update": async (rawArgs: unknown): Promise<DataRecord> => {
      assertWritable();
      recordDbCall();
      const args = asRecordObject(rawArgs);
      const app = asNonEmptyString(args.app, "app");
      const model = asNonEmptyString(args.model, "model");
      const id = asNonEmptyString(args.id, "id");
      const runtime = await resolveAndAuthorize(app, model, "update");
      return dispatcher.updateRecordWithHooks({
        trx,
        appApiName: runtime.appApiName,
        modelApiName: model,
        id,
        body: args.data,
        actor,
        companyId,
        ifMatch: null,
        correlationId,
        depth: depth + 1,
        budget,
        ...(bypassWorkflowStateGuard ? { bypassWorkflowStateGuard: true } : {}),
      });
    },

    "db.delete": async (rawArgs: unknown): Promise<{ deleted: true }> => {
      assertWritable();
      recordDbCall();
      const args = asRecordObject(rawArgs);
      const app = asNonEmptyString(args.app, "app");
      const model = asNonEmptyString(args.model, "model");
      const id = asNonEmptyString(args.id, "id");
      const runtime = await resolveAndAuthorize(app, model, "delete");
      await dispatcher.deleteRecordWithHooks({
        trx,
        appApiName: runtime.appApiName,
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

    "db.count": async (rawArgs: unknown): Promise<number> => {
      recordDbCall();
      const args = asRecordObject(rawArgs);
      const app = asNonEmptyString(args.app, "app");
      const model = asNonEmptyString(args.model, "model");
      const runtime = await resolveAndAuthorize(app, model, "read");
      const query: ListQueryInput = { limit: 1, withTotal: "true" };
      if (args.filter !== undefined && args.filter !== null) {
        query.filter = typeof args.filter === "string" ? args.filter : JSON.stringify(args.filter);
      }
      const res = await queries.listRecords(
        runtime.appApiName,
        model,
        query,
        assertExpandRead,
        runtime,
        companyId,
        actor,
      );
      return res.page.total ?? 0;
    },

    "db.aggregate": async (rawArgs: unknown): Promise<AggregateResult> => {
      recordDbCall();
      const args = asRecordObject(rawArgs);
      const app = asNonEmptyString(args.app, "app");
      const model = asNonEmptyString(args.model, "model");
      const runtime = await resolveAndAuthorize(app, model, "read");
      return aggregateService.aggregateInExecutor(
        trx,
        runtime,
        companyId,
        args.options ?? {},
        actor,
      );
    },

    "db.bulkUpdate": async (rawArgs: unknown): Promise<DataRecord[]> => {
      assertWritable();
      recordDbCall();
      const args = asRecordObject(rawArgs);
      const app = asNonEmptyString(args.app, "app");
      const model = asNonEmptyString(args.model, "model");
      if (!Array.isArray(args.updates)) {
        throw new ScriptError("INVALID_INPUT", "db.bulkUpdate requires an array of updates", 400);
      }
      if (args.updates.length > MAX_BULK_UPDATE_RECORDS) {
        throw new ScriptError(
          "INVALID_INPUT",
          `db.bulkUpdate accepts at most ${MAX_BULK_UPDATE_RECORDS} updates per call`,
          400,
        );
      }
      const runtime = await resolveAndAuthorize(app, model, "update");
      const results: DataRecord[] = [];
      for (const item of args.updates) {
        const entry = asRecordObject(item);
        const id = asNonEmptyString(entry.id, "updates[].id");
        const updated = await dispatcher.updateRecordWithHooks({
          trx,
          appApiName: runtime.appApiName,
          modelApiName: model,
          id,
          body: entry.data,
          actor,
          companyId,
          ifMatch: null,
          correlationId,
          depth: depth + 1,
          budget,
          ...(bypassWorkflowStateGuard ? { bypassWorkflowStateGuard: true } : {}),
        });
        results.push(updated);
      }
      return results;
    },

    "db.getLines": async (rawArgs: unknown): Promise<DataRecord[]> => {
      recordDbCall();
      const args = asRecordObject(rawArgs);
      const app = asNonEmptyString(args.app, "app");
      const model = asNonEmptyString(args.model, "model");
      const foreignKeyField = asNonEmptyString(args.foreignKeyField, "foreignKeyField");
      const parentId = asNonEmptyString(args.parentId, "parentId");
      const runtime = await resolveAndAuthorize(app, model, "read");
      const opts =
        args.options !== undefined && args.options !== null ? asRecordObject(args.options) : {};
      const fkFilter: Record<string, unknown> = {
        field: foreignKeyField,
        op: "eq",
        value: parentId,
      };
      const mergedFilter =
        opts.filter !== undefined && opts.filter !== null
          ? { and: [fkFilter, opts.filter] }
          : fkFilter;
      const query = normalizeListQuery({
        ...opts,
        filter: mergedFilter,
      });
      const res = await queries.listRecords(
        runtime.appApiName,
        model,
        query,
        assertExpandRead,
        runtime,
        companyId,
        actor,
      );
      return res.data;
    },

    "orm.upsert": async (rawArgs: unknown): Promise<DataRecord> => {
      assertWritable();
      recordDbCall();
      const args = asRecordObject(rawArgs);
      const app = asNonEmptyString(args.app, "app");
      const model = asNonEmptyString(args.model, "model");
      const match = asRecordObject(args.match);
      const data = asRecordObject(args.data);
      const matchEntries = Object.entries(match);
      if (matchEntries.length === 0) {
        throw new ScriptError("INVALID_INPUT", "upsert() requires at least one match field", 400);
      }
      const runtime = await resolveAndAuthorize(app, model, "read");
      const clauses = matchEntries.map(([field, value]) =>
        value === null ? { field, op: "isnull", value: true } : { field, op: "eq", value },
      );
      const filterNode = clauses.length === 1 ? clauses[0] : { and: clauses };
      const found = await queries.listRecords(
        runtime.appApiName,
        model,
        { filter: JSON.stringify(filterNode), limit: 2 },
        assertExpandRead,
        runtime,
        companyId,
        actor,
      );
      if (found.data.length > 1) {
        throw new ScriptError(
          "INVALID_INPUT",
          `upsert() match criteria matched ${found.data.length} records; expected at most 1`,
          409,
        );
      }
      const existing = found.data[0];
      if (existing) {
        await permissions.assertPermission(actor, runtime.modelId, "update");
        return dispatcher.updateRecordWithHooks({
          trx,
          appApiName: runtime.appApiName,
          modelApiName: model,
          id: existing.id,
          body: data,
          actor,
          companyId,
          ifMatch: null,
          correlationId,
          depth: depth + 1,
          budget,
          ...(bypassWorkflowStateGuard ? { bypassWorkflowStateGuard: true } : {}),
        });
      }
      await permissions.assertPermission(actor, runtime.modelId, "create");
      return dispatcher.createRecordWithHooks({
        trx,
        appApiName: runtime.appApiName,
        modelApiName: model,
        body: { ...match, ...data },
        actor,
        companyId,
        correlationId,
        depth: depth + 1,
        budget,
        ...(bypassWorkflowStateGuard ? { bypassWorkflowStateGuard: true } : {}),
      });
    },

    "orm.logNote": async (rawArgs: unknown) => {
      assertWriteSideEffectAllowed("chatter.note");
      recordDbCall();
      const args = asRecordObject(rawArgs);
      const { app, model } = resolveAppAndModelArgs(args);
      const id =
        typeof args.id === "string" && args.id.length > 0
          ? args.id
          : asNonEmptyString(defaultRecordId, "id");
      const body = asNonEmptyString(args.body, "body");
      const effectiveApp = await resolveAppApiName(app);
      const chatter = new ChatterService({
        db: trx as DbClient,
        cache,
        ...(logError ? { logError } : {}),
      });
      return chatter.createChatterNote(effectiveApp, model, id, { body }, actor, companyId);
    },

    "orm.scheduleActivity": async (rawArgs: unknown) => {
      assertWriteSideEffectAllowed("chatter.activity");
      recordDbCall();
      const args = asRecordObject(rawArgs);
      const { app, model } = resolveAppAndModelArgs(args);
      const id =
        typeof args.id === "string" && args.id.length > 0
          ? args.id
          : asNonEmptyString(defaultRecordId, "id");
      const inputObj = asRecordObject(args.input);
      const type = asNonEmptyString(inputObj.type, "type");
      const summary = asNonEmptyString(inputObj.summary, "summary");
      const runtime = await resolveAndAuthorize(app, model, "read");
      const chatter = new ChatterService({
        db: trx as DbClient,
        cache,
        ...(logError ? { logError } : {}),
      });
      const types = await chatter.listActivityTypes(runtime.modelId);
      const matchedType = types.find(
        (t) => t.enabled && (t.name === type || t.id === type || t.id === `default:${type}`),
      );
      if (!matchedType) {
        throw new ChatterError("ACTIVITY_TYPE_NOT_FOUND", `Activity type "${type}" not found`, 404);
      }
      const dueDate =
        typeof inputObj.dueDate === "string" && inputObj.dueDate.length > 0
          ? inputObj.dueDate
          : calendarAddDays(
              calendarTodayUtc(),
              typeof inputObj.dueDays === "number" && Number.isFinite(inputObj.dueDays)
                ? Math.trunc(inputObj.dueDays)
                : matchedType.defaultDueDays,
            );
      return chatter.createRecordActivity(
        runtime.appApiName,
        model,
        id,
        {
          activityTypeId: matchedType.id,
          summary,
          ...(typeof inputObj.note === "string" ? { note: inputObj.note } : {}),
          dueDate,
          ...(typeof inputObj.assignedTo === "string" && inputObj.assignedTo.length > 0
            ? { assignedTo: inputObj.assignedTo }
            : {}),
        },
        actor,
        companyId,
      );
    },

    "orm.transition": async (rawArgs: unknown): Promise<DataRecord> => {
      assertWriteSideEffectAllowed("workflow.transition");
      recordDbCall();
      const args = asRecordObject(rawArgs);
      const { app, model } = resolveAppAndModelArgs(args);
      const id =
        typeof args.id === "string" && args.id.length > 0
          ? args.id
          : asNonEmptyString(defaultRecordId, "id");
      const transitionName = asNonEmptyString(args.transitionName, "transitionName");
      const effectiveApp = await resolveAppApiName(app);
      const workflowExecutor = new WorkflowExecutor(
        trx as DbClient,
        cache,
        logError,
        secretsService,
        httpFetchTransport,
      );
      const res = await workflowExecutor.executeTransitionInTrx(
        trx,
        {
          appApiName: effectiveApp,
          modelApiName: model,
          recordId: id,
          transitionName,
          input: { confirmed: true },
          actor,
          companyId,
          ifMatch: null,
          correlationId,
        },
        budget,
        depth,
        { skipConfirm: true, dispatcher },
      );
      return res.record;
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
      assertWriteSideEffectAllowed("notify.send");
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
      assertWriteSideEffectAllowed("notify.email");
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

    "notify.sendTemplate": async (rawArgs) => {
      assertWriteSideEffectAllowed("notify.sendTemplate");
      recordDbCall();
      const args = asRecordObject(rawArgs);
      const template = asNonEmptyString(args.template, "template");
      const recordId = asNonEmptyString(args.recordId, "recordId");
      const targetApp =
        typeof args.app === "string" && args.app.trim().length > 0 ? args.app.trim() : "";
      const targetModel =
        typeof args.model === "string" && args.model.trim().length > 0 ? args.model.trim() : "";
      if (!targetApp || !targetModel) {
        throw new ScriptError("INVALID_INPUT", "notify.sendTemplate requires app and model", 400);
      }
      const to =
        typeof args.to === "string" && args.to.trim().length > 0 ? args.to.trim() : undefined;
      const cc =
        typeof args.cc === "string" && args.cc.trim().length > 0 ? args.cc.trim() : undefined;
      const replyTo =
        typeof args.replyTo === "string" && args.replyTo.trim().length > 0
          ? args.replyTo.trim()
          : undefined;
      const attachPdf = typeof args.attachPdf === "boolean" ? args.attachPdf : undefined;
      const logToChatter = typeof args.logToChatter === "boolean" ? args.logToChatter : undefined;
      const lang = args.lang === "ar" ? "ar" : "en";

      const pdfRenderer = new ChromiumPdfRenderer();
      const printSvc = new PrintTemplateService(trx as DbClient, cache, pdfRenderer);
      const emailSvc = new EmailTemplateService(trx as DbClient, cache, printSvc);
      try {
        return await emailSvc.sendTemplateForRecord({
          app: targetApp,
          model: targetModel,
          recordId,
          templateName: template,
          ...(to ? { to } : {}),
          ...(cc ? { cc } : {}),
          ...(replyTo ? { replyTo } : {}),
          ...(attachPdf !== undefined ? { attachPdf } : {}),
          ...(logToChatter !== undefined ? { logToChatter } : {}),
          lang,
          companyId,
          user: actor,
        });
      } finally {
        await pdfRenderer.close();
      }
    },

    "secrets.get": async (rawArgs): Promise<string | null> => {
      assertPrivilegedIntegrationAllowed("secrets.get");
      recordDbCall();
      if (!appId || !secretsService) {
        throw new ScriptError(
          "INVALID_INPUT",
          "secrets.get requires an app context and secrets service",
          400,
        );
      }
      const args = asRecordObject(rawArgs);
      const name = asNonEmptyString(args.name, "name");
      const value = await secretsService.getDecryptedSecret(appId, name);
      if (value !== null && value.length > 0) {
        onSecretRetrieved?.(value);
      }
      return value;
    },

    "settings.get": async (rawArgs): Promise<unknown> => {
      recordDbCall();
      if (!appId) {
        throw new ScriptError("INVALID_INPUT", "settings.get requires an app context", 400);
      }
      const args = asRecordObject(rawArgs);
      const key = asNonEmptyString(args.key, "key");
      const modelSlug =
        typeof args.modelSlug === "string" && args.modelSlug.length > 0
          ? args.modelSlug
          : undefined;
      const settingsService = new AppSettingsService(trx as DbClient);
      return settingsService.getSettingValueForScript(appId, companyId, key, modelSlug);
    },

    "currency.base": async (): Promise<string> => {
      recordDbCall();
      if (!companyId) {
        throw new ScriptError("INVALID_INPUT", "currency.base requires an active company", 400);
      }
      const currencyService = new CurrencyService(trx as DbClient);
      return currencyService.getCompanyBaseCurrency(companyId);
    },

    "currency.rate": async (rawArgs): Promise<string> => {
      recordDbCall();
      if (!companyId) {
        throw new ScriptError("INVALID_INPUT", "currency.rate requires an active company", 400);
      }
      const args = asRecordObject(rawArgs);
      const code = asNonEmptyString(args.code, "code");
      const date = typeof args.date === "string" && args.date.length > 0 ? args.date : undefined;
      const currencyService = new CurrencyService(trx as DbClient);
      return currencyService.resolveRateToBase(companyId, code, date);
    },

    "currency.convert": async (rawArgs): Promise<unknown> => {
      recordDbCall();
      if (!companyId) {
        throw new ScriptError("INVALID_INPUT", "currency.convert requires an active company", 400);
      }
      const args = asRecordObject(rawArgs);
      const amount =
        typeof args.amount === "string" || typeof args.amount === "number"
          ? String(args.amount)
          : "";
      const from = asNonEmptyString(args.from, "from");
      const to = typeof args.to === "string" && args.to.length > 0 ? args.to : undefined;
      const date = typeof args.date === "string" && args.date.length > 0 ? args.date : undefined;
      const currencyService = new CurrencyService(trx as DbClient);
      return currencyService.convert(companyId, {
        amount,
        from,
        ...(to ? { to } : {}),
        ...(date ? { date } : {}),
      });
    },

    "ledger.reverse": async (rawArgs): Promise<unknown> => {
      if (dryRun) {
        throw new ScriptError(
          "DRY_RUN_BLOCKED",
          "ledger.reverse() is blocked in dry-run mode",
          400,
        );
      }
      recordDbCall();
      const args = asRecordObject(rawArgs);
      const appName = asNonEmptyString(args.app, "app");
      const modelName = asNonEmptyString(args.model, "model");
      const recordId = asNonEmptyString(args.recordId, "recordId");
      const reversalDate =
        typeof args.reversalDate === "string" && args.reversalDate.length > 0
          ? args.reversalDate
          : undefined;
      const reason = typeof args.reason === "string" ? args.reason : undefined;
      const ledgerService = new LedgerService(trx as DbClient, cache, logError);
      try {
        return await ledgerService.reverseRecord({
          app: appName,
          model: modelName,
          recordId,
          input: {
            ...(reversalDate ? { reversalDate } : {}),
            ...(reason !== undefined ? { reason } : {}),
          },
          companyId,
          user: actor,
        });
      } catch (err) {
        if (err instanceof DataError) {
          throw new ScriptError(err.code, err.message, err.statusCode);
        }
        throw err;
      }
    },

    "doc.convert": async (rawArgs): Promise<unknown> => {
      if (dryRun) {
        throw new ScriptError("DRY_RUN_BLOCKED", "doc.convert() is blocked in dry-run mode", 400);
      }
      recordDbCall();
      const args = asRecordObject(rawArgs);
      const appName = asNonEmptyString(args.app, "app");
      const modelName = asNonEmptyString(args.model, "model");
      const recordId = asNonEmptyString(args.recordId, "recordId");
      const ruleName = asNonEmptyString(args.rule, "rule");
      const lines = Array.isArray(args.lines) ? args.lines : undefined;
      const overrides =
        args.overrides !== null &&
        typeof args.overrides === "object" &&
        !Array.isArray(args.overrides)
          ? (args.overrides as Record<string, unknown>)
          : undefined;
      const docConversionService = new DocConversionService(trx as DbClient, cache, logError);
      try {
        return await docConversionService.executeConversion({
          app: appName,
          model: modelName,
          recordId,
          ruleName,
          input: {
            ...(lines !== undefined ? { lines } : {}),
            ...(overrides !== undefined ? { overrides } : {}),
          },
          companyId,
          user: actor,
        });
      } catch (err) {
        if (err instanceof DataError || err instanceof DocConversionError) {
          throw new ScriptError(err.code, err.message, err.statusCode);
        }
        throw err;
      }
    },

    "portal.createLink": async (rawArgs): Promise<unknown> => {
      if (dryRun) {
        throw new ScriptError(
          "DRY_RUN_BLOCKED",
          "portal.createLink() is blocked in dry-run mode",
          400,
        );
      }
      recordDbCall();
      const args = asRecordObject(rawArgs);
      const appName = asNonEmptyString(args.app, "app");
      const modelName = asNonEmptyString(args.model, "model");
      const recordId = asNonEmptyString(args.recordId, "recordId");
      const input = CreatePortalLinkInputSchema.parse({
        printTemplateName: args.printTemplateName,
        ...(args.lang !== undefined ? { lang: args.lang } : {}),
        ...(args.expiresInDays !== undefined ? { expiresInDays: args.expiresInDays } : {}),
        ...(args.allowAction !== undefined ? { allowAction: args.allowAction } : {}),
        ...(args.approveTransition !== undefined
          ? { approveTransition: args.approveTransition }
          : {}),
        ...(args.rejectTransition !== undefined ? { rejectTransition: args.rejectTransition } : {}),
      });
      const portalService = new PortalLinkService(trx as DbClient, cache);
      try {
        return await portalService.createLink({
          app: appName,
          model: modelName,
          recordId,
          input,
          companyId,
          user: actor,
          actorId: actor.id,
        });
      } catch (err) {
        if (err instanceof DataError || err instanceof PortalLinkError) {
          throw new ScriptError(err.code, err.message, err.statusCode);
        }
        throw err;
      }
    },

    "http.fetch": async (rawArgs) => {
      assertPrivilegedIntegrationAllowed("http.fetch");
      httpCallCount += 1;
      if (httpCallCount > MAX_HTTP_CALLS) {
        throw new ScriptError(
          "SCRIPT_DB_LIMIT",
          `http.fetch exceeded maximum of ${MAX_HTTP_CALLS} calls per script execution`,
          400,
        );
      }
      if (!appId || !secretsService) {
        throw new ScriptError(
          "INVALID_INPUT",
          "http.fetch requires an app context and secrets service",
          400,
        );
      }

      const args = asRecordObject(rawArgs);
      const rawUrl = asNonEmptyString(args.url, "url");
      let parsedUrl: URL;
      try {
        parsedUrl = new URL(rawUrl);
      } catch {
        throw new ScriptError("WEBHOOK_URL_BLOCKED", `Invalid URL "${rawUrl}"`, 400);
      }

      if (parsedUrl.protocol !== "https:") {
        throw new ScriptError("WEBHOOK_URL_BLOCKED", "http.fetch only allows https:// URLs", 403);
      }
      if (parsedUrl.username || parsedUrl.password) {
        throw new ScriptError(
          "WEBHOOK_URL_BLOCKED",
          "http.fetch URLs must not contain embedded credentials",
          403,
        );
      }

      try {
        await assertSafeWebhookUrl(rawUrl, { resolveDns: !httpFetchTransport });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Blocked URL";
        throw new ScriptError("WEBHOOK_URL_BLOCKED", msg, 403);
      }

      const allowlisted = await secretsService.isHostnameAllowlisted(appId, parsedUrl.hostname);
      if (!allowlisted) {
        throw new ScriptError(
          "WEBHOOK_URL_BLOCKED",
          `Hostname "${parsedUrl.hostname}" is not in the app HTTP allowlist`,
          403,
        );
      }

      const opts =
        args.options !== undefined && args.options !== null ? asRecordObject(args.options) : {};
      const method = typeof opts.method === "string" ? opts.method.trim().toUpperCase() : "GET";
      if (!ALLOWED_HTTP_METHODS.has(method)) {
        throw new ScriptError(
          "INVALID_INPUT",
          `Unsupported HTTP method "${method}" in http.fetch`,
          400,
        );
      }

      const headers: Record<string, string> = {};
      if (opts.headers !== undefined && opts.headers !== null) {
        const rawHeaders = asRecordObject(opts.headers);
        for (const [k, v] of Object.entries(rawHeaders)) {
          if (typeof v === "string") {
            headers[k] = v;
          }
        }
      }

      let body: string | undefined;
      if (opts.body !== undefined && opts.body !== null) {
        body = typeof opts.body === "string" ? opts.body : JSON.stringify(opts.body);
      }

      let timeoutMs = MAX_HTTP_TIMEOUT_MS;
      if (opts.timeoutMs !== undefined && opts.timeoutMs !== null) {
        if (
          typeof opts.timeoutMs !== "number" ||
          !Number.isFinite(opts.timeoutMs) ||
          opts.timeoutMs <= 0
        ) {
          throw new ScriptError(
            "INVALID_INPUT",
            "http.fetch options.timeoutMs must be a positive number",
            400,
          );
        }
        timeoutMs = Math.min(Math.floor(opts.timeoutMs), MAX_HTTP_TIMEOUT_MS);
      }

      const transport = httpFetchTransport ?? defaultHttpFetchTransport;
      const res = await transport({
        url: rawUrl,
        method,
        headers,
        ...(body !== undefined ? { body } : {}),
        timeoutMs,
      });

      const bodyBuf = typeof res.body === "string" ? Buffer.from(res.body, "utf8") : res.body;
      if (bodyBuf.byteLength > MAX_HTTP_RESPONSE_BYTES) {
        throw new ScriptError(
          "INVALID_INPUT",
          `http.fetch response exceeded maximum size of ${MAX_HTTP_RESPONSE_BYTES} bytes`,
          400,
        );
      }

      const text = bodyBuf.toString("utf8");
      let json: unknown = null;
      if (text.length > 0) {
        try {
          json = JSON.parse(text) as unknown;
        } catch {
          json = null;
        }
      }

      return {
        ok: res.status >= 200 && res.status < 300,
        status: res.status,
        headers: res.headers,
        text,
        json,
      };
    },

    "rel.resolve": async (rawArgs: unknown): Promise<DataRecord | null> => {
      recordDbCall();
      const args = asRecordObject(rawArgs);
      const { app, model } = resolveAppAndModelArgs(args);
      const field = asNonEmptyString(args.field, "field");
      const runtime = await resolveAndAuthorize(app, model, "read");
      const runtimeField = runtime.fieldsByApiName.get(field);
      if (!runtimeField || runtimeField.type !== "many_to_one" || !runtimeField.relation) {
        throw new ScriptError(
          "INVALID_INPUT",
          `Field "${field}" is not a many_to_one relation on "${runtime.modelApiName}"`,
          400,
        );
      }

      let rawFk: unknown;
      if (typeof args.record === "object" && args.record !== null && !Array.isArray(args.record)) {
        const rec = args.record as Record<string, unknown>;
        if (Object.prototype.hasOwnProperty.call(rec, field)) {
          rawFk = rec[field];
        } else if (typeof rec.id === "string" && rec.id.length > 0) {
          const parent = await queries.getRecord(
            runtime.appApiName,
            runtime.modelApiName,
            rec.id,
            {},
            assertExpandRead,
            runtime,
            companyId,
            actor,
          );
          rawFk = parent[field];
        }
      } else {
        const id =
          typeof args.id === "string" && args.id.length > 0
            ? args.id
            : asNonEmptyString(defaultRecordId, "id");
        const parent = await queries.getRecord(
          runtime.appApiName,
          runtime.modelApiName,
          id,
          {},
          assertExpandRead,
          runtime,
          companyId,
          actor,
        );
        rawFk = parent[field];
      }

      // Always verify caller has read ACL on target model even when FK is null
      await permissions.assertPermission(actor, runtimeField.relation.targetModelId, "read");

      if (rawFk === null || rawFk === undefined || rawFk === "") {
        return null;
      }
      const fkId = asNonEmptyString(rawFk, field);
      const targetRuntime = await cache.getById(trx, runtimeField.relation.targetModelId);
      if (!targetRuntime) {
        return null;
      }
      if (targetRuntime.scope === "company" && !companyId) {
        throw new DataError(
          "NO_COMPANY_ACCESS",
          "An active company membership is required to access this model",
        );
      }
      try {
        return await queries.getRecord(
          targetRuntime.appApiName,
          targetRuntime.modelApiName,
          fkId,
          {},
          assertExpandRead,
          targetRuntime,
          companyId,
          actor,
        );
      } catch (err) {
        if (err instanceof DataError && err.code === "RECORD_NOT_FOUND") {
          return null;
        }
        throw err;
      }
    },

    "rel.lines": async (rawArgs: unknown): Promise<DataRecord[]> => {
      recordDbCall();
      const args = asRecordObject(rawArgs);
      const { app, model } = resolveAppAndModelArgs(args);
      const field = asNonEmptyString(args.field, "field");
      const parentId =
        typeof args.id === "string" && args.id.length > 0
          ? args.id
          : asNonEmptyString(defaultRecordId, "id");
      const runtime = await resolveAndAuthorize(app, model, "read");
      const runtimeField = runtime.fieldsByApiName.get(field);
      if (!runtimeField || runtimeField.type !== "one_to_many" || !runtimeField.relation) {
        throw new ScriptError(
          "INVALID_INPUT",
          `Field "${field}" is not a one_to_many relation on "${runtime.modelApiName}"`,
          400,
        );
      }
      const { targetModelId, inverseFieldId } = runtimeField.relation;
      if (!inverseFieldId) {
        throw new ScriptError(
          "INVALID_INPUT",
          `one_to_many field "${field}" on "${runtime.modelApiName}" is missing an inverse field`,
          400,
        );
      }
      const targetRuntime = await cache.getById(trx, targetModelId);
      if (!targetRuntime) {
        throw new DataError("MODEL_NOT_FOUND", `Target model "${targetModelId}" not found`);
      }
      await permissions.assertPermission(actor, targetRuntime.modelId, "read");
      if (targetRuntime.scope === "company" && !companyId) {
        throw new DataError(
          "NO_COMPANY_ACCESS",
          "An active company membership is required to access this model",
        );
      }
      const inverseField = targetRuntime.fieldsById.get(inverseFieldId);
      if (!inverseField) {
        throw new ScriptError(
          "INVALID_INPUT",
          `Inverse field "${inverseFieldId}" not found on "${targetRuntime.modelApiName}"`,
          400,
        );
      }
      const rawLimit = args.limit;
      const limit =
        typeof rawLimit === "number" && Number.isFinite(rawLimit) && rawLimit > 0
          ? Math.min(Math.floor(rawLimit), MAX_REL_LINES_LIMIT)
          : MAX_REL_LINES_LIMIT;
      const fkFilter: Record<string, unknown> = {
        field: inverseField.apiName,
        op: "eq",
        value: parentId,
      };
      const mergedFilter =
        args.filter !== undefined && args.filter !== null
          ? { and: [fkFilter, args.filter] }
          : fkFilter;
      const query = normalizeListQuery({
        filter: mergedFilter,
        sort: args.sort,
        fields: args.fields,
        limit,
      });
      const res = await queries.listRecords(
        targetRuntime.appApiName,
        targetRuntime.modelApiName,
        query,
        assertExpandRead,
        targetRuntime,
        companyId,
        actor,
      );
      return res.data;
    },

    "pdf.render": async (
      rawArgs: unknown,
    ): Promise<{ attachmentId: string; fileName: string; sizeBytes: number }> => {
      assertWriteSideEffectAllowed("pdf.render");
      pdfRenderCount += 1;
      if (pdfRenderCount > MAX_PDF_RENDERS) {
        throw new ScriptError(
          "SCRIPT_DB_LIMIT",
          `pdf.render exceeded maximum of ${MAX_PDF_RENDERS} call per script run`,
          400,
        );
      }
      recordDbCall();
      const args = asRecordObject(rawArgs);
      const templateKey = asNonEmptyString(args.templateKey, "templateKey");
      const { app, model } = resolveAppAndModelArgs(args);
      const recordId =
        typeof args.recordId === "string" && args.recordId.length > 0
          ? args.recordId
          : asNonEmptyString(defaultRecordId, "recordId");
      const runtime = await resolveAndAuthorize(app, model, "read");
      const lang = args.lang === "ar" ? "ar" : "en";
      const rendered = await getPrintService().renderRecord({
        app: runtime.appApiName,
        model: runtime.modelApiName,
        recordId,
        templateName: templateKey,
        format: "pdf",
        lang,
        companyId,
        user: actor,
      });
      if (rendered.format !== "pdf") {
        throw new ScriptError("SCRIPT_RUNTIME_ERROR", "Expected PDF render output", 500);
      }
      const rawFileName =
        typeof args.fileName === "string" && args.fileName.trim().length > 0
          ? args.fileName.trim()
          : rendered.filename;
      const finalFileName = rawFileName.toLowerCase().endsWith(".pdf")
        ? rawFileName
        : `${rawFileName}.pdf`;
      const attachment = await getAttachmentService().uploadAttachment(
        runtime.appApiName,
        runtime.modelApiName,
        recordId,
        companyId,
        actor,
        {
          filename: finalFileName,
          mimeType: "application/pdf",
          buffer: rendered.buffer,
        },
      );
      return {
        attachmentId: attachment.id,
        fileName: attachment.filename,
        sizeBytes: attachment.sizeBytes,
      };
    },

    "excel.export": async (
      rawArgs: unknown,
    ): Promise<{ attachmentId: string; fileName: string; sizeBytes: number; rowCount: number }> => {
      assertWriteSideEffectAllowed("excel.export");
      excelExportCount += 1;
      if (excelExportCount > MAX_EXCEL_EXPORTS) {
        throw new ScriptError(
          "SCRIPT_DB_LIMIT",
          `excel.export exceeded maximum of ${MAX_EXCEL_EXPORTS} call per script run`,
          400,
        );
      }
      recordDbCall();
      const args = asRecordObject(rawArgs);
      const { app, model } = resolveAppAndModelArgs(args);

      let limit = MAX_EXCEL_EXPORT_ROWS;
      if (args.limit !== undefined && args.limit !== null) {
        if (
          typeof args.limit !== "number" ||
          !Number.isFinite(args.limit) ||
          !Number.isInteger(args.limit) ||
          args.limit < 1 ||
          args.limit > MAX_EXCEL_EXPORT_ROWS
        ) {
          throw new ScriptError(
            "INVALID_INPUT",
            `excel.export limit must be an integer between 1 and ${MAX_EXCEL_EXPORT_ROWS}`,
            400,
          );
        }
        limit = args.limit;
      }

      const runtime = await resolveAndAuthorize(app, model, "read");
      const query = normalizeListQuery({
        filter: args.filter,
        sort: args.sort,
        fields: args.fields,
        limit,
      });
      const res = await queries.listRecords(
        runtime.appApiName,
        runtime.modelApiName,
        query,
        assertExpandRead,
        runtime,
        companyId,
        actor,
      );

      const columns =
        Array.isArray(args.fields) && args.fields.length > 0
          ? args.fields.map((f) => String(f))
          : ["id", ...runtime.fields.map((f) => f.apiName)];
      const rows = res.data.map((record) => columns.map((col) => record[col] ?? null));
      const buffer = await buildXlsxBuffer({
        columns,
        rows,
        sheetName:
          typeof args.sheetName === "string" && args.sheetName.trim().length > 0
            ? args.sheetName.trim()
            : runtime.modelApiName,
      });

      const attachApp =
        typeof args.attachToApp === "string" && args.attachToApp.length > 0
          ? args.attachToApp
          : runtime.appApiName;
      const attachModel =
        typeof args.attachToModel === "string" && args.attachToModel.length > 0
          ? args.attachToModel
          : (defaultModelApiName ?? runtime.modelApiName);
      const attachRecordId =
        typeof args.attachToRecordId === "string" && args.attachToRecordId.length > 0
          ? args.attachToRecordId
          : asNonEmptyString(defaultRecordId, "attachToRecordId");
      const attachRuntime = await resolveAndAuthorize(attachApp, attachModel, "update");

      const rawFileName =
        typeof args.fileName === "string" && args.fileName.trim().length > 0
          ? args.fileName.trim()
          : `${runtime.modelApiName}-export.xlsx`;
      const finalFileName = rawFileName.toLowerCase().endsWith(".xlsx")
        ? rawFileName
        : `${rawFileName}.xlsx`;

      const attachment = await getAttachmentService().uploadAttachment(
        attachRuntime.appApiName,
        attachRuntime.modelApiName,
        attachRecordId,
        companyId,
        actor,
        {
          filename: finalFileName,
          mimeType: XLSX_MIME_TYPE,
          buffer,
        },
      );
      return {
        attachmentId: attachment.id,
        fileName: attachment.filename,
        sizeBytes: attachment.sizeBytes,
        rowCount: res.data.length,
      };
    },
  };
}
