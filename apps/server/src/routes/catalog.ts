import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import { CatalogService } from "../data/catalog.js";
import { resolveActiveCompany } from "../data/company-context.js";
import { DataError } from "../data/errors.js";
import type { DbClient } from "../db/client.js";

export async function registerCatalogRoutes(
  app: FastifyInstance,
  db: DbClient,
  authPreHandler: preHandlerHookHandler | preHandlerHookHandler[],
): Promise<void> {
  const catalogService = new CatalogService(db);

  app.get("/catalog", { preHandler: authPreHandler }, async (request, reply) => {
    const user = request.user;
    if (!user) {
      throw new DataError("PERMISSION_DENIED", "Authentication required");
    }

    const activeCompany = await resolveActiveCompany(db, request);
    const { catalog, etag } = await catalogService.getCatalog(user, activeCompany?.id);
    const ifNoneMatch = request.headers["if-none-match"];

    if (typeof ifNoneMatch === "string" && ifNoneMatch.trim() === etag) {
      return reply.status(304).header("ETag", etag).send();
    }

    return reply.header("ETag", etag).send(catalog);
  });
}
