import {
  ApplyModelChangeInputSchema,
  CreateAppInputSchema,
  CreateModelInputSchema,
  DesiredModelSpecSchema,
  OneToManyWizardInputSchema,
  RenameAppInputSchema,
  UpdateAppInputSchema,
} from "@erp/shared";
import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import type { DbClient } from "../db/client.js";
import { executeOneToManyWizard } from "../metadata/o2m-wizard.js";
import { applyModelChange } from "../metadata/rebuild/executor.js";
import { renameApp } from "../metadata/rebuild/modelOps.js";
import { planModelChange } from "../metadata/rebuild/planner.js";
import { getMetaOverview, listChangeLogsByModelId } from "../metadata/repository.js";
import { ModelIndexService } from "../metadata/indexes.js";
import { MetadataService } from "../metadata/service.js";
import { updateModelSettings } from "../metadata/settings.js";
import { verifyModel } from "../metadata/verify.js";

export interface MetaRouteOptions {
  lockTimeoutMs?: number;
  statementTimeoutMs?: number;
}

export async function registerMetaRoutes(
  app: FastifyInstance,
  db: DbClient,
  authPreHandler: preHandlerHookHandler | preHandlerHookHandler[],
  options?: MetaRouteOptions,
): Promise<void> {
  const service = new MetadataService(db);
  const indexService = new ModelIndexService(db);

  app.get("/meta/overview", { preHandler: authPreHandler }, async () => {
    return getMetaOverview(db);
  });

  app.post("/meta/apps", { preHandler: authPreHandler }, async (request, reply) => {
    const input = CreateAppInputSchema.parse(request.body);
    const created = await service.createApp(input);
    return reply.status(201).send(created);
  });

  app.get("/meta/apps", { preHandler: authPreHandler }, async () => {
    return service.listApps();
  });

  app.patch<{ Params: { appId: string } }>(
    "/meta/apps/:appId",
    { preHandler: authPreHandler },
    async (request) => {
      const input = UpdateAppInputSchema.parse(request.body);
      return service.updateApp(request.params.appId, input, request.user?.id ?? null);
    },
  );

  app.post<{ Params: { appId: string } }>(
    "/meta/apps/:appId/rename",
    { preHandler: authPreHandler },
    async (request) => {
      const input = RenameAppInputSchema.parse(request.body);
      return renameApp(db, request.params.appId, input, request.user?.id ?? null);
    },
  );

  app.post<{ Params: { appId: string } }>(
    "/meta/apps/:appId/models",
    { preHandler: authPreHandler },
    async (request, reply) => {
      const input = CreateModelInputSchema.parse(request.body);
      const created = await service.createModel(request.params.appId, input, {
        appliedBy: request.user?.id ?? null,
      });
      return reply.status(201).send(created);
    },
  );

  app.get<{ Params: { appId: string } }>(
    "/meta/apps/:appId/models",
    { preHandler: authPreHandler },
    async (request) => {
      return service.listModels(request.params.appId);
    },
  );

  app.get<{ Params: { modelId: string } }>(
    "/meta/models/:modelId",
    { preHandler: authPreHandler },
    async (request) => {
      return service.getModel(request.params.modelId, { includeRelationTargets: true });
    },
  );

  app.get<{ Params: { modelId: string } }>(
    "/meta/models/:modelId/verify",
    { preHandler: authPreHandler },
    async (request) => {
      return verifyModel(db, request.params.modelId);
    },
  );

  app.post<{ Params: { modelId: string } }>(
    "/meta/models/:modelId/plan",
    { preHandler: authPreHandler },
    async (request) => {
      const spec = DesiredModelSpecSchema.parse(request.body);
      return planModelChange(db, request.params.modelId, spec);
    },
  );

  app.post<{ Params: { modelId: string } }>(
    "/meta/models/:modelId/apply",
    { preHandler: authPreHandler },
    async (request) => {
      const input = ApplyModelChangeInputSchema.parse(request.body);
      return applyModelChange(
        db,
        request.params.modelId,
        input.desiredSpec,
        input.planHash,
        input.acknowledge,
        {
          ...(options?.lockTimeoutMs !== undefined ? { lockTimeoutMs: options.lockTimeoutMs } : {}),
          ...(options?.statementTimeoutMs !== undefined
            ? { statementTimeoutMs: options.statementTimeoutMs }
            : {}),
          appliedBy: request.user?.id ?? null,
        },
      );
    },
  );

  app.get<{ Params: { modelId: string } }>(
    "/meta/models/:modelId/changes",
    { preHandler: authPreHandler },
    async (request) => {
      await service.getModel(request.params.modelId);
      return listChangeLogsByModelId(db, request.params.modelId);
    },
  );

  app.put<{ Params: { modelId: string } }>(
    "/meta/models/:modelId/settings",
    { preHandler: authPreHandler },
    async (request) => {
      return updateModelSettings(
        db,
        request.params.modelId,
        request.body,
        request.user?.id ?? null,
      );
    },
  );

  app.post<{ Params: { modelId: string } }>(
    "/meta/models/:modelId/one-to-many-wizard",
    { preHandler: authPreHandler },
    async (request, reply) => {
      const input = OneToManyWizardInputSchema.parse(request.body);
      const result = await executeOneToManyWizard(
        db,
        request.params.modelId,
        input,
        request.user?.id ?? null,
      );
      return reply.status(201).send(result);
    },
  );

  app.get<{ Params: { modelId: string } }>(
    "/meta/models/:modelId/indexes",
    { preHandler: authPreHandler },
    async (request) => {
      const indexes = await indexService.listIndexes(request.params.modelId);
      return { indexes };
    },
  );

  app.post<{ Params: { modelId: string } }>(
    "/meta/models/:modelId/indexes",
    { preHandler: authPreHandler },
    async (request, reply) => {
      const created = await indexService.createIndex(
        request.params.modelId,
        request.body,
        request.user?.id ?? null,
      );
      return reply.status(201).send(created);
    },
  );

  app.delete<{ Params: { modelId: string; indexId: string } }>(
    "/meta/models/:modelId/indexes/:indexId",
    { preHandler: authPreHandler },
    async (request, reply) => {
      await indexService.deleteIndex(
        request.params.modelId,
        request.params.indexId,
        request.user?.id ?? null,
      );
      return reply.status(204).send();
    },
  );
}
