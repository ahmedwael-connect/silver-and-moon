import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import type { ModelRuntimeCache } from "../data/runtime.js";
import type { DbClient } from "../db/client.js";
import { GalleryError } from "../gallery/errors.js";
import {
  type GalleryServiceOptions,
  installGalleryApp,
  planGalleryInstall,
  scanAndListGalleryApps,
  uninstallGalleryApp,
} from "../gallery/service.js";
import { PackageError } from "../packages/errors.js";

function handleGalleryRouteError(err: unknown, reply: import("fastify").FastifyReply): unknown {
  if (err instanceof GalleryError) {
    return reply.code(err.statusCode).send({
      error: { code: err.code, message: err.message },
    });
  }
  if (err instanceof PackageError) {
    return reply.code(err.statusCode).send({
      error: { code: err.code, message: err.message },
    });
  }
  throw err;
}

export async function registerGalleryRoutes(
  app: FastifyInstance,
  db: DbClient,
  galleryPreHandlers: preHandlerHookHandler[],
  runtimeCache: ModelRuntimeCache,
  options?: GalleryServiceOptions,
): Promise<void> {
  app.get("/meta/gallery", { preHandler: galleryPreHandlers }, async (_request, reply) => {
    try {
      const result = await scanAndListGalleryApps(db, options);
      return await reply.send(result);
    } catch (err) {
      return handleGalleryRouteError(err, reply);
    }
  });

  app.post("/meta/gallery/scan", { preHandler: galleryPreHandlers }, async (_request, reply) => {
    try {
      const result = await scanAndListGalleryApps(db, options);
      return await reply.send(result);
    } catch (err) {
      return handleGalleryRouteError(err, reply);
    }
  });

  app.post<{ Params: { appApiName: string }; Body: unknown }>(
    "/meta/gallery/:appApiName/plan",
    { preHandler: galleryPreHandlers },
    async (request, reply) => {
      try {
        const result = await planGalleryInstall(
          db,
          request.params.appApiName,
          request.body ?? {},
          options,
        );
        return await reply.send(result);
      } catch (err) {
        return handleGalleryRouteError(err, reply);
      }
    },
  );

  app.post<{ Params: { appApiName: string }; Body: unknown }>(
    "/meta/gallery/:appApiName/install",
    { preHandler: galleryPreHandlers },
    async (request, reply) => {
      try {
        const actorId = request.user?.id ?? "system";
        const result = await installGalleryApp(
          db,
          runtimeCache,
          request.params.appApiName,
          request.body ?? {},
          actorId,
          options,
        );
        return await reply.send(result);
      } catch (err) {
        return handleGalleryRouteError(err, reply);
      }
    },
  );

  app.post<{ Params: { appApiName: string }; Body: unknown }>(
    "/meta/gallery/:appApiName/uninstall",
    { preHandler: galleryPreHandlers },
    async (request, reply) => {
      try {
        const result = await uninstallGalleryApp(
          db,
          runtimeCache,
          request.params.appApiName,
          request.body ?? {},
        );
        return await reply.send(result);
      } catch (err) {
        return handleGalleryRouteError(err, reply);
      }
    },
  );
}
