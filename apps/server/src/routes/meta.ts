import { CreateAppInputSchema, CreateModelInputSchema } from "@erp/shared";
import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import type { DbClient } from "../db/client.js";
import { MetadataService } from "../metadata/service.js";
import { verifyModel } from "../metadata/verify.js";

export async function registerMetaRoutes(
  app: FastifyInstance,
  db: DbClient,
  authPreHandler: preHandlerHookHandler,
): Promise<void> {
  const service = new MetadataService(db);

  app.post("/meta/apps", { preHandler: authPreHandler }, async (request, reply) => {
    const input = CreateAppInputSchema.parse(request.body);
    const created = await service.createApp(input);
    return reply.status(201).send(created);
  });

  app.get("/meta/apps", { preHandler: authPreHandler }, async () => {
    return service.listApps();
  });

  app.post<{ Params: { appId: string } }>(
    "/meta/apps/:appId/models",
    { preHandler: authPreHandler },
    async (request, reply) => {
      const input = CreateModelInputSchema.parse(request.body);
      const created = await service.createModel(request.params.appId, input);
      return reply.status(201).send(created);
    },
  );

  app.get<{ Params: { appId: string } }>(
    "/meta/apps/:appId/models",
    { preHandler: authPreHandler },
    async (request) => {
      return service.listModels(request.params.appId);
    },
  );

  app.get<{ Params: { modelId: string } }>(
    "/meta/models/:modelId",
    { preHandler: authPreHandler },
    async (request) => {
      return service.getModel(request.params.modelId);
    },
  );

  app.get<{ Params: { modelId: string } }>(
    "/meta/models/:modelId/verify",
    { preHandler: authPreHandler },
    async (request) => {
      return verifyModel(db, request.params.modelId);
    },
  );
}
