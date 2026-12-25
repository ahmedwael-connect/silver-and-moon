import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import type { DashboardService } from "../dashboards/service.js";

export async function registerDashboardRoutes(
  app: FastifyInstance,
  service: DashboardService,
  adminPreHandler: preHandlerHookHandler | preHandlerHookHandler[],
  authedPreHandler: preHandlerHookHandler | preHandlerHookHandler[],
): Promise<void> {
  // Runtime endpoint (registered before /data/:app/:model routes)
  app.get<{ Querystring: { appId?: string } }>(
    "/data/dashboards",
    { preHandler: authedPreHandler },
    async (request) => {
      const roles = request.user?.roles ?? [];
      const appId = request.query.appId?.trim() || undefined;
      const dashboards = await service.listRuntimeDashboards(roles, appId);
      return { dashboards };
    },
  );

  // Admin builder CRUD endpoints
  app.get<{ Querystring: { appId?: string } }>(
    "/meta/dashboards",
    { preHandler: adminPreHandler },
    async (request) => {
      const appId = request.query.appId?.trim() || undefined;
      const dashboards = await service.listDashboards(appId);
      return { dashboards };
    },
  );

  app.post("/meta/dashboards", { preHandler: adminPreHandler }, async (request, reply) => {
    const created = await service.createDashboard(request.body, request.user?.id ?? null);
    return reply.status(201).send(created);
  });

  app.get<{ Params: { dashboardId: string } }>(
    "/meta/dashboards/:dashboardId",
    { preHandler: adminPreHandler },
    async (request) => {
      return service.getDashboard(request.params.dashboardId);
    },
  );

  app.patch<{ Params: { dashboardId: string } }>(
    "/meta/dashboards/:dashboardId",
    { preHandler: adminPreHandler },
    async (request) => {
      return service.updateDashboard(
        request.params.dashboardId,
        request.body,
        request.user?.id ?? null,
      );
    },
  );

  app.delete<{ Params: { dashboardId: string } }>(
    "/meta/dashboards/:dashboardId",
    { preHandler: adminPreHandler },
    async (request, reply) => {
      await service.deleteDashboard(request.params.dashboardId);
      return reply.status(204).send();
    },
  );
}
