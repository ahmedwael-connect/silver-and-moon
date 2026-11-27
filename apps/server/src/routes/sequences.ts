import { CreateSequenceInputSchema, UpdateSequenceInputSchema } from "@erp/shared";
import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import { z } from "zod";
import type { DbClient } from "../db/client.js";
import { SequenceError } from "../sequences/errors.js";
import { SequenceService } from "../sequences/service.js";

const ListSequencesQuerySchema = z.object({
  appId: z.string().min(1).optional(),
  enabled: z.enum(["true", "false"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  withTotal: z.enum(["true", "false"]).optional(),
});

export async function registerSequenceRoutes(
  app: FastifyInstance,
  db: DbClient,
  adminPreHandlers: preHandlerHookHandler[],
): Promise<void> {
  const service = new SequenceService(db);

  app.get("/meta/sequences", { preHandler: adminPreHandlers }, async (request, reply) => {
    const parsed = ListSequencesQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      throw new SequenceError("INVALID_INPUT", "Invalid sequence list query parameters", 400);
    }
    const q = parsed.data;
    const result = await service.listSequences({
      ...(q.appId !== undefined ? { appId: q.appId } : {}),
      ...(q.enabled !== undefined ? { enabled: q.enabled === "true" } : {}),
      limit: q.limit,
      offset: q.offset,
      withTotal: q.withTotal === "true",
    });
    return reply.status(200).send(result);
  });

  app.post("/meta/sequences", { preHandler: adminPreHandlers }, async (request, reply) => {
    const input = CreateSequenceInputSchema.parse(request.body);
    const actorId = request.isDevUser ? null : (request.user?.id ?? null);
    const created = await service.createSequence(input, actorId);
    return reply.status(201).send(created);
  });

  app.get<{ Params: { sequenceId: string } }>(
    "/meta/sequences/:sequenceId",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      const sequence = await service.getSequence(request.params.sequenceId);
      return reply.status(200).send(sequence);
    },
  );

  app.patch<{ Params: { sequenceId: string } }>(
    "/meta/sequences/:sequenceId",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      const input = UpdateSequenceInputSchema.parse(request.body);
      const actorId = request.isDevUser ? null : (request.user?.id ?? null);
      const updated = await service.updateSequence(request.params.sequenceId, input, actorId);
      return reply.status(200).send(updated);
    },
  );

  app.delete<{ Params: { sequenceId: string } }>(
    "/meta/sequences/:sequenceId",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      await service.deleteSequence(request.params.sequenceId);
      return reply.status(204).send();
    },
  );
}
