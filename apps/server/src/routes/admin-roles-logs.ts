import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import type { AuthEventLogger } from "../auth/events.js";
import { listRoleCapabilities, updateRoleCapabilities } from "../auth/role-capabilities.js";
import { PermissionService } from "../data/permissions.js";
import type { DbClient } from "../db/client.js";
import { listGlobalChangeLogs } from "../metadata/repository.js";

export async function registerAdminRolesLogsRoutes(
  app: FastifyInstance,
  db: DbClient,
  adminPreHandlers: preHandlerHookHandler[],
  eventLogger: AuthEventLogger,
): Promise<void> {
  const permissions = new PermissionService(db);

  app.get("/admin/roles", { preHandler: adminPreHandlers }, async () => {
    const roles = await permissions.listRolesSummary();
    return { data: roles };
  });

  app.get("/admin/roles/capabilities", { preHandler: adminPreHandlers }, async () => {
    const data = await listRoleCapabilities(db);
    return { data };
  });

  app.put<{ Params: { role: string } }>(
    "/admin/roles/:role/capabilities",
    { preHandler: adminPreHandlers },
    async (request) => {
      const updated = await updateRoleCapabilities(db, request.params.role, request.body);
      return { data: updated };
    },
  );

  app.put<{ Params: { role: string } }>(
    "/admin/roles/:role/permissions",
    { preHandler: adminPreHandlers },
    async (request) => {
      return permissions.replaceRolePermissions(
        request.params.role,
        request.body,
        {
          userId: request.user?.id ?? null,
          email: request.user?.email ?? null,
          ip: request.ip,
          userAgent: request.headers["user-agent"] ?? null,
        },
        eventLogger,
      );
    },
  );

  app.get("/admin/change-log", { preHandler: adminPreHandlers }, async (request) => {
    return listGlobalChangeLogs(db, request.query);
  });

  app.get("/admin/auth-events", { preHandler: adminPreHandlers }, async (request) => {
    return eventLogger.listAuthEvents(request.query);
  });
}
