import type { FastifyInstance } from "fastify";
import type { DbManagerService } from "../db/manager.js";

export async function registerDbManagerRoutes(
  app: FastifyInstance,
  dbManager: DbManagerService,
): Promise<void> {
  app.get("/db/list", async (_request, reply) => {
    const result = await dbManager.listPublicDatabases();
    return reply.status(200).send(result);
  });

  app.post("/db/manager/list", async (request, reply) => {
    const databases = await dbManager.listManagedDatabases(request.body, request.ip);
    return reply.status(200).send({ databases });
  });

  app.post("/db/manager/create", async (request, reply) => {
    const database = await dbManager.createDatabase(request.body, request.ip);
    return reply.status(201).send({ database });
  });

  app.post("/db/manager/delete", async (request, reply) => {
    const result = await dbManager.deleteDatabase(request.body, request.ip);
    return reply.status(200).send(result);
  });
}
