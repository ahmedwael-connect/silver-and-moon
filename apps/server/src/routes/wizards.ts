import { CreateWizardInputSchema, UpdateWizardInputSchema } from "@erp/shared";
import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import { z } from "zod";
import type { DbClient } from "../db/client.js";
import { WizardError } from "../wizards/errors.js";
import { WizardService } from "../wizards/service.js";

const ListWizardsQuerySchema = z.object({
  appId: z.string().min(1).optional(),
  enabled: z.enum(["true", "false"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  withTotal: z.enum(["true", "false"]).optional(),
});

export async function registerWizardRoutes(
  app: FastifyInstance,
  db: DbClient,
  adminPreHandlers: preHandlerHookHandler[],
): Promise<void> {
  const service = new WizardService(db);

  app.get("/meta/wizards", { preHandler: adminPreHandlers }, async (request, reply) => {
    const parsed = ListWizardsQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      throw new WizardError("INVALID_INPUT", "Invalid wizard list query parameters", 400);
    }
    const q = parsed.data;
    const result = await service.listWizards({
      ...(q.appId !== undefined ? { appId: q.appId } : {}),
      ...(q.enabled !== undefined ? { enabled: q.enabled === "true" } : {}),
      limit: q.limit,
      offset: q.offset,
      withTotal: q.withTotal === "true",
    });
    return reply.status(200).send(result);
  });

  app.post("/meta/wizards", { preHandler: adminPreHandlers }, async (request, reply) => {
    const input = CreateWizardInputSchema.parse(request.body);
    const actorId = request.isDevUser ? null : (request.user?.id ?? null);
    const created = await service.createWizard(input, actorId);
    return reply.status(201).send(created);
  });

  app.get<{ Params: { wizardId: string } }>(
    "/meta/wizards/:wizardId",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      const wizard = await service.getWizard(request.params.wizardId);
      return reply.status(200).send(wizard);
    },
  );

  app.patch<{ Params: { wizardId: string } }>(
    "/meta/wizards/:wizardId",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      const input = UpdateWizardInputSchema.parse(request.body);
      const actorId = request.isDevUser ? null : (request.user?.id ?? null);
      const updated = await service.updateWizard(request.params.wizardId, input, actorId);
      return reply.status(200).send(updated);
    },
  );

  app.delete<{ Params: { wizardId: string } }>(
    "/meta/wizards/:wizardId",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      await service.deleteWizard(request.params.wizardId);
      return reply.status(204).send();
    },
  );
}
