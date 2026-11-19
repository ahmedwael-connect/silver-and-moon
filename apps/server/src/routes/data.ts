import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import { DataError } from "../data/errors.js";
import { type DataAction, PermissionService } from "../data/permissions.js";
import { type ListQueryInput, QueryService } from "../data/query.js";
import { type ModelRuntime, ModelRuntimeCache } from "../data/runtime.js";
import { RecordService } from "../data/service.js";
import type { DbClient } from "../db/client.js";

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
  const records = new RecordService(db, cache, logError);
  const queries = new QueryService(db, cache, logError);

  async function resolveAndAuthorize(
    appApiName: string,
    modelApiName: string,
    user: { id: string; roles: string[] } | undefined,
    action: DataAction,
  ): Promise<{ runtime: ModelRuntime; userId: string; authUser: { id: string; roles: string[] } }> {
    if (!user) {
      throw new DataError("PERMISSION_DENIED", "Authentication required");
    }
    const runtime = await cache.resolveByApiName(db, appApiName, modelApiName);
    if (!runtime) {
      throw new DataError("MODEL_NOT_FOUND", `Model "${appApiName}.${modelApiName}" not found`);
    }
    await permissions.assertPermission(user, runtime.modelId, action);
    return { runtime, userId: user.id, authUser: user };
  }

  app.get<{
    Params: { app: string; model: string };
    Querystring: ListQueryInput;
  }>("/data/:app/:model", { preHandler: authPreHandler }, async (request) => {
    const { runtime, authUser } = await resolveAndAuthorize(
      request.params.app,
      request.params.model,
      request.user,
      "read",
    );

    return queries.listRecords(
      request.params.app,
      request.params.model,
      request.query,
      (targetModelId) => permissions.assertPermission(authUser, targetModelId, "read"),
      runtime,
    );
  });

  app.post<{ Params: { app: string; model: string } }>(
    "/data/:app/:model",
    { preHandler: authPreHandler },
    async (request, reply) => {
      const { runtime, userId } = await resolveAndAuthorize(
        request.params.app,
        request.params.model,
        request.user,
        "create",
      );

      const created = await records.createRecord(
        request.params.app,
        request.params.model,
        request.body,
        userId,
        runtime,
      );
      return reply.status(201).send({ data: created });
    },
  );

  app.get<{
    Params: { app: string; model: string; id: string };
    Querystring: { fields?: string; expand?: string };
  }>("/data/:app/:model/:id", { preHandler: authPreHandler }, async (request) => {
    const { runtime, authUser } = await resolveAndAuthorize(
      request.params.app,
      request.params.model,
      request.user,
      "read",
    );

    const record = await queries.getRecord(
      request.params.app,
      request.params.model,
      request.params.id,
      { fields: request.query.fields, expand: request.query.expand },
      (targetModelId) => permissions.assertPermission(authUser, targetModelId, "read"),
      runtime,
    );
    return { data: record };
  });

  app.patch<{ Params: { app: string; model: string; id: string } }>(
    "/data/:app/:model/:id",
    { preHandler: authPreHandler },
    async (request) => {
      const { runtime, userId } = await resolveAndAuthorize(
        request.params.app,
        request.params.model,
        request.user,
        "update",
      );

      const updated = await records.updateRecord(
        request.params.app,
        request.params.model,
        request.params.id,
        request.body,
        userId,
        runtime,
      );
      return { data: updated };
    },
  );

  app.delete<{ Params: { app: string; model: string; id: string } }>(
    "/data/:app/:model/:id",
    { preHandler: authPreHandler },
    async (request, reply) => {
      const { runtime } = await resolveAndAuthorize(
        request.params.app,
        request.params.model,
        request.user,
        "delete",
      );

      await records.deleteRecord(
        request.params.app,
        request.params.model,
        request.params.id,
        runtime,
      );
      return reply.status(204).send();
    },
  );
}
