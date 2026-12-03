import type {
  ExportPackageInput,
  PackageApplyInput,
  PackagePlanInput,
  UpsertAppLicenseInput,
} from "@erp/shared";
import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import type { ModelRuntimeCache } from "../data/runtime.js";
import type { DbClient } from "../db/client.js";
import { applyAppPackage } from "../packages/applier.js";
import { exportAppPackage } from "../packages/exporter.js";
import { listPackageHistory } from "../packages/history.js";
import { deleteAppLicense, listAppLicenses, upsertAppLicense } from "../packages/licenses.js";
import { planAppPackage } from "../packages/planner.js";
import { getStarterAppPackage, listStarterApps } from "../packages/starter-apps.js";

export async function registerPackageRoutes(
  app: FastifyInstance,
  db: DbClient,
  adminPreHandlers: preHandlerHookHandler[],
  runtimeCache: ModelRuntimeCache,
): Promise<void> {
  app.post<{
    Params: { appId: string };
    Body: ExportPackageInput;
  }>("/meta/apps/:appId/export", { preHandler: adminPreHandlers }, async (request, reply) => {
    const result = await exportAppPackage(db, request.params.appId, request.body ?? {});
    return reply.status(200).send(result);
  });

  app.post<{
    Body: PackagePlanInput;
  }>("/meta/packages/plan", { preHandler: adminPreHandlers }, async (request, reply) => {
    const plan = await planAppPackage(db, request.body ?? ({} as PackagePlanInput));
    return reply.status(200).send(plan);
  });

  app.post<{
    Body: PackageApplyInput;
  }>("/meta/packages/apply", { preHandler: adminPreHandlers }, async (request, reply) => {
    const result = await applyAppPackage(db, request.body ?? ({} as PackageApplyInput), {
      actorId: request.user?.id ?? null,
      runtimeCache,
    });
    return reply.status(200).send(result);
  });

  app.get<{
    Querystring: { appId?: string; limit?: string };
  }>("/meta/packages/history", { preHandler: adminPreHandlers }, async (request, reply) => {
    const parsedLimit = request.query.limit ? Number.parseInt(request.query.limit, 10) : undefined;
    const data = await listPackageHistory(db, {
      ...(request.query.appId ? { appId: request.query.appId } : {}),
      ...(parsedLimit !== undefined && Number.isFinite(parsedLimit) ? { limit: parsedLimit } : {}),
    });
    return reply.status(200).send({ data });
  });

  app.get("/meta/packages/licenses", { preHandler: adminPreHandlers }, async (_request, reply) => {
    const data = await listAppLicenses(db);
    return reply.status(200).send({ data });
  });

  app.put<{
    Params: { appId: string };
    Body: UpsertAppLicenseInput;
  }>("/meta/apps/:appId/license", { preHandler: adminPreHandlers }, async (request, reply) => {
    const license = await upsertAppLicense(
      db,
      request.params.appId,
      request.body ?? ({} as UpsertAppLicenseInput),
      request.user?.id ?? null,
    );
    return reply.status(200).send(license);
  });

  app.delete<{
    Params: { appId: string };
  }>("/meta/apps/:appId/license", { preHandler: adminPreHandlers }, async (request, reply) => {
    await deleteAppLicense(db, request.params.appId);
    return reply.status(200).send({ deleted: true });
  });

  app.get(
    "/meta/packages/starter-apps",
    { preHandler: adminPreHandlers },
    async (_request, reply) => {
      const data = await listStarterApps(db);
      return reply.status(200).send({ data });
    },
  );

  app.get<{
    Params: { apiName: string };
  }>(
    "/meta/packages/starter-apps/:apiName",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      const pkg = getStarterAppPackage(request.params.apiName);
      return reply.status(200).send(pkg);
    },
  );
}
