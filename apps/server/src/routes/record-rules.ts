import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import { RecordRuleService } from "../data/record-rules.js";
import type { DbClient } from "../db/client.js";

export async function registerRecordRuleRoutes(
  app: FastifyInstance,
  db: DbClient,
  adminPreHandlers: preHandlerHookHandler[],
): Promise<void> {
  const service = new RecordRuleService(db);

  app.get<{ Params: { modelId: string } }>(
    "/meta/models/:modelId/record-rules",
    { preHandler: adminPreHandlers },
    async (request) => {
      const data = await service.listByModel(request.params.modelId);
      return { data };
    },
  );

  app.post<{ Params: { modelId: string } }>(
    "/meta/models/:modelId/record-rules",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      const created = await service.create(request.params.modelId, request.body);
      return reply.status(201).send(created);
    },
  );

  app.patch<{ Params: { id: string } }>(
    "/meta/record-rules/:id",
    { preHandler: adminPreHandlers },
    async (request) => {
      return service.update(request.params.id, request.body);
    },
  );

  app.delete<{ Params: { id: string } }>(
    "/meta/record-rules/:id",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      await service.delete(request.params.id);
      return reply.status(204).send();
    },
  );
}
