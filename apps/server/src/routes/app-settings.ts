import type { AuthUser } from "@erp/shared";
import type { FastifyInstance, FastifyRequest, preHandlerHookHandler } from "fastify";
import { resolveActiveCompany } from "../data/company-context.js";
import type { DbClient } from "../db/client.js";
import { AppSettingError } from "../settings/errors.js";
import { AppSettingsService } from "../settings/service.js";

export async function registerAppSettingsRoutes(
  app: FastifyInstance,
  db: DbClient,
  authPreHandlers: preHandlerHookHandler[],
  adminPreHandlers: preHandlerHookHandler[],
): Promise<void> {
  const service = new AppSettingsService(db);

  const requireActor = (request: FastifyRequest): AuthUser => {
    if (!request.user) {
      throw new AppSettingError("PERMISSION_DENIED", "Authentication required", 401);
    }
    return request.user;
  };

  // ── Builder / Admin Definition CRUD ────────────────────────────────────────
  app.get<{ Params: { appId: string }; Querystring: { modelId?: string } }>(
    "/meta/apps/:appId/settings/definitions",
    { preHandler: adminPreHandlers },
    async (request) => {
      const definitions = await service.listDefinitions(
        request.params.appId,
        request.query.modelId,
      );
      return { definitions };
    },
  );

  app.post<{ Params: { appId: string } }>(
    "/meta/apps/:appId/settings/definitions",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      const created = await service.createDefinition(request.params.appId, request.body);
      return reply.status(201).send(created);
    },
  );

  app.patch<{ Params: { id: string } }>(
    "/meta/settings/definitions/:id",
    { preHandler: adminPreHandlers },
    async (request) => {
      return service.updateDefinition(request.params.id, request.body);
    },
  );

  app.delete<{ Params: { id: string } }>(
    "/meta/settings/definitions/:id",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      await service.deleteDefinition(request.params.id);
      return reply.status(204).send();
    },
  );

  // ── Runtime App & Model Settings (must be registered BEFORE /data/:app/:model) ──
  app.get<{ Params: { appSlug: string } }>(
    "/data/:appSlug/_settings",
    { preHandler: authPreHandlers },
    async (request) => {
      const activeCompany = await resolveActiveCompany(db, request);
      return service.getAppSettings(
        request.params.appSlug,
        requireActor(request),
        activeCompany?.id ?? null,
      );
    },
  );

  app.put<{ Params: { appSlug: string } }>(
    "/data/:appSlug/_settings",
    { preHandler: authPreHandlers },
    async (request) => {
      const activeCompany = await resolveActiveCompany(db, request);
      return service.updateAppSettingsValues(
        request.params.appSlug,
        request.body,
        requireActor(request),
        activeCompany?.id ?? null,
      );
    },
  );
}
