import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import {
  CompatError,
  getAppCompatibilityReport,
  updateAppCompatibility,
} from "../compat/service.js";
import type { DbClient } from "../db/client.js";

export async function registerCompatRoutes(
  app: FastifyInstance,
  db: DbClient,
  adminPreHandlers: preHandlerHookHandler[],
): Promise<void> {
  app.get<{ Params: { appId: string } }>(
    "/meta/apps/:appId/compatibility",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      try {
        const report = await getAppCompatibilityReport(db, request.params.appId);
        return await reply.send(report);
      } catch (err) {
        if (err instanceof CompatError) {
          return reply.code(err.statusCode).send({
            error: { code: err.code, message: err.message },
          });
        }
        throw err;
      }
    },
  );

  app.patch<{ Params: { appId: string }; Body: unknown }>(
    "/meta/apps/:appId/compatibility",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      try {
        const report = await updateAppCompatibility(db, request.params.appId, request.body ?? {});
        return await reply.send(report);
      } catch (err) {
        if (err instanceof CompatError) {
          return reply.code(err.statusCode).send({
            error: { code: err.code, message: err.message },
          });
        }
        throw err;
      }
    },
  );
}
