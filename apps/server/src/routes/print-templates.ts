import {
  BatchPrintRequestSchema,
  CreatePrintTemplateInputSchema,
  PreviewPrintTemplateInputSchema,
  PRINT_DOCUMENT_CSP,
  UpdatePrintTemplateInputSchema,
} from "@erp/shared";
import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import { z } from "zod";
import { resolveActiveCompany } from "../data/company-context.js";
import { DataError } from "../data/errors.js";
import type { DbClient } from "../db/client.js";
import type { PrintTemplateService } from "../print/service.js";

const ListQuerySchema = z.object({
  modelId: z.string().min(1).optional(),
});

const RenderQuerySchema = z.object({
  format: z.enum(["pdf", "html"]).default("pdf"),
  lang: z.enum(["en", "ar"]).default("en"),
});

export async function registerPrintTemplateRoutes(
  app: FastifyInstance,
  db: DbClient,
  service: PrintTemplateService,
  adminPreHandlers: preHandlerHookHandler[],
  dataAuthPreHandlers: preHandlerHookHandler | preHandlerHookHandler[],
): Promise<void> {
  app.get("/meta/print-templates", { preHandler: adminPreHandlers }, async (request) => {
    const query = ListQuerySchema.parse(request.query);
    const data = await service.listTemplates(query.modelId);
    return { data };
  });

  app.post("/meta/print-templates", { preHandler: adminPreHandlers }, async (request, reply) => {
    const input = CreatePrintTemplateInputSchema.parse(request.body);
    const actorId = request.isDevUser ? null : (request.user?.id ?? null);
    const created = await service.createTemplate(input, actorId);
    return reply.status(201).send(created);
  });

  app.post(
    "/meta/print-templates/preview",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      const user = request.user;
      if (!user) {
        throw new DataError("PERMISSION_DENIED", "Authentication required");
      }
      const input = PreviewPrintTemplateInputSchema.parse(request.body);
      const activeCompany = await resolveActiveCompany(db, request);
      const result = await service.renderUnsavedPreviewHtml(input, user, activeCompany?.id ?? null);
      reply.header("Content-Security-Policy", PRINT_DOCUMENT_CSP);
      reply.header("X-Content-Type-Options", "nosniff");
      reply.header("Cache-Control", "private, no-store");
      return reply.send(result);
    },
  );

  app.get<{ Params: { templateId: string } }>(
    "/meta/print-templates/:templateId",
    { preHandler: adminPreHandlers },
    async (request) => {
      return service.getTemplate(request.params.templateId);
    },
  );

  app.patch<{ Params: { templateId: string } }>(
    "/meta/print-templates/:templateId",
    { preHandler: adminPreHandlers },
    async (request) => {
      const input = UpdatePrintTemplateInputSchema.parse(request.body);
      const actorId = request.isDevUser ? null : (request.user?.id ?? null);
      return service.updateTemplate(request.params.templateId, input, actorId);
    },
  );

  app.delete<{ Params: { templateId: string } }>(
    "/meta/print-templates/:templateId",
    { preHandler: adminPreHandlers },
    async (request) => {
      return service.deleteTemplate(request.params.templateId);
    },
  );

  app.get<{
    Params: { app: string; model: string; id: string; templateName: string };
  }>(
    "/data/:app/:model/:id/print/:templateName",
    { preHandler: dataAuthPreHandlers },
    async (request, reply) => {
      const user = request.user;
      if (!user) {
        throw new DataError("PERMISSION_DENIED", "Authentication required");
      }
      const query = RenderQuerySchema.parse(request.query);
      const activeCompany = await resolveActiveCompany(db, request);

      const result = await service.renderRecord({
        app: request.params.app,
        model: request.params.model,
        recordId: request.params.id,
        templateName: request.params.templateName,
        format: query.format,
        lang: query.lang,
        companyId: activeCompany?.id ?? null,
        user,
      });

      if (result.format === "html") {
        reply.header("Content-Security-Policy", PRINT_DOCUMENT_CSP);
        reply.header("X-Content-Type-Options", "nosniff");
        reply.header("Cache-Control", "private, no-store");
        reply.header("Content-Type", "text/html; charset=utf-8");
        return reply.send(result.html);
      }

      reply.header("Content-Disposition", `attachment; filename="${result.filename}"`);
      reply.header("X-Content-Type-Options", "nosniff");
      reply.header("Cache-Control", "private, no-store");
      reply.header("Content-Type", "application/pdf");
      return reply.send(result.buffer);
    },
  );

  app.post<{
    Params: { app: string; model: string };
  }>(
    "/data/:app/:model/print-batch",
    { preHandler: dataAuthPreHandlers },
    async (request, reply) => {
      const user = request.user;
      if (!user) {
        throw new DataError("PERMISSION_DENIED", "Authentication required");
      }
      const body = BatchPrintRequestSchema.parse(request.body);
      const activeCompany = await resolveActiveCompany(db, request);

      const result = await service.renderBatchRecords({
        app: request.params.app,
        model: request.params.model,
        recordIds: body.recordIds,
        templateName: body.templateName,
        lang: body.lang,
        companyId: activeCompany?.id ?? null,
        user,
      });

      reply.header("Content-Disposition", `attachment; filename="${result.filename}"`);
      reply.header("X-Content-Type-Options", "nosniff");
      reply.header("Cache-Control", "private, no-store");
      reply.header("Content-Type", "application/pdf");
      return reply.send(result.buffer);
    },
  );
}
