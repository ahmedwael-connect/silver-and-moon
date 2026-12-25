import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import type { AutomationService } from "../automations/service.js";
import { resolveActiveCompany } from "../data/company-context.js";
import { DataError } from "../data/errors.js";
import type { DbClient } from "../db/client.js";

export async function registerAutomationRoutes(
  app: FastifyInstance,
  db: DbClient,
  automationService: AutomationService,
  adminPreHandlers: preHandlerHookHandler[],
): Promise<void> {
  app.get<{ Querystring: { appId?: string; modelId?: string } }>(
    "/meta/automations",
    { preHandler: adminPreHandlers },
    async (request) => {
      const items = await automationService.listAutomations({
        ...(request.query.appId ? { appId: request.query.appId } : {}),
        ...(request.query.modelId ? { modelId: request.query.modelId } : {}),
      });
      return { items };
    },
  );

  app.post("/meta/automations", { preHandler: adminPreHandlers }, async (request, reply) => {
    const created = await automationService.createAutomation(
      request.body,
      request.user?.id ?? null,
    );
    return reply.status(201).send(created);
  });

  app.get<{ Params: { automationId: string } }>(
    "/meta/automations/:automationId",
    { preHandler: adminPreHandlers },
    async (request) => {
      return automationService.getAutomation(request.params.automationId);
    },
  );

  app.patch<{ Params: { automationId: string } }>(
    "/meta/automations/:automationId",
    { preHandler: adminPreHandlers },
    async (request) => {
      return automationService.updateAutomation(
        request.params.automationId,
        request.body,
        request.user?.id ?? null,
      );
    },
  );

  app.delete<{ Params: { automationId: string } }>(
    "/meta/automations/:automationId",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      await automationService.deleteAutomation(request.params.automationId);
      return reply.status(204).send();
    },
  );

  app.post<{ Params: { automationId: string } }>(
    "/meta/automations/:automationId/dry-run",
    { preHandler: adminPreHandlers },
    async (request) => {
      if (!request.user) {
        throw new DataError("PERMISSION_DENIED", "Authentication required");
      }
      const activeCompany = await resolveActiveCompany(db, request);
      return automationService.dryRunAutomation({
        automationId: request.params.automationId,
        input: request.body ?? {},
        companyId: activeCompany?.id ?? null,
        user: request.user,
      });
    },
  );

  app.get<{ Params: { automationId: string }; Querystring: { limit?: string } }>(
    "/meta/automations/:automationId/runs",
    { preHandler: adminPreHandlers },
    async (request) => {
      const parsedLimit = request.query.limit ? Number.parseInt(request.query.limit, 10) : 50;
      const limit = Number.isFinite(parsedLimit) ? parsedLimit : 50;
      const items = await automationService.listRuns(request.params.automationId, limit);
      return { items };
    },
  );
}
