import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import { resolveActiveCompany } from "../data/company-context.js";
import { DataError } from "../data/errors.js";
import type { DbClient } from "../db/client.js";
import type { DocConversionService } from "../doc-conversions/service.js";

export async function registerDocConversionRoutes(
  app: FastifyInstance,
  db: DbClient,
  docConversionService: DocConversionService,
  adminPreHandlers: preHandlerHookHandler[],
  authedCsrfPreHandlers: preHandlerHookHandler[],
): Promise<void> {
  // ── Admin metadata routes ───────────────────────────────────────────────────

  app.get<{ Querystring: { appId?: string; sourceModelId?: string } }>(
    "/meta/doc-conversions",
    { preHandler: adminPreHandlers },
    async (request) => {
      const rules = await docConversionService.listRules({
        ...(request.query.appId ? { appId: request.query.appId } : {}),
        ...(request.query.sourceModelId ? { sourceModelId: request.query.sourceModelId } : {}),
      });
      return { items: rules };
    },
  );

  app.post("/meta/doc-conversions", { preHandler: adminPreHandlers }, async (request, reply) => {
    const rule = await docConversionService.createRule(request.body, request.user?.id ?? null);
    return reply.status(201).send(rule);
  });

  app.get<{ Params: { conversionId: string } }>(
    "/meta/doc-conversions/:conversionId",
    { preHandler: adminPreHandlers },
    async (request) => {
      return docConversionService.getRule(request.params.conversionId);
    },
  );

  app.patch<{ Params: { conversionId: string } }>(
    "/meta/doc-conversions/:conversionId",
    { preHandler: adminPreHandlers },
    async (request) => {
      return docConversionService.updateRule(
        request.params.conversionId,
        request.body,
        request.user?.id ?? null,
      );
    },
  );

  app.delete<{ Params: { conversionId: string } }>(
    "/meta/doc-conversions/:conversionId",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      await docConversionService.deleteRule(request.params.conversionId);
      return reply.status(204).send();
    },
  );

  // ── Runtime data routes ─────────────────────────────────────────────────────

  app.get<{ Params: { app: string; model: string } }>(
    "/data/:app/:model/conversions",
    { preHandler: authedCsrfPreHandlers },
    async (request) => {
      if (!request.user) {
        throw new DataError("PERMISSION_DENIED", "Authentication required");
      }
      const items = await docConversionService.listEnabledRulesForModel(
        request.params.app,
        request.params.model,
        request.user,
      );
      return { items };
    },
  );

  app.get<{ Params: { app: string; model: string; id: string } }>(
    "/data/:app/:model/:id/doc-links",
    { preHandler: authedCsrfPreHandlers },
    async (request) => {
      if (!request.user) {
        throw new DataError("PERMISSION_DENIED", "Authentication required");
      }
      const activeCompany = await resolveActiveCompany(db, request);
      return docConversionService.listRecordLinks({
        app: request.params.app,
        model: request.params.model,
        recordId: request.params.id,
        companyId: activeCompany?.id ?? null,
        user: request.user,
      });
    },
  );

  app.post<{ Params: { app: string; model: string; id: string; ruleName: string } }>(
    "/data/:app/:model/:id/conversions/:ruleName/preview",
    { preHandler: authedCsrfPreHandlers },
    async (request) => {
      if (!request.user) {
        throw new DataError("PERMISSION_DENIED", "Authentication required");
      }
      const activeCompany = await resolveActiveCompany(db, request);
      return docConversionService.previewConversion({
        app: request.params.app,
        model: request.params.model,
        recordId: request.params.id,
        ruleName: request.params.ruleName,
        companyId: activeCompany?.id ?? null,
        user: request.user,
      });
    },
  );

  app.post<{ Params: { app: string; model: string; id: string; ruleName: string } }>(
    "/data/:app/:model/:id/conversions/:ruleName/execute",
    { preHandler: authedCsrfPreHandlers },
    async (request, reply) => {
      if (!request.user) {
        throw new DataError("PERMISSION_DENIED", "Authentication required");
      }
      const activeCompany = await resolveActiveCompany(db, request);
      const result = await docConversionService.executeConversion({
        app: request.params.app,
        model: request.params.model,
        recordId: request.params.id,
        ruleName: request.params.ruleName,
        input: request.body ?? {},
        companyId: activeCompany?.id ?? null,
        user: request.user,
      });
      return reply.status(201).send(result);
    },
  );
}
