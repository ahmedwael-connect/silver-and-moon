import {
  ActionExecuteInputSchema,
  type AuthUser,
  FieldChangeInputSchema,
  WizardSubmitInputSchema,
  WorkflowTransitionExecuteInputSchema,
} from "@erp/shared";
import type { FastifyInstance, FastifyRequest, preHandlerHookHandler } from "fastify";
import { ActionExecutor } from "../actions/executor.js";
import { resolveActiveCompany } from "../data/company-context.js";
import { DataError } from "../data/errors.js";
import { type ListHistoryQueryInput, listRecordHistory } from "../data/history.js";
import { type DataAction, PermissionService } from "../data/permissions.js";
import { type ListQueryInput, QueryService } from "../data/query.js";
import { type ModelRuntime, ModelRuntimeCache } from "../data/runtime.js";
import { parseIfMatchHeader, RecordService } from "../data/service.js";
import type { DbClient } from "../db/client.js";
import { ScriptDispatcher } from "../scripting/dispatcher.js";
import { WizardExecutor } from "../wizards/executor.js";
import { WorkflowExecutor } from "../workflows/executor.js";

export interface DataRoutesOptions {
  runtimeCache?: ModelRuntimeCache;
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
  const dispatcher = new ScriptDispatcher(db, cache, { logError });
  const executor = new ActionExecutor(db, cache, logError);
  const wizardExecutor = new WizardExecutor(db, cache, logError);
  const workflowExecutor = new WorkflowExecutor(db, cache, logError);
  const queries = new QueryService(db, cache, logError);
  const records = new RecordService(db, cache, logError);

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
      });
      return reply.status(201).send({ data: created });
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
      });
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
      return reply.status(204).send();
    },
  );

  app.get<{
    Params: { app: string; model: string; id: string };
    Querystring: ListHistoryQueryInput;
  }>("/data/:app/:model/:id/history", { preHandler: authPreHandler }, async (request) => {
    const { runtime, companyId } = await resolveAndAuthorize(
      request,
      request.params.app,
      request.params.model,
      "read",
    );

    return listRecordHistory(db, runtime, companyId, request.params.id, request.query);
  });

  app.post<{ Params: { app: string; model: string; id: string } }>(
    "/data/:app/:model/:id/archive",
    { preHandler: authPreHandler },
    async (request) => {
      const ifMatch = parseIfMatchHeader(request.headers["if-match"]);
      const { runtime, userId, companyId } = await resolveAndAuthorize(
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
      );
      return { data: archived };
    },
  );

  app.post<{ Params: { app: string; model: string; id: string } }>(
    "/data/:app/:model/:id/restore",
    { preHandler: authPreHandler },
    async (request) => {
      const ifMatch = parseIfMatchHeader(request.headers["if-match"]);
      const { runtime, userId, companyId } = await resolveAndAuthorize(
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
}
