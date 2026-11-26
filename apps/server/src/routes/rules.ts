import { CreateRuleInputSchema, RuleKindSchema, UpdateRuleInputSchema } from "@erp/shared";
import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import { z } from "zod";
import type { DbClient } from "../db/client.js";
import { RuleError } from "../rules/errors.js";
import { RuleService } from "../rules/service.js";

const ListRulesQuerySchema = z.object({
  modelId: z.string().min(1).optional(),
  kind: RuleKindSchema.optional(),
  enabled: z.enum(["true", "false"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  withTotal: z.enum(["true", "false"]).optional(),
});

export async function registerRuleRoutes(
  app: FastifyInstance,
  db: DbClient,
  adminPreHandlers: preHandlerHookHandler[],
): Promise<void> {
  const service = new RuleService(db);

  app.get("/meta/rules", { preHandler: adminPreHandlers }, async (request, reply) => {
    const parsed = ListRulesQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      throw new RuleError("INVALID_INPUT", "Invalid rule list query parameters", 400);
    }
    const q = parsed.data;
    const result = await service.listRules({
      ...(q.modelId !== undefined ? { modelId: q.modelId } : {}),
      ...(q.kind !== undefined ? { kind: q.kind } : {}),
      ...(q.enabled !== undefined ? { enabled: q.enabled === "true" } : {}),
      limit: q.limit,
      offset: q.offset,
      withTotal: q.withTotal === "true",
    });
    return reply.status(200).send(result);
  });

  app.post("/meta/rules", { preHandler: adminPreHandlers }, async (request, reply) => {
    const input = CreateRuleInputSchema.parse(request.body);
    const actorId = request.isDevUser ? null : (request.user?.id ?? null);
    const created = await service.createRule(input, actorId);
    return reply.status(201).send(created);
  });

  app.get<{ Params: { ruleId: string } }>(
    "/meta/rules/:ruleId",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      const rule = await service.getRule(request.params.ruleId);
      return reply.status(200).send(rule);
    },
  );

  app.patch<{ Params: { ruleId: string } }>(
    "/meta/rules/:ruleId",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      const input = UpdateRuleInputSchema.parse(request.body);
      const actorId = request.isDevUser ? null : (request.user?.id ?? null);
      const updated = await service.updateRule(request.params.ruleId, input, actorId);
      return reply.status(200).send(updated);
    },
  );

  app.delete<{ Params: { ruleId: string } }>(
    "/meta/rules/:ruleId",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      await service.deleteRule(request.params.ruleId);
      return reply.status(204).send();
    },
  );
}
