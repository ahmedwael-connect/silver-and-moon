import {
  CreateEmailTemplateInputSchema,
  EmailTemplatePreviewRequestSchema,
  SendRecordEmailRequestSchema,
  UpdateEmailTemplateInputSchema,
} from "@erp/shared";
import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import { z } from "zod";
import { resolveActiveCompany } from "../data/company-context.js";
import { DataError } from "../data/errors.js";
import type { DbClient } from "../db/client.js";
import type { EmailTemplateService } from "../email/service.js";

const ListQuerySchema = z.object({
  modelId: z.string().min(1).optional(),
});

export async function registerEmailTemplateRoutes(
  app: FastifyInstance,
  db: DbClient,
  service: EmailTemplateService,
  adminPreHandlers: preHandlerHookHandler[],
  dataAuthPreHandlers: preHandlerHookHandler | preHandlerHookHandler[],
): Promise<void> {
  app.get("/meta/email-templates", { preHandler: adminPreHandlers }, async (request) => {
    const query = ListQuerySchema.parse(request.query);
    const data = await service.listTemplates(query.modelId);
    return { data };
  });

  app.post("/meta/email-templates", { preHandler: adminPreHandlers }, async (request, reply) => {
    const input = CreateEmailTemplateInputSchema.parse(request.body);
    const actorId = request.isDevUser ? null : (request.user?.id ?? null);
    const created = await service.createTemplate(input, actorId);
    return reply.status(201).send(created);
  });

  app.get<{ Params: { templateId: string } }>(
    "/meta/email-templates/:templateId",
    { preHandler: adminPreHandlers },
    async (request) => {
      return service.getTemplate(request.params.templateId);
    },
  );

  app.patch<{ Params: { templateId: string } }>(
    "/meta/email-templates/:templateId",
    { preHandler: adminPreHandlers },
    async (request) => {
      const input = UpdateEmailTemplateInputSchema.parse(request.body);
      const actorId = request.isDevUser ? null : (request.user?.id ?? null);
      return service.updateTemplate(request.params.templateId, input, actorId);
    },
  );

  app.delete<{ Params: { templateId: string } }>(
    "/meta/email-templates/:templateId",
    { preHandler: adminPreHandlers },
    async (request) => {
      return service.deleteTemplate(request.params.templateId);
    },
  );

  app.get<{ Params: { app: string; model: string } }>(
    "/data/:app/:model/email-templates",
    { preHandler: dataAuthPreHandlers },
    async (request) => {
      const user = request.user;
      if (!user) {
        throw new DataError("PERMISSION_DENIED", "Authentication required");
      }
      const data = await service.listEnabledTemplatesForModel({
        app: request.params.app,
        model: request.params.model,
        user,
      });
      return { data };
    },
  );

  app.post<{ Params: { app: string; model: string; id: string } }>(
    "/data/:app/:model/:id/email/preview",
    { preHandler: dataAuthPreHandlers },
    async (request) => {
      const user = request.user;
      if (!user) {
        throw new DataError("PERMISSION_DENIED", "Authentication required");
      }
      const body = EmailTemplatePreviewRequestSchema.parse(request.body);
      const activeCompany = await resolveActiveCompany(db, request);
      return service.previewForRecord({
        app: request.params.app,
        model: request.params.model,
        recordId: request.params.id,
        templateName: body.templateName,
        lang: body.lang,
        companyId: activeCompany?.id ?? null,
        user,
      });
    },
  );

  app.post<{ Params: { app: string; model: string; id: string } }>(
    "/data/:app/:model/:id/email/send",
    { preHandler: dataAuthPreHandlers },
    async (request, reply) => {
      const user = request.user;
      if (!user) {
        throw new DataError("PERMISSION_DENIED", "Authentication required");
      }
      const body = SendRecordEmailRequestSchema.parse(request.body);
      const activeCompany = await resolveActiveCompany(db, request);
      const result = await service.sendForRecord({
        app: request.params.app,
        model: request.params.model,
        recordId: request.params.id,
        input: body,
        companyId: activeCompany?.id ?? null,
        user,
      });
      return reply.status(202).send(result);
    },
  );
}
