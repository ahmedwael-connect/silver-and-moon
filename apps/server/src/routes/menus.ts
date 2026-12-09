import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import type { DbClient } from "../db/client.js";
import { MenuService } from "../menus/service.js";

export async function registerMenuRoutes(
  app: FastifyInstance,
  db: DbClient,
  adminPreHandlers: preHandlerHookHandler[],
): Promise<void> {
  const service = new MenuService(db);

  app.get<{ Params: { appId: string } }>(
    "/meta/apps/:appId/menus",
    { preHandler: adminPreHandlers },
    async (request) => {
      return service.getAppMenus(request.params.appId);
    },
  );

  app.put<{ Params: { appId: string } }>(
    "/meta/apps/:appId/menus",
    { preHandler: adminPreHandlers },
    async (request) => {
      return service.replaceAppMenus(request.params.appId, request.body);
    },
  );
}
