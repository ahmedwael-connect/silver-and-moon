import type { FastifyInstance, FastifyRequest, preHandlerHookHandler } from "fastify";
import { DataError } from "../data/errors.js";
import type { AuthUser } from "@erp/shared";
import { resolveActiveCompany } from "../data/company-context.js";
import type { ModelRuntimeCache } from "../data/runtime.js";
import type { DbClient } from "../db/client.js";
import type { HttpFetchTransport } from "../scripting/sdk-handlers.js";
import type { AppSecretsService } from "../scripting/secrets.js";
import { ChatterService } from "../chatter/service.js";

export interface ChatterRoutesOptions {
  runtimeCache: ModelRuntimeCache;
  dataDb?: DbClient;
  secretsService?: AppSecretsService;
  httpFetchTransport?: HttpFetchTransport;
}

export async function registerChatterRoutes(
  app: FastifyInstance,
  db: DbClient,
  authPreHandlers: preHandlerHookHandler[],
  adminPreHandlers: preHandlerHookHandler[],
  options: ChatterRoutesOptions,
): Promise<void> {
  const chatter = new ChatterService({
    db,
    cache: options.runtimeCache,
    logError: (err) => app.log.error({ err }, "Unexpected error in chatter service"),
    ...(options.dataDb ? { dataDb: options.dataDb } : {}),
    ...(options.secretsService ? { secretsService: options.secretsService } : {}),
    ...(options.httpFetchTransport ? { httpFetchTransport: options.httpFetchTransport } : {}),
  });

  const requireActor = (request: FastifyRequest): AuthUser => {
    if (!request.user) {
      throw new DataError("PERMISSION_DENIED", "Authentication required");
    }
    return request.user;
  };

  // ── Mentionable Users (active users in current company) ─────────────────────
  app.get("/data/mentionable-users", { preHandler: authPreHandlers }, async (request) => {
    const activeCompany = await resolveActiveCompany(db, request);
    const data = await chatter.listMentionableUsers(activeCompany?.id ?? null);
    return { data };
  });

  // ── Record Chatter Timeline & Notes ─────────────────────────────────────────
  app.get<{ Params: { app: string; model: string; id: string } }>(
    "/data/:app/:model/:id/chatter",
    { preHandler: authPreHandlers },
    async (request) => {
      const activeCompany = await resolveActiveCompany(db, request);
      return chatter.getChatterTimeline(
        request.params.app,
        request.params.model,
        request.params.id,
        requireActor(request),
        activeCompany?.id ?? null,
      );
    },
  );

  app.post<{ Params: { app: string; model: string; id: string } }>(
    "/data/:app/:model/:id/chatter/notes",
    { preHandler: authPreHandlers },
    async (request, reply) => {
      const activeCompany = await resolveActiveCompany(db, request);
      const created = await chatter.createChatterNote(
        request.params.app,
        request.params.model,
        request.params.id,
        request.body,
        requireActor(request),
        activeCompany?.id ?? null,
      );
      return reply.status(201).send({ data: created });
    },
  );

  // ── Record Activities ───────────────────────────────────────────────────────
  app.get<{ Params: { app: string; model: string; id: string } }>(
    "/data/:app/:model/:id/activities",
    { preHandler: authPreHandlers },
    async (request) => {
      const activeCompany = await resolveActiveCompany(db, request);
      const data = await chatter.listRecordActivities(
        request.params.app,
        request.params.model,
        request.params.id,
        requireActor(request),
        activeCompany?.id ?? null,
      );
      return { data };
    },
  );

  app.post<{ Params: { app: string; model: string; id: string } }>(
    "/data/:app/:model/:id/activities",
    { preHandler: authPreHandlers },
    async (request, reply) => {
      const activeCompany = await resolveActiveCompany(db, request);
      const created = await chatter.createRecordActivity(
        request.params.app,
        request.params.model,
        request.params.id,
        request.body,
        requireActor(request),
        activeCompany?.id ?? null,
      );
      return reply.status(201).send({ data: created });
    },
  );

  app.post<{ Params: { app: string; model: string; id: string; activityId: string } }>(
    "/data/:app/:model/:id/activities/:activityId/done",
    { preHandler: authPreHandlers },
    async (request) => {
      const activeCompany = await resolveActiveCompany(db, request);
      const updated = await chatter.completeRecordActivity(
        request.params.app,
        request.params.model,
        request.params.id,
        request.params.activityId,
        request.body,
        requireActor(request),
        activeCompany?.id ?? null,
        request.id,
      );
      return { data: updated };
    },
  );

  app.delete<{ Params: { app: string; model: string; id: string; activityId: string } }>(
    "/data/:app/:model/:id/activities/:activityId",
    { preHandler: authPreHandlers },
    async (request) => {
      const activeCompany = await resolveActiveCompany(db, request);
      return chatter.deleteRecordActivity(
        request.params.app,
        request.params.model,
        request.params.id,
        request.params.activityId,
        requireActor(request),
        activeCompany?.id ?? null,
      );
    },
  );

  // ── Per-Model Activity Types (Builder / Meta) ───────────────────────────────
  app.get<{ Params: { modelId: string } }>(
    "/meta/models/:modelId/activity-types",
    { preHandler: adminPreHandlers },
    async (request) => {
      const data = await chatter.listActivityTypes(request.params.modelId);
      return { data };
    },
  );

  app.post<{ Params: { modelId: string } }>(
    "/meta/models/:modelId/activity-types",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      const created = await chatter.createActivityType(request.params.modelId, request.body);
      return reply.status(201).send({ data: created });
    },
  );

  app.patch<{ Params: { modelId: string; typeId: string } }>(
    "/meta/models/:modelId/activity-types/:typeId",
    { preHandler: adminPreHandlers },
    async (request) => {
      const updated = await chatter.updateActivityType(
        request.params.modelId,
        request.params.typeId,
        request.body,
      );
      return { data: updated };
    },
  );

  app.delete<{ Params: { modelId: string; typeId: string } }>(
    "/meta/models/:modelId/activity-types/:typeId",
    { preHandler: adminPreHandlers },
    async (request) => {
      return chatter.deleteActivityType(request.params.modelId, request.params.typeId);
    },
  );
}
