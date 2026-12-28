import { CreateModelExtensionInputSchema, UpdateModelExtensionInputSchema } from "@erp/shared";
import type { FastifyInstance, FastifyReply, preHandlerHookHandler } from "fastify";
import type { ModelRuntimeCache } from "../data/runtime.js";
import type { DbClient } from "../db/client.js";
import {
  deleteAppExtension,
  listAppExtensions,
  ModelExtensionError,
  updateAppExtension,
  upsertAppExtension,
} from "../metadata/model-extensions-service.js";
import { PackageError } from "../packages/errors.js";

function handleRouteError(err: unknown, reply: FastifyReply): FastifyReply {
  if (err instanceof ModelExtensionError) {
    return reply.status(err.statusCode).send({
      error: { code: err.code, message: err.message },
    });
  }
  if (err instanceof PackageError) {
    return reply.status(403).send({
      error: { code: err.code, message: err.message },
    });
  }
  throw err;
}

export async function registerModelExtensionRoutes(
  app: FastifyInstance,
  db: DbClient,
  adminPreHandlers: preHandlerHookHandler[],
  runtimeCache?: ModelRuntimeCache,
): Promise<void> {
  app.get<{ Params: { appId: string } }>(
    "/meta/apps/:appId/extensions",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      try {
        const extensions = await listAppExtensions(db, request.params.appId);
        return { extensions };
      } catch (err) {
        return handleRouteError(err, reply);
      }
    },
  );

  app.post<{ Params: { appId: string } }>(
    "/meta/apps/:appId/extensions",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      const parsed = CreateModelExtensionInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({
          error: {
            code: "VALIDATION_ERROR",
            message: parsed.error.issues.map((i) => i.message).join("; "),
          },
        });
      }
      try {
        const extension = await upsertAppExtension(db, request.params.appId, parsed.data, {
          id: request.user?.id ?? null,
        });
        runtimeCache?.invalidate(extension.targetModelId);
        return reply.status(201).send(extension);
      } catch (err) {
        return handleRouteError(err, reply);
      }
    },
  );

  app.patch<{ Params: { appId: string; extensionId: string } }>(
    "/meta/apps/:appId/extensions/:extensionId",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      const parsed = UpdateModelExtensionInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({
          error: {
            code: "VALIDATION_ERROR",
            message: parsed.error.issues.map((i) => i.message).join("; "),
          },
        });
      }
      try {
        const extension = await updateAppExtension(
          db,
          request.params.appId,
          request.params.extensionId,
          parsed.data,
          { id: request.user?.id ?? null },
        );
        runtimeCache?.invalidate(extension.targetModelId);
        return extension;
      } catch (err) {
        return handleRouteError(err, reply);
      }
    },
  );

  app.delete<{ Params: { appId: string; extensionId: string } }>(
    "/meta/apps/:appId/extensions/:extensionId",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      try {
        const result = await deleteAppExtension(
          db,
          request.params.appId,
          request.params.extensionId,
          { id: request.user?.id ?? null },
        );
        runtimeCache?.invalidate(result.targetModelId);
        return result;
      } catch (err) {
        return handleRouteError(err, reply);
      }
    },
  );
}
