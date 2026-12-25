import {
  CreatePortalLinkInputSchema,
  PRINT_DOCUMENT_CSP,
  SubmitPortalDecisionInputSchema,
} from "@erp/shared";
import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import { resolveActiveCompany } from "../data/company-context.js";
import { DataError } from "../data/errors.js";
import type { DbClient } from "../db/client.js";
import type { PortalLinkService } from "../portal/service.js";

function applyNoStoreHeaders(reply: { header: (name: string, value: string) => unknown }): void {
  reply.header("Cache-Control", "private, no-store");
  reply.header("X-Content-Type-Options", "nosniff");
}

export async function registerPortalRoutes(
  app: FastifyInstance,
  db: DbClient,
  service: PortalLinkService,
  authedCsrfPreHandlers: preHandlerHookHandler[],
): Promise<void> {
  // Authenticated ERP management routes
  app.get<{ Params: { app: string; model: string; id: string } }>(
    "/data/:app/:model/:id/portal-links",
    { preHandler: authedCsrfPreHandlers },
    async (request) => {
      const user = request.user;
      if (!user) {
        throw new DataError("PERMISSION_DENIED", "Authentication required");
      }
      const activeCompany = await resolveActiveCompany(db, request);
      const data = await service.listLinksForRecord({
        app: request.params.app,
        model: request.params.model,
        recordId: request.params.id,
        companyId: activeCompany?.id ?? null,
        user,
      });
      return { data };
    },
  );

  app.post<{ Params: { app: string; model: string; id: string } }>(
    "/data/:app/:model/:id/portal-links",
    { preHandler: authedCsrfPreHandlers },
    async (request, reply) => {
      const user = request.user;
      if (!user) {
        throw new DataError("PERMISSION_DENIED", "Authentication required");
      }
      const input = CreatePortalLinkInputSchema.parse(request.body);
      const activeCompany = await resolveActiveCompany(db, request);
      const actorId = request.isDevUser ? null : user.id;
      const created = await service.createLink({
        app: request.params.app,
        model: request.params.model,
        recordId: request.params.id,
        input,
        companyId: activeCompany?.id ?? null,
        user,
        actorId,
      });
      return reply.status(201).send(created);
    },
  );

  app.delete<{ Params: { app: string; model: string; id: string; linkId: string } }>(
    "/data/:app/:model/:id/portal-links/:linkId",
    { preHandler: authedCsrfPreHandlers },
    async (request) => {
      const user = request.user;
      if (!user) {
        throw new DataError("PERMISSION_DENIED", "Authentication required");
      }
      const activeCompany = await resolveActiveCompany(db, request);
      return service.revokeLink({
        app: request.params.app,
        model: request.params.model,
        recordId: request.params.id,
        linkId: request.params.linkId,
        companyId: activeCompany?.id ?? null,
        user,
      });
    },
  );

  // Public unauthenticated portal routes (NO auth / CSRF preHandlers)
  app.get<{ Params: { token: string } }>("/public/portal/:token", async (request, reply) => {
    applyNoStoreHeaders(reply);
    reply.header("Content-Security-Policy", PRINT_DOCUMENT_CSP);
    return service.getPublicDocument(request.params.token);
  });

  app.get<{ Params: { token: string } }>("/public/portal/:token/pdf", async (request, reply) => {
    applyNoStoreHeaders(reply);
    const result = await service.getPublicPdf(request.params.token);
    reply.header("Content-Disposition", `attachment; filename="${result.filename}"`);
    reply.header("Content-Type", "application/pdf");
    return reply.send(result.buffer);
  });

  app.post<{ Params: { token: string } }>(
    "/public/portal/:token/decision",
    async (request, reply) => {
      applyNoStoreHeaders(reply);
      const input = SubmitPortalDecisionInputSchema.parse(request.body);
      const decisionIp = request.ip ?? null;
      return service.submitPublicDecision(request.params.token, input, decisionIp);
    },
  );
}
