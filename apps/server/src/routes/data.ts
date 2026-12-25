import {
  ActionExecuteInputSchema,
  type AuthUser,
  BulkOperationSchema,
  CreateSavedViewInputSchema,
  evaluateFilterNodeOnRecord,
  FieldChangeInputSchema,
  type FilterNode,
  type ImportColumnMapping,
  ImportColumnMappingSchema,
  MAX_CSV_IMPORT_BYTES,
  OnLoadInputSchema,
  type RecordStatItem,
  RelationOptionsRequestSchema,
  ResolveRelatedRequestSchema,
  UpdateSavedViewInputSchema,
  WizardSubmitInputSchema,
  WorkflowTransitionExecuteInputSchema,
} from "@erp/shared";
import type { FastifyInstance, FastifyRequest, preHandlerHookHandler } from "fastify";
import { ActionExecutor } from "../actions/executor.js";
import { AggregateService } from "../data/aggregate.js";
import { BulkRecordError, BulkService } from "../data/bulk.js";
import { resolveActiveCompany } from "../data/company-context.js";
import { CsvService } from "../data/csv.js";
import { DataError } from "../data/errors.js";
import { type ListHistoryQueryInput, listRecordHistory } from "../data/history.js";
import { type DataAction, PermissionService } from "../data/permissions.js";
import { type ListQueryInput, QueryService } from "../data/query.js";
import { queryRelationOptions } from "../data/relations.js";
import { type ModelRuntime, ModelRuntimeCache } from "../data/runtime.js";
import { resolveStatButtonsForModel } from "../data/stat-buttons.js";
import { GlobalSearchService } from "../data/search.js";
import { parseIfMatchHeader, type AutomationTriggerHook, RecordService } from "../data/service.js";
import { SavedViewsService } from "../data/views.js";
import type { DbClient } from "../db/client.js";
import { withCompanyDbContext } from "../db/rls.js";
import { ScriptDispatcher } from "../scripting/dispatcher.js";
import type { HttpFetchTransport } from "../scripting/sdk-handlers.js";
import type { AppSecretsService } from "../scripting/secrets.js";
import { WizardExecutor } from "../wizards/executor.js";
import { WorkflowExecutor } from "../workflows/executor.js";

export interface DataRoutesOptions {
  runtimeCache?: ModelRuntimeCache;
  dataDb?: DbClient;
  secretsService?: AppSecretsService;
  httpFetchTransport?: HttpFetchTransport;
  onAutomationTrigger?: AutomationTriggerHook;
}

export async function registerDataRoutes(
  app: FastifyInstance,
  db: DbClient,
  authPreHandler: preHandlerHookHandler | preHandlerHookHandler[],
  options?: DataRoutesOptions,
): Promise<void> {
  const cache = options?.runtimeCache ?? new ModelRuntimeCache();
  const permissions = new PermissionService(db);
  const logError = (err: unknown): void => {
    app.log.error({ err }, "Unexpected database error in data API");
  };
  const dataDb = options?.dataDb;
  const secretsService = options?.secretsService;
  const httpFetchTransport = options?.httpFetchTransport;
  const dispatcher = new ScriptDispatcher(db, cache, {
    logError,
    ...(dataDb ? { dataDb } : {}),
    ...(secretsService ? { secretsService } : {}),
    ...(httpFetchTransport ? { httpFetchTransport } : {}),
  });
  const executor = new ActionExecutor(
    db,
    cache,
    logError,
    secretsService,
    httpFetchTransport,
    dataDb,
  );
  const wizardExecutor = new WizardExecutor(
    db,
    cache,
    logError,
    dataDb,
    secretsService,
    httpFetchTransport,
  );
  const onAutomationTrigger = options?.onAutomationTrigger;
  const workflowExecutor = new WorkflowExecutor(
    db,
    cache,
    logError,
    secretsService,
    httpFetchTransport,
    dataDb,
    onAutomationTrigger,
  );
  const queries = new QueryService(db, cache, logError, dataDb);
  const aggregateService = new AggregateService(db, dataDb, cache);
  const records = new RecordService(db, cache, logError, dataDb, onAutomationTrigger);
  const csvService = new CsvService(db, cache, logError, dataDb);
  const globalSearch = new GlobalSearchService(db, cache, queries);
  const bulkService = new BulkService({
    db,
    dataDb,
    cache,
    permissions,
    dispatcher,
    records,
    executor,
  });
  const savedViews = new SavedViewsService(db);

  async function resolveAndAuthorize(
    request: FastifyRequest,
    appApiName: string,
    modelApiName: string,
    action: DataAction | readonly DataAction[],
  ): Promise<{
    runtime: ModelRuntime;
    userId: string;
    authUser: AuthUser;
    companyId: string | null;
  }> {
    const user = request.user;
    if (!user) {
      throw new DataError("PERMISSION_DENIED", "Authentication required");
    }
    const runtime = await cache.resolveByApiName(db, appApiName, modelApiName);
    if (!runtime) {
      const uninstalledApp = await db
        .selectFrom("_sys_apps")
        .select(["id"])
        .where("api_name", "=", appApiName)
        .where("installed_state", "=", "uninstalled")
        .executeTakeFirst();
      if (uninstalledApp) {
        throw new DataError(
          "GALLERY_APP_UNINSTALLED",
          `App "${appApiName}" is currently uninstalled`,
        );
      }
      throw new DataError("MODEL_NOT_FOUND", `Model "${appApiName}.${modelApiName}" not found`);
    }
    if (Array.isArray(action)) {
      await permissions.assertAnyPermission(user, runtime.modelId, action);
    } else {
      await permissions.assertPermission(user, runtime.modelId, action as DataAction);
    }
    const activeCompany = await resolveActiveCompany(db, request);
    if (runtime.scope === "company" && !activeCompany) {
      throw new DataError(
        "NO_COMPANY_ACCESS",
        "An active company membership is required to access this model",
      );
    }
    return {
      runtime,
      userId: user.id,
      authUser: user,
      companyId: activeCompany?.id ?? null,
    };
  }

  app.get<{
    Querystring: { q?: string; limit?: unknown };
  }>("/data/search", { preHandler: authPreHandler }, async (request) => {
    const user = request.user;
    if (!user) {
      throw new DataError("PERMISSION_DENIED", "Authentication required");
    }
    const activeCompany = await resolveActiveCompany(db, request);
    const rawQ = typeof request.query.q === "string" ? request.query.q : "";
    const parsedLimit = request.query.limit !== undefined ? Number(request.query.limit) : 20;
    return globalSearch.search(user, activeCompany?.id ?? null, rawQ, parsedLimit);
  });

  app.get<{
    Params: { app: string; model: string };
    Querystring: ListQueryInput;
  }>("/data/:app/:model", { preHandler: authPreHandler }, async (request) => {
    const { runtime, authUser, companyId } = await resolveAndAuthorize(
      request,
      request.params.app,
      request.params.model,
      "read",
    );

    return queries.listRecords(
      request.params.app,
      request.params.model,
      request.query,
      (targetModelId) => permissions.assertPermission(authUser, targetModelId, "read"),
      runtime,
      companyId,
      authUser,
    );
  });

  app.post<{ Params: { app: string; model: string } }>(
    "/data/:app/:model",
    { preHandler: authPreHandler },
    async (request, reply) => {
      const { runtime, authUser, companyId } = await resolveAndAuthorize(
        request,
        request.params.app,
        request.params.model,
        "create",
      );

      const created = await dispatcher.createRecordWithHooks({
        appApiName: request.params.app,
        modelApiName: request.params.model,
        body: request.body,
        actor: authUser,
        runtime,
        companyId,
        correlationId: request.id,
        authorizeModel: (targetModelId, action) =>
          permissions.assertPermission(authUser, targetModelId, action),
      });
      if (onAutomationTrigger) {
        await onAutomationTrigger({
          appId: runtime.appId,
          modelId: runtime.modelId,
          appApiName: runtime.appApiName,
          modelApiName: runtime.modelApiName,
          recordId: created.id,
          trigger: "on_create",
          record: created as Record<string, unknown>,
          companyId: runtime.scope === "company" ? companyId : null,
          user: authUser,
        });
      }
      return reply.status(201).send({ data: created });
    },
  );

  app.post<{
    Params: { app: string; model: string };
  }>("/data/:app/:model/aggregate", { preHandler: authPreHandler }, async (request) => {
    const { authUser, runtime, companyId } = await resolveAndAuthorize(
      request,
      request.params.app,
      request.params.model,
      "read",
    );
    return aggregateService.aggregate(runtime, companyId, request.body, authUser);
  });

  app.post<{
    Params: { app: string; model: string };
  }>("/data/:app/:model/pivot", { preHandler: authPreHandler }, async (request) => {
    const { authUser, runtime, companyId } = await resolveAndAuthorize(
      request,
      request.params.app,
      request.params.model,
      "read",
    );
    return aggregateService.pivot(runtime, companyId, request.body, authUser);
  });

  app.post<{
    Params: { app: string; model: string; fieldApiName: string };
  }>(
    "/data/:app/:model/relation-options/:fieldApiName",
    { preHandler: authPreHandler },
    async (request) => {
      const { authUser, runtime, companyId } = await resolveAndAuthorize(
        request,
        request.params.app,
        request.params.model,
        "read",
      );
      const parsed = RelationOptionsRequestSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        throw new DataError("INVALID_QUERY", parsed.error.issues.map((i) => i.message).join("; "));
      }
      return withCompanyDbContext({ db, dataDb, companyId }, (trx) =>
        queryRelationOptions({
          db: trx,
          cache,
          runtime,
          fieldApiName: request.params.fieldApiName,
          request: parsed.data,
          companyId,
          authorizeModel: (targetModelId, action) =>
            permissions.assertPermission(authUser, targetModelId, action),
          user: authUser,
        }),
      );
    },
  );

  app.get<{
    Params: { app: string; model: string };
    Querystring: ListQueryInput;
  }>("/data/:app/:model/export.csv", { preHandler: authPreHandler }, async (request, reply) => {
    const { runtime, companyId, authUser } = await resolveAndAuthorize(
      request,
      request.params.app,
      request.params.model,
      "read",
    );

    const stream = csvService.exportCsvStream(runtime, companyId, request.query, authUser);
    const safeModel = request.params.model.replace(/[^a-zA-Z0-9_-]/g, "_");
    reply.header("Content-Type", "text/csv; charset=utf-8");
    reply.header("Content-Disposition", `attachment; filename="${safeModel}-export.csv"`);
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("Cache-Control", "private, no-store");
    return reply.send(stream);
  });

  app.get<{
    Params: { app: string; model: string };
    Querystring: ListQueryInput & { lang?: string };
  }>("/data/:app/:model/export.xlsx", { preHandler: authPreHandler }, async (request, reply) => {
    const { runtime, companyId, authUser } = await resolveAndAuthorize(
      request,
      request.params.app,
      request.params.model,
      "read",
    );

    const buffer = await csvService.exportXlsxBuffer(
      runtime,
      companyId,
      request.query,
      authUser,
      request.query.lang,
    );
    const safeModel = request.params.model.replace(/[^a-zA-Z0-9_-]/g, "_");
    reply.header(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    reply.header("Content-Disposition", `attachment; filename="${safeModel}-export.xlsx"`);
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("Cache-Control", "private, no-store");
    return reply.send(buffer);
  });

  app.post<{
    Params: { app: string; model: string };
  }>(
    "/data/:app/:model/import/preview",
    {
      preHandler: authPreHandler,
      bodyLimit: MAX_CSV_IMPORT_BYTES + 65536,
    },
    async (request, reply) => {
      const { runtime, authUser } = await resolveAndAuthorize(
        request,
        request.params.app,
        request.params.model,
        ["create", "update"],
      );

      if (!request.isMultipart()) {
        throw new DataError(
          "CSV_INVALID",
          "Expected multipart upload containing a .csv or .xlsx file",
        );
      }
      const part = await request.file();
      if (!part) {
        throw new DataError("CSV_INVALID", "Missing file in multipart upload");
      }
      const buf = await part.toBuffer();
      if (buf.byteLength > MAX_CSV_IMPORT_BYTES) {
        throw new DataError(
          "CSV_TOO_LARGE",
          `Import payload exceeds maximum allowed size of ${MAX_CSV_IMPORT_BYTES} bytes`,
        );
      }
      const preview = await csvService.previewImport(runtime, buf, part.filename, authUser);
      return reply.status(200).send(preview);
    },
  );

  app.post<{
    Params: { app: string; model: string };
    Querystring: { dryRun?: string; upsertKey?: string };
  }>(
    "/data/:app/:model/import",
    {
      preHandler: authPreHandler,
      bodyLimit: MAX_CSV_IMPORT_BYTES + 65536,
    },
    async (request, reply) => {
      const { runtime, authUser, companyId } = await resolveAndAuthorize(
        request,
        request.params.app,
        request.params.model,
        ["create", "update"],
      );

      const rawDryRun = request.query.dryRun;
      if (rawDryRun !== undefined && rawDryRun !== "true" && rawDryRun !== "false") {
        throw new DataError(
          "INVALID_QUERY",
          `Invalid dryRun parameter "${rawDryRun}". Expected "true" or "false".`,
        );
      }
      const dryRun = rawDryRun === "true";

      let fileBuffer: Buffer | undefined;
      let filename: string | undefined;
      let csvText: string | undefined;
      let rawMapping: string | undefined;
      let upsertKey: string | undefined = request.query.upsertKey;

      if (request.isMultipart()) {
        for await (const part of request.parts()) {
          if (part.type === "file") {
            const buf = await part.toBuffer();
            if (buf.byteLength > MAX_CSV_IMPORT_BYTES) {
              throw new DataError(
                "CSV_TOO_LARGE",
                `Import payload exceeds maximum allowed size of ${MAX_CSV_IMPORT_BYTES} bytes`,
              );
            }
            fileBuffer = buf;
            filename = part.filename;
          } else if (part.fieldname === "mapping" && typeof part.value === "string") {
            rawMapping = part.value;
          } else if (part.fieldname === "upsertKey" && typeof part.value === "string") {
            upsertKey = part.value;
          }
        }
        if (!fileBuffer) {
          throw new DataError("CSV_INVALID", "Missing file in multipart upload");
        }
      } else if (typeof request.body === "string") {
        csvText = request.body;
      } else if (
        typeof request.body === "object" &&
        request.body !== null &&
        "csv" in request.body &&
        typeof (request.body as { csv: unknown }).csv === "string"
      ) {
        const bodyObj = request.body as {
          csv: string;
          mapping?: unknown;
          upsertKey?: unknown;
        };
        csvText = bodyObj.csv;
        if (typeof bodyObj.upsertKey === "string") {
          upsertKey = bodyObj.upsertKey;
        }
        if (bodyObj.mapping !== undefined) {
          rawMapping =
            typeof bodyObj.mapping === "string" ? bodyObj.mapping : JSON.stringify(bodyObj.mapping);
        }
      } else {
        throw new DataError(
          "CSV_INVALID",
          "Expected multipart CSV/Excel file, text/csv body, or JSON { csv } payload",
        );
      }

      let mapping: ImportColumnMapping | undefined;
      if (rawMapping !== undefined && rawMapping.trim() !== "") {
        let parsedJson: unknown;
        try {
          parsedJson = JSON.parse(rawMapping);
        } catch {
          throw new DataError("INVALID_QUERY", "Invalid JSON in mapping parameter");
        }
        const parsedMapping = ImportColumnMappingSchema.safeParse(parsedJson);
        if (!parsedMapping.success) {
          throw new DataError(
            "INVALID_QUERY",
            `Invalid mapping parameter: ${parsedMapping.error.issues.map((i) => i.message).join("; ")}`,
          );
        }
        mapping = parsedMapping.data;
      }

      const result = await csvService.importTabular(
        runtime,
        companyId,
        authUser,
        {
          ...(fileBuffer !== undefined ? { buffer: fileBuffer } : {}),
          ...(csvText !== undefined ? { csvText } : {}),
          ...(filename !== undefined ? { filename } : {}),
          ...(mapping !== undefined ? { mapping } : {}),
          ...(upsertKey !== undefined ? { upsertKey } : {}),
        },
        dryRun,
        request.id,
      );

      if (!dryRun && result.errors.length > 0) {
        return reply.status(400).send({
          error: {
            code: "IMPORT_VALIDATION_FAILED",
            message: `CSV import failed with ${result.errorRows} error row(s)`,
          },
          ...result,
        });
      }

      return reply.status(200).send(result);
    },
  );

  app.post<{ Params: { app: string; model: string } }>(
    "/data/:app/:model/bulk",
    { preHandler: authPreHandler },
    async (request, reply) => {
      const user = request.user;
      if (!user) {
        throw new DataError("PERMISSION_DENIED", "Authentication required");
      }
      const operation = BulkOperationSchema.parse(request.body);
      const activeCompany = await resolveActiveCompany(db, request);
      try {
        const res = await bulkService.execute({
          appApiName: request.params.app,
          modelApiName: request.params.model,
          operation,
          actor: user,
          companyId: activeCompany?.id ?? null,
          correlationId: request.id,
        });
        return reply.status(200).send(res);
      } catch (err) {
        if (err instanceof BulkRecordError) {
          return reply.status(err.statusCode).send({
            error: {
              code: err.code,
              message: err.reason,
              ...(err.details !== undefined ? { details: err.details } : {}),
            },
            failedRecordId: err.failedRecordId,
            failedIndex: err.failedIndex,
            reason: err.reason,
          });
        }
        throw err;
      }
    },
  );

  app.get<{ Params: { app: string; model: string } }>(
    "/data/:app/:model/views",
    { preHandler: authPreHandler },
    async (request) => {
      const { runtime, authUser, companyId } = await resolveAndAuthorize(
        request,
        request.params.app,
        request.params.model,
        "read",
      );
      const data = await savedViews.listViews({ runtime, actor: authUser, companyId });
      return { data };
    },
  );

  app.post<{ Params: { app: string; model: string } }>(
    "/data/:app/:model/views",
    { preHandler: authPreHandler },
    async (request, reply) => {
      const { runtime, authUser, companyId } = await resolveAndAuthorize(
        request,
        request.params.app,
        request.params.model,
        "read",
      );
      const input = CreateSavedViewInputSchema.parse(request.body);
      const data = await savedViews.createView({ runtime, actor: authUser, companyId, input });
      return reply.status(201).send({ data });
    },
  );

  app.patch<{ Params: { app: string; model: string; viewId: string } }>(
    "/data/:app/:model/views/:viewId",
    { preHandler: authPreHandler },
    async (request) => {
      const { runtime, authUser, companyId } = await resolveAndAuthorize(
        request,
        request.params.app,
        request.params.model,
        "read",
      );
      const input = UpdateSavedViewInputSchema.parse(request.body);
      const data = await savedViews.updateView({
        runtime,
        actor: authUser,
        companyId,
        viewId: request.params.viewId,
        input,
      });
      return { data };
    },
  );

  app.delete<{ Params: { app: string; model: string; viewId: string } }>(
    "/data/:app/:model/views/:viewId",
    { preHandler: authPreHandler },
    async (request, reply) => {
      const { runtime, authUser, companyId } = await resolveAndAuthorize(
        request,
        request.params.app,
        request.params.model,
        "read",
      );
      await savedViews.deleteView({
        runtime,
        actor: authUser,
        companyId,
        viewId: request.params.viewId,
      });
      return reply.status(204).send();
    },
  );

  app.get<{
    Params: { app: string; model: string; id: string };
    Querystring: { fields?: string; expand?: string };
  }>("/data/:app/:model/:id", { preHandler: authPreHandler }, async (request) => {
    const { runtime, authUser, companyId } = await resolveAndAuthorize(
      request,
      request.params.app,
      request.params.model,
      "read",
    );

    const record = await queries.getRecord(
      request.params.app,
      request.params.model,
      request.params.id,
      { fields: request.query.fields, expand: request.query.expand },
      (targetModelId) => permissions.assertPermission(authUser, targetModelId, "read"),
      runtime,
      companyId,
      authUser,
    );
    return { data: record };
  });

  app.patch<{ Params: { app: string; model: string; id: string } }>(
    "/data/:app/:model/:id",
    { preHandler: authPreHandler },
    async (request) => {
      const ifMatch = parseIfMatchHeader(request.headers["if-match"]);
      const { runtime, authUser, companyId } = await resolveAndAuthorize(
        request,
        request.params.app,
        request.params.model,
        "update",
      );

      const updated = await dispatcher.updateRecordWithHooks({
        appApiName: request.params.app,
        modelApiName: request.params.model,
        id: request.params.id,
        body: request.body,
        actor: authUser,
        runtime,
        companyId,
        ifMatch,
        correlationId: request.id,
        authorizeModel: (targetModelId, action) =>
          permissions.assertPermission(authUser, targetModelId, action),
      });
      if (onAutomationTrigger) {
        const changedFields =
          typeof request.body === "object" && request.body !== null && !Array.isArray(request.body)
            ? Object.keys(request.body as Record<string, unknown>)
            : [];
        await onAutomationTrigger({
          appId: runtime.appId,
          modelId: runtime.modelId,
          appApiName: runtime.appApiName,
          modelApiName: runtime.modelApiName,
          recordId: request.params.id,
          trigger: "on_update",
          record: updated as Record<string, unknown>,
          changedFields,
          companyId: runtime.scope === "company" ? companyId : null,
          user: authUser,
        });
      }
      return { data: updated };
    },
  );

  app.delete<{ Params: { app: string; model: string; id: string } }>(
    "/data/:app/:model/:id",
    { preHandler: authPreHandler },
    async (request, reply) => {
      const ifMatch = parseIfMatchHeader(request.headers["if-match"]);
      const { runtime, authUser, companyId } = await resolveAndAuthorize(
        request,
        request.params.app,
        request.params.model,
        "delete",
      );

      await dispatcher.deleteRecordWithHooks({
        appApiName: request.params.app,
        modelApiName: request.params.model,
        id: request.params.id,
        actor: authUser,
        runtime,
        companyId,
        ifMatch,
        correlationId: request.id,
      });
      if (onAutomationTrigger) {
        await onAutomationTrigger({
          appId: runtime.appId,
          modelId: runtime.modelId,
          appApiName: runtime.appApiName,
          modelApiName: runtime.modelApiName,
          recordId: request.params.id,
          trigger: "on_archive_or_delete",
          record: { id: request.params.id },
          companyId: runtime.scope === "company" ? companyId : null,
          user: authUser,
        });
      }
      return reply.status(204).send();
    },
  );

  app.get<{
    Params: { app: string; model: string; id: string };
    Querystring: ListHistoryQueryInput;
  }>("/data/:app/:model/:id/history", { preHandler: authPreHandler }, async (request) => {
    const { runtime, companyId, authUser } = await resolveAndAuthorize(
      request,
      request.params.app,
      request.params.model,
      "read",
    );

    return listRecordHistory(db, runtime, companyId, request.params.id, request.query, authUser);
  });

  app.post<{ Params: { app: string; model: string; id: string } }>(
    "/data/:app/:model/:id/archive",
    { preHandler: authPreHandler },
    async (request) => {
      const ifMatch = parseIfMatchHeader(request.headers["if-match"]);
      const { runtime, userId, authUser, companyId } = await resolveAndAuthorize(
        request,
        request.params.app,
        request.params.model,
        "delete",
      );

      const archived = await records.archiveRecord(
        request.params.app,
        request.params.model,
        request.params.id,
        userId,
        runtime,
        companyId,
        ifMatch,
        authUser,
      );
      return { data: archived };
    },
  );

  app.post<{ Params: { app: string; model: string; id: string } }>(
    "/data/:app/:model/:id/restore",
    { preHandler: authPreHandler },
    async (request) => {
      const ifMatch = parseIfMatchHeader(request.headers["if-match"]);
      const { runtime, userId, authUser, companyId } = await resolveAndAuthorize(
        request,
        request.params.app,
        request.params.model,
        ["update", "delete"],
      );

      const restored = await records.restoreRecord(
        request.params.app,
        request.params.model,
        request.params.id,
        userId,
        runtime,
        companyId,
        ifMatch,
        authUser,
      );
      return { data: restored };
    },
  );

  app.post<{ Params: { app: string; model: string; actionName: string } }>(
    "/data/:app/:model/actions/:actionName",
    { preHandler: authPreHandler },
    async (request, reply) => {
      const user = request.user;
      if (!user) {
        throw new DataError("PERMISSION_DENIED", "Authentication required");
      }
      const input = ActionExecuteInputSchema.parse(request.body ?? {});
      const activeCompany = await resolveActiveCompany(db, request);
      const res = await executor.executeAction({
        appApiName: request.params.app,
        modelApiName: request.params.model,
        recordId: null,
        actionName: request.params.actionName,
        input,
        actor: user,
        companyId: activeCompany?.id ?? null,
        correlationId: request.id,
      });
      return reply.status(200).send(res);
    },
  );

  app.post<{ Params: { app: string; model: string; id: string; actionName: string } }>(
    "/data/:app/:model/:id/actions/:actionName",
    { preHandler: authPreHandler },
    async (request, reply) => {
      const user = request.user;
      if (!user) {
        throw new DataError("PERMISSION_DENIED", "Authentication required");
      }
      const input = ActionExecuteInputSchema.parse(request.body ?? {});
      const activeCompany = await resolveActiveCompany(db, request);
      const res = await executor.executeAction({
        appApiName: request.params.app,
        modelApiName: request.params.model,
        recordId: request.params.id,
        actionName: request.params.actionName,
        input,
        actor: user,
        companyId: activeCompany?.id ?? null,
        correlationId: request.id,
      });
      return reply.status(200).send(res);
    },
  );

  app.post<{ Params: { app: string; wizardName: string } }>(
    "/data/:app/wizards/:wizardName/submit",
    { preHandler: authPreHandler },
    async (request, reply) => {
      const user = request.user;
      if (!user) {
        throw new DataError("PERMISSION_DENIED", "Authentication required");
      }
      const input = WizardSubmitInputSchema.parse(request.body ?? {});
      const activeCompany = await resolveActiveCompany(db, request);
      const res = await wizardExecutor.submitWizard({
        appApiName: request.params.app,
        wizardName: request.params.wizardName,
        input,
        actor: user,
        companyId: activeCompany?.id ?? null,
        correlationId: request.id,
      });
      return reply.status(200).send(res);
    },
  );

  app.post<{ Params: { app: string; model: string } }>(
    "/data/:app/:model/field-change",
    { preHandler: authPreHandler },
    async (request, reply) => {
      const user = request.user;
      if (!user) {
        throw new DataError("PERMISSION_DENIED", "Authentication required");
      }
      const input = FieldChangeInputSchema.parse(request.body ?? {});
      const activeCompany = await resolveActiveCompany(db, request);
      const res = await wizardExecutor.runFieldChange({
        appApiName: request.params.app,
        modelApiName: request.params.model,
        input,
        actor: user,
        companyId: activeCompany?.id ?? null,
        correlationId: request.id,
      });
      return reply.status(200).send(res);
    },
  );

  app.post<{ Params: { app: string; model: string } }>(
    "/data/:app/:model/resolve-related",
    { preHandler: authPreHandler },
    async (request, reply) => {
      const user = request.user;
      if (!user) {
        throw new DataError("PERMISSION_DENIED", "Authentication required");
      }
      const parsed = ResolveRelatedRequestSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        throw new DataError(
          "VALIDATION_FAILED",
          parsed.error.issues[0]?.message ?? "Invalid resolve-related request",
        );
      }
      const activeCompany = await resolveActiveCompany(db, request);
      const res = await records.resolveRelatedForForm({
        app: request.params.app,
        model: request.params.model,
        changedField: parsed.data.changedField,
        values: parsed.data.values,
        companyId: activeCompany?.id ?? null,
        user,
      });
      return reply.status(200).send(res);
    },
  );

  app.post<{ Params: { app: string; model: string } }>(
    "/data/:app/:model/on-load",
    { preHandler: authPreHandler },
    async (request, reply) => {
      const user = request.user;
      if (!user) {
        throw new DataError("PERMISSION_DENIED", "Authentication required");
      }
      const input = OnLoadInputSchema.parse(request.body ?? {});
      const activeCompany = await resolveActiveCompany(db, request);
      const res = await wizardExecutor.runOnLoad({
        appApiName: request.params.app,
        modelApiName: request.params.model,
        input,
        actor: user,
        companyId: activeCompany?.id ?? null,
        correlationId: request.id,
      });
      return reply.status(200).send(res);
    },
  );

  app.post<{ Params: { app: string; model: string; id: string; transitionName: string } }>(
    "/data/:app/:model/:id/transitions/:transitionName",
    { preHandler: authPreHandler },
    async (request, reply) => {
      const user = request.user;
      if (!user) {
        throw new DataError("PERMISSION_DENIED", "Authentication required");
      }
      const ifMatch = parseIfMatchHeader(request.headers["if-match"]);
      const input = WorkflowTransitionExecuteInputSchema.parse(request.body ?? {});
      const activeCompany = await resolveActiveCompany(db, request);
      const res = await workflowExecutor.executeTransition({
        appApiName: request.params.app,
        modelApiName: request.params.model,
        recordId: request.params.id,
        transitionName: request.params.transitionName,
        input,
        actor: user,
        companyId: activeCompany?.id ?? null,
        ifMatch,
        correlationId: request.id,
      });
      return reply.status(200).send(res);
    },
  );

  app.get<{ Params: { app: string; model: string; id: string } }>(
    "/data/:app/:model/:id/stats",
    { preHandler: authPreHandler },
    async (request, reply) => {
      const { runtime, authUser, companyId } = await resolveAndAuthorize(
        request,
        request.params.app,
        request.params.model,
        "read",
      );

      // Verify parent record exists and is visible under company scope & M32 record rules.
      const parentRecord = await queries.getRecord(
        request.params.app,
        request.params.model,
        request.params.id,
        undefined,
        undefined,
        runtime,
        companyId,
        authUser,
      );

      const statButtons = await resolveStatButtonsForModel(db, {
        modelId: runtime.modelId,
        user: authUser,
        overrides: runtime.statButtons,
      });

      const stats: RecordStatItem[] = [];
      for (const btn of statButtons) {
        if (btn.visibleWhen && !evaluateFilterNodeOnRecord(btn.visibleWhen, parentRecord)) {
          continue;
        }

        const linkFilter: FilterNode = {
          field: btn.filterField,
          op: "eq",
          value: request.params.id,
        };
        const strictFilter: FilterNode = btn.domain
          ? { and: [linkFilter, btn.domain] }
          : linkFilter;

        try {
          const listRes = await queries.listRecords(
            btn.app,
            btn.model,
            {
              filter: JSON.stringify(strictFilter),
              limit: 1,
              offset: 0,
              withTotal: true,
            },
            (targetModelId) => permissions.assertPermission(authUser, targetModelId, "read"),
            undefined,
            companyId,
            authUser,
          );

          const count = listRes.page.total ?? 0;
          if (btn.hideWhenZero && count === 0) {
            continue;
          }

          const firstRow = count === 1 ? listRes.data[0] : undefined;
          const singleRecordId =
            firstRow && typeof firstRow["id"] === "string" ? firstRow["id"] : null;

          let metricValue: number | null = null;
          if ((btn.metric === "sum" || btn.metric === "avg") && btn.metricField) {
            try {
              const targetRt = await cache.resolveByApiName(db, btn.app, btn.model);
              if (!targetRt) {
                metricValue = null;
              } else {
                await permissions.assertPermission(authUser, targetRt.modelId, "read");
                const aggRes = await aggregateService.aggregate(
                  targetRt,
                  companyId,
                  {
                    groupBy: [],
                    metrics: [
                      {
                        fn: btn.metric,
                        field: btn.metricField,
                        alias: "metric_val",
                      },
                    ],
                    filter: strictFilter,
                    limit: 1,
                  },
                  authUser,
                );
                const rawVal = aggRes.rows[0]?.["metric_val"];
                if (typeof rawVal === "number" && Number.isFinite(rawVal)) {
                  metricValue = rawVal;
                } else if (typeof rawVal === "string" && rawVal.trim().length > 0) {
                  const parsed = Number(rawVal);
                  metricValue = Number.isFinite(parsed) ? parsed : null;
                } else {
                  metricValue = 0;
                }
              }
            } catch {
              metricValue = null;
            }
          }

          stats.push({
            key: btn.key,
            app: btn.app,
            model: btn.model,
            filterField: btn.filterField,
            label: btn.label,
            ...(btn.icon ? { icon: btn.icon } : {}),
            count,
            ...(btn.domain !== undefined ? { domain: btn.domain } : {}),
            ...(btn.metric ? { metric: btn.metric } : {}),
            ...(btn.metricFormat ? { metricFormat: btn.metricFormat } : {}),
            ...(btn.metric === "sum" || btn.metric === "avg" ? { metricValue } : {}),
            ...(btn.accent ? { accent: btn.accent } : {}),
            ...(btn.openSingleDirectly !== undefined
              ? { openSingleDirectly: btn.openSingleDirectly }
              : {}),
            ...(singleRecordId ? { singleRecordId } : {}),
          });
        } catch (err) {
          if (
            err instanceof DataError &&
            (err.code === "FIELD_ACCESS_DENIED" || err.code === "NO_COMPANY_ACCESS")
          ) {
            continue;
          }
          throw err;
        }
      }

      return reply.status(200).send({ stats });
    },
  );
}
