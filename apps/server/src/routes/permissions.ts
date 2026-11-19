import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import { PermissionService } from "../data/permissions.js";
import type { DbClient } from "../db/client.js";

export async function registerPermissionRoutes(
  app: FastifyInstance,
  db: DbClient,
  adminPreHandlers: preHandlerHookHandler[],
): Promise<void> {
  const permissions = new PermissionService(db);

  app.put("/meta/permissions", { preHandler: adminPreHandlers }, async (request) => {
    return permissions.upsertPermission(request.body);
  });

  app.get<{ Querystring: { role?: string; modelId?: string } }>(
    "/meta/permissions",
    { preHandler: adminPreHandlers },
    async (request) => {
      return permissions.listPermissions({
        role: request.query.role,
        modelId: request.query.modelId,
      });
    },
  );

  app.delete<{ Querystring: { role?: string; modelId?: string } }>(
    "/meta/permissions",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      await permissions.deletePermission(request.query.role, request.query.modelId);
      return reply.status(204).send();
    },
  );
}
