import {
  ActionPlacementSchema,
  CreateActionInputSchema,
  UpdateActionInputSchema,
} from "@erp/shared";
import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import { z } from "zod";
import { ActionError } from "../actions/errors.js";
import { ActionService } from "../actions/service.js";
import type { DbClient } from "../db/client.js";

const ListActionsQuerySchema = z.object({
  modelId: z.string().min(1).optional(),
  placement: ActionPlacementSchema.optional(),
  enabled: z.enum(["true", "false"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  withTotal: z.enum(["true", "false"]).optional(),
});

export async function registerActionRoutes(
  app: FastifyInstance,
  db: DbClient,
  adminPreHandlers: preHandlerHookHandler[],
): Promise<void> {
  const service = new ActionService(db);

  app.get("/meta/actions", { preHandler: adminPreHandlers }, async (request, reply) => {
    const parsed = ListActionsQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      throw new ActionError("INVALID_INPUT", "Invalid action list query parameters", 400);
    }
    const q = parsed.data;
    const result = await service.listActions({
      ...(q.modelId !== undefined ? { modelId: q.modelId } : {}),
      ...(q.placement !== undefined ? { placement: q.placement } : {}),
      ...(q.enabled !== undefined ? { enabled: q.enabled === "true" } : {}),
      limit: q.limit,
      offset: q.offset,
      withTotal: q.withTotal === "true",
    });
    return reply.status(200).send(result);
  });

  app.post("/meta/actions", { preHandler: adminPreHandlers }, async (request, reply) => {
    const input = CreateActionInputSchema.parse(request.body);
    const actorId = request.isDevUser ? null : (request.user?.id ?? null);
    const created = await service.createAction(input, actorId);
    return reply.status(201).send(created);
  });

  app.get<{ Params: { actionId: string } }>(
    "/meta/actions/:actionId",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      const action = await service.getAction(request.params.actionId);
      return reply.status(200).send(action);
    },
  );

  app.patch<{ Params: { actionId: string } }>(
    "/meta/actions/:actionId",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      const input = UpdateActionInputSchema.parse(request.body);
      const actorId = request.isDevUser ? null : (request.user?.id ?? null);
      const updated = await service.updateAction(request.params.actionId, input, actorId);
      return reply.status(200).send(updated);
    },
  );

  app.delete<{ Params: { actionId: string } }>(
    "/meta/actions/:actionId",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      await service.deleteAction(request.params.actionId);
      return reply.status(204).send();
    },
  );
}
