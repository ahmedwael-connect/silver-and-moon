import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import { AttachmentError } from "../attachments/errors.js";
import type { AttachmentService } from "../attachments/service.js";
import { resolveActiveCompany } from "../data/company-context.js";
import { DataError } from "../data/errors.js";
import type { DbClient } from "../db/client.js";

export async function registerAttachmentRoutes(
  app: FastifyInstance,
  db: DbClient,
  service: AttachmentService,
  authPreHandler: preHandlerHookHandler | preHandlerHookHandler[],
): Promise<void> {
  app.get<{
    Params: { app: string; model: string; id: string };
  }>("/data/:app/:model/:id/attachments", { preHandler: authPreHandler }, async (request) => {
    const user = request.user;
    if (!user) {
      throw new DataError("PERMISSION_DENIED", "Authentication required");
    }
    const activeCompany = await resolveActiveCompany(db, request);
    const items = await service.listAttachments(
      request.params.app,
      request.params.model,
      request.params.id,
      activeCompany?.id ?? null,
      user,
    );
    return { data: items };
  });

  app.post<{
    Params: { app: string; model: string; id: string };
  }>(
    "/data/:app/:model/:id/attachments",
    { preHandler: authPreHandler },
    async (request, reply) => {
      const user = request.user;
      if (!user) {
        throw new DataError("PERMISSION_DENIED", "Authentication required");
      }
      const activeCompany = await resolveActiveCompany(db, request);
      const part = await request.file();
      if (!part) {
        throw new AttachmentError("BAD_REQUEST", "Multipart file is required");
      }
      const buffer = await part.toBuffer();
      if (part.file.truncated) {
        throw new AttachmentError(
          "ATTACHMENT_TOO_LARGE",
          "Attachment exceeds maximum allowed size",
        );
      }

      const created = await service.uploadAttachment(
        request.params.app,
        request.params.model,
        request.params.id,
        activeCompany?.id ?? null,
        user,
        {
          filename: part.filename,
          mimeType: part.mimetype,
          buffer,
        },
      );
      return reply.code(201).send(created);
    },
  );

  app.get<{
    Params: { app: string; model: string; id: string; attachmentId: string };
  }>(
    "/data/:app/:model/:id/attachments/:attachmentId/download",
    { preHandler: authPreHandler },
    async (request, reply) => {
      const user = request.user;
      if (!user) {
        throw new DataError("PERMISSION_DENIED", "Authentication required");
      }
      const activeCompany = await resolveActiveCompany(db, request);
      const { attachment, stream } = await service.downloadAttachment(
        request.params.app,
        request.params.model,
        request.params.id,
        request.params.attachmentId,
        activeCompany?.id ?? null,
        user,
      );

      reply.header("Content-Disposition", `attachment; filename="${attachment.filename}"`);
      reply.header("X-Content-Type-Options", "nosniff");
      reply.header("Cache-Control", "private, no-store");
      reply.header("Content-Type", attachment.mimeType);
      return reply.send(stream);
    },
  );

  app.post<{
    Params: { app: string; model: string; fieldApiName: string };
  }>(
    "/data/:app/:model/field-upload/:fieldApiName",
    { preHandler: authPreHandler },
    async (request, reply) => {
      const user = request.user;
      if (!user) {
        throw new DataError("PERMISSION_DENIED", "Authentication required");
      }
      const activeCompany = await resolveActiveCompany(db, request);
      const part = await request.file();
      if (!part) {
        throw new AttachmentError("BAD_REQUEST", "Multipart file is required");
      }
      const buffer = await part.toBuffer();
      if (part.file.truncated) {
        throw new AttachmentError(
          "ATTACHMENT_TOO_LARGE",
          "Attachment exceeds maximum allowed size",
        );
      }

      const created = await service.uploadFieldAttachment(
        request.params.app,
        request.params.model,
        request.params.fieldApiName,
        activeCompany?.id ?? null,
        user,
        {
          filename: part.filename,
          mimeType: part.mimetype,
          buffer,
        },
      );
      return reply.code(201).send(created);
    },
  );

  app.get<{
    Params: { app: string; model: string; attachmentId: string };
    Querystring: { inline?: string; companyId?: string };
  }>(
    "/data/:app/:model/field-file/:attachmentId",
    { preHandler: authPreHandler },
    async (request, reply) => {
      const user = request.user;
      if (!user) {
        throw new DataError("PERMISSION_DENIED", "Authentication required");
      }
      const queryCompanyId =
        typeof request.query.companyId === "string" && request.query.companyId.trim().length > 0
          ? request.query.companyId.trim()
          : undefined;
      const activeCompany = await resolveActiveCompany(db, request, queryCompanyId);
      const { attachment, stream } = await service.downloadFieldAttachment(
        request.params.app,
        request.params.model,
        request.params.attachmentId,
        activeCompany?.id ?? null,
        user,
      );

      const lowerMime = attachment.mimeType.toLowerCase();
      const isActiveContent =
        lowerMime.includes("svg") ||
        lowerMime.includes("html") ||
        lowerMime.includes("xml") ||
        lowerMime.includes("javascript");
      const wantsInline = request.query.inline === "1" || request.query.inline === "true";
      const safeInlineImage = wantsInline && !isActiveContent && lowerMime.startsWith("image/");
      const disposition = safeInlineImage ? "inline" : "attachment";

      reply.header("Content-Disposition", `${disposition}; filename="${attachment.filename}"`);
      reply.header("X-Content-Type-Options", "nosniff");
      reply.header("Cache-Control", "private, max-age=300");
      reply.header("Content-Type", attachment.mimeType);
      return reply.send(stream);
    },
  );

  app.delete<{
    Params: { app: string; model: string; id: string; attachmentId: string };
  }>(
    "/data/:app/:model/:id/attachments/:attachmentId",
    { preHandler: authPreHandler },
    async (request) => {
      const user = request.user;
      if (!user) {
        throw new DataError("PERMISSION_DENIED", "Authentication required");
      }
      const activeCompany = await resolveActiveCompany(db, request);
      return service.deleteAttachment(
        request.params.app,
        request.params.model,
        request.params.id,
        request.params.attachmentId,
        activeCompany?.id ?? null,
        user,
      );
    },
  );
}
