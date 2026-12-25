import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import type { CustomViewService } from "../custom-views/service.js";

export async function registerCustomViewRoutes(
  app: FastifyInstance,
  service: CustomViewService,
  adminPreHandler: preHandlerHookHandler | preHandlerHookHandler[],
  authedPreHandler: preHandlerHookHandler | preHandlerHookHandler[],
): Promise<void> {
  // Runtime endpoint (registered before /data/:app/:model catch-all routes)
  app.get<{ Params: { app: string; viewName: string } }>(
    "/data/apps/:app/views/:viewName",
    { preHandler: authedPreHandler },
    async (request) => {
      const roles = request.user?.roles ?? [];
      return service.getRuntimeView(request.params.app, request.params.viewName, roles);
    },
  );

  // Admin CRUD endpoints
  app.get<{ Params: { appId: string } }>(
    "/meta/apps/:appId/custom-views",
    { preHandler: adminPreHandler },
    async (request) => {
      const customViews = await service.listByApp(request.params.appId);
      return { customViews };
    },
  );

  app.post<{ Params: { appId: string } }>(
    "/meta/apps/:appId/custom-views",
    { preHandler: adminPreHandler },
    async (request, reply) => {
      const created = await service.create(
        request.params.appId,
        request.body,
        request.user?.id ?? null,
      );
      return reply.status(201).send(created);
    },
  );

  app.get<{ Params: { id: string } }>(
    "/meta/custom-views/:id",
    { preHandler: adminPreHandler },
    async (request) => {
      return service.getById(request.params.id);
    },
  );

  app.patch<{ Params: { id: string } }>(
    "/meta/custom-views/:id",
    { preHandler: adminPreHandler },
    async (request) => {
      return service.update(request.params.id, request.body, request.user?.id ?? null);
    },
  );

  app.delete<{ Params: { id: string } }>(
    "/meta/custom-views/:id",
    { preHandler: adminPreHandler },
    async (request, reply) => {
      await service.delete(request.params.id);
      return reply.status(204).send();
    },
  );
}
