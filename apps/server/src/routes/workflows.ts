import { UpsertWorkflowInputSchema } from "@erp/shared";
import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import type { ModelRuntimeCache } from "../data/runtime.js";
import type { DbClient } from "../db/client.js";
import { WorkflowService } from "../workflows/service.js";

export async function registerWorkflowRoutes(
  app: FastifyInstance,
  db: DbClient,
  cache: ModelRuntimeCache,
  adminPreHandlers: preHandlerHookHandler[],
): Promise<void> {
  const service = new WorkflowService(db, cache);

  app.get<{ Params: { modelId: string } }>(
    "/meta/models/:modelId/workflow",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      const workflow = await service.getWorkflowByModelId(request.params.modelId);
      return reply.status(200).send({ data: workflow });
    },
  );

  app.put<{ Params: { modelId: string } }>(
    "/meta/models/:modelId/workflow",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      const input = UpsertWorkflowInputSchema.parse(request.body);
      const actorId = request.isDevUser ? null : (request.user?.id ?? null);
      const updated = await service.upsertWorkflow(request.params.modelId, input, actorId);
      return reply.status(200).send({ data: updated });
    },
  );

  app.delete<{ Params: { modelId: string } }>(
    "/meta/models/:modelId/workflow",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      await service.deleteWorkflow(request.params.modelId);
      return reply.status(204).send();
    },
  );

  // M51: Multi-track workflow routes
  app.get<{ Params: { modelId: string } }>(
    "/meta/models/:modelId/workflows",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      const workflows = await service.listWorkflowsByModelId(request.params.modelId);
      return reply.status(200).send({ data: workflows });
    },
  );

  app.post<{ Params: { modelId: string } }>(
    "/meta/models/:modelId/workflows",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      const input = UpsertWorkflowInputSchema.parse(request.body);
      const actorId = request.isDevUser ? null : (request.user?.id ?? null);
      const created = await service.createWorkflow(request.params.modelId, input, actorId);
      return reply.status(201).send({ data: created });
    },
  );

  app.put<{ Params: { workflowId: string } }>(
    "/meta/workflows/:workflowId",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      const input = UpsertWorkflowInputSchema.parse(request.body);
      const actorId = request.isDevUser ? null : (request.user?.id ?? null);
      const updated = await service.updateWorkflowById(request.params.workflowId, input, actorId);
      return reply.status(200).send({ data: updated });
    },
  );

  app.delete<{ Params: { workflowId: string } }>(
    "/meta/workflows/:workflowId",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      await service.deleteWorkflowById(request.params.workflowId);
      return reply.status(204).send();
    },
  );
}
