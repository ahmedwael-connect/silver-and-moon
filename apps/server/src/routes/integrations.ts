import {
  CreateApiKeyInputSchema,
  CreateWebhookInputSchema,
  UpdateWebhookInputSchema,
} from "@erp/shared";
import type { FastifyInstance, FastifyRequest, preHandlerHookHandler } from "fastify";
import { CatalogService } from "../data/catalog.js";
import type { DbClient } from "../db/client.js";
import type { ApiKeyService } from "../integrations/api-keys.js";
import { IntegrationError } from "../integrations/errors.js";
import { generateOpenApiSpec } from "../integrations/openapi.js";
import type { WebhookService } from "../integrations/webhooks.js";

function resolveBaseUrl(request: FastifyRequest): string {
  const proto =
    typeof request.headers["x-forwarded-proto"] === "string"
      ? request.headers["x-forwarded-proto"]
      : request.protocol;
  const host =
    typeof request.headers["x-forwarded-host"] === "string"
      ? request.headers["x-forwarded-host"]
      : request.headers.host;
  return host ? `${proto}://${host}` : "http://localhost:3000";
}

export async function registerIntegrationRoutes(
  app: FastifyInstance,
  db: DbClient,
  apiKeys: ApiKeyService,
  webhooks: WebhookService,
  adminPreHandlers: preHandlerHookHandler[],
  authPreHandler: preHandlerHookHandler,
): Promise<void> {
  const catalogService = new CatalogService(db);

  // --- Admin API Keys ---
  app.get("/admin/api-keys", { preHandler: adminPreHandlers }, async () => {
    const data = await apiKeys.listApiKeys();
    return { data };
  });

  app.post("/admin/api-keys", { preHandler: adminPreHandlers }, async (request, reply) => {
    const parsed = CreateApiKeyInputSchema.parse(request.body);
    const result = await apiKeys.createApiKey(parsed, {
      actorId: request.user?.id ?? null,
    });
    return reply.status(201).send(result);
  });

  app.post<{ Params: { keyId: string } }>(
    "/admin/api-keys/:keyId/revoke",
    { preHandler: adminPreHandlers },
    async (request) => {
      const apiKey = await apiKeys.revokeApiKey(request.params.keyId, {
        actorId: request.user?.id ?? null,
      });
      return { apiKey };
    },
  );

  // --- Admin Webhooks ---
  app.get("/admin/webhooks", { preHandler: adminPreHandlers }, async () => {
    const data = await webhooks.listWebhooks();
    return { data };
  });

  app.post("/admin/webhooks", { preHandler: adminPreHandlers }, async (request, reply) => {
    const parsed = CreateWebhookInputSchema.parse(request.body);
    const result = await webhooks.createWebhook(parsed, {
      actorId: request.user?.id ?? null,
    });
    return reply.status(201).send(result);
  });

  app.patch<{ Params: { webhookId: string } }>(
    "/admin/webhooks/:webhookId",
    { preHandler: adminPreHandlers },
    async (request) => {
      const parsed = UpdateWebhookInputSchema.parse(request.body);
      const webhook = await webhooks.updateWebhook(request.params.webhookId, parsed, {
        actorId: request.user?.id ?? null,
      });
      return { webhook };
    },
  );

  app.delete<{ Params: { webhookId: string } }>(
    "/admin/webhooks/:webhookId",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      await webhooks.deleteWebhook(request.params.webhookId);
      return reply.status(204).send();
    },
  );

  app.post<{ Params: { webhookId: string } }>(
    "/admin/webhooks/:webhookId/rotate-secret",
    { preHandler: adminPreHandlers },
    async (request) => {
      return webhooks.rotateSecret(request.params.webhookId, {
        actorId: request.user?.id ?? null,
      });
    },
  );

  app.post<{ Params: { webhookId: string } }>(
    "/admin/webhooks/:webhookId/test",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      const result = await webhooks.enqueueTestWebhook(request.params.webhookId, {
        actorId: request.user?.id ?? null,
      });
      return reply.status(202).send(result);
    },
  );

  // --- OpenAPI 3.1.0 Documentation ---
  app.get("/meta/openapi.json", { preHandler: adminPreHandlers }, async (request) => {
    const { catalog } = await catalogService.getCatalog({
      id: request.user?.id ?? "admin",
      roles: ["admin"],
    });
    return generateOpenApiSpec({
      apps: catalog.apps,
      baseUrl: resolveBaseUrl(request),
    });
  });

  app.get("/data/openapi.json", { preHandler: authPreHandler }, async (request) => {
    const user = request.user;
    if (!user) {
      throw new IntegrationError("INVALID_INPUT", "Authentication required");
    }
    const { catalog } = await catalogService.getCatalog(user);
    const readableApps = catalog.apps
      .map((a) => ({
        ...a,
        models: a.models.filter((m) => m.permissions.read),
      }))
      .filter((a) => a.models.length > 0);
    return generateOpenApiSpec({
      apps: readableApps,
      baseUrl: resolveBaseUrl(request),
    });
  });
}
