import {
  AddAppHttpAllowlistInputSchema,
  CreateScriptInputSchema,
  DryRunScriptInputSchema,
  ScriptTriggerSchema,
  UpdateScriptInputSchema,
  UpsertAppSecretInputSchema,
} from "@erp/shared";
import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import { z } from "zod";
import type { DbClient } from "../db/client.js";
import { ScriptError } from "../scripting/errors.js";
import { AppSecretsService } from "../scripting/secrets.js";
import { ScriptService } from "../scripting/service.js";
import { loadCatalogTypeDefinitions } from "../scripting/typegen.js";

const ListScriptsQuerySchema = z.object({
  appId: z.string().min(1).optional(),
  modelId: z.string().min(1).optional(),
  trigger: ScriptTriggerSchema.optional(),
  enabled: z.enum(["true", "false"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  withTotal: z.enum(["true", "false"]).optional(),
});

const ListLogsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  withTotal: z.enum(["true", "false"]).optional(),
});

const ScriptTypesQuerySchema = z.object({
  appId: z.string().min(1).optional(),
  modelId: z.string().min(1).optional(),
  trigger: ScriptTriggerSchema.optional(),
});

export async function registerScriptRoutes(
  app: FastifyInstance,
  db: DbClient,
  adminPreHandlers: preHandlerHookHandler[],
  options?: {
    secretsService?: AppSecretsService;
  },
): Promise<void> {
  const service = new ScriptService(db);
  const secretsService = options?.secretsService ?? new AppSecretsService(db);

  app.get("/meta/scripts", { preHandler: adminPreHandlers }, async (request, reply) => {
    const parsed = ListScriptsQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      throw new ScriptError("INVALID_INPUT", "Invalid script list query parameters", 400);
    }
    const q = parsed.data;
    const result = await service.listScripts({
      ...(q.appId !== undefined ? { appId: q.appId } : {}),
      ...(q.modelId !== undefined ? { modelId: q.modelId } : {}),
      ...(q.trigger !== undefined ? { trigger: q.trigger } : {}),
      ...(q.enabled !== undefined ? { enabled: q.enabled === "true" } : {}),
      limit: q.limit,
      offset: q.offset,
      withTotal: q.withTotal === "true",
    });
    return reply.status(200).send(result);
  });

  app.post("/meta/scripts", { preHandler: adminPreHandlers }, async (request, reply) => {
    const input = CreateScriptInputSchema.parse(request.body);
    const actorId = request.isDevUser ? null : (request.user?.id ?? null);
    const created = await service.createScript(input, actorId);
    return reply.status(201).send(created);
  });

  app.get("/meta/scripts/types", { preHandler: adminPreHandlers }, async (request, reply) => {
    const parsed = ScriptTypesQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      throw new ScriptError("INVALID_INPUT", "Invalid script types query parameters", 400);
    }
    const q = parsed.data;
    const result = await loadCatalogTypeDefinitions(db, {
      ...(q.appId !== undefined ? { appId: q.appId } : {}),
      ...(q.modelId !== undefined ? { modelId: q.modelId } : {}),
      ...(q.trigger !== undefined ? { trigger: q.trigger } : {}),
    });
    return reply.status(200).send(result);
  });

  app.get<{ Params: { scriptId: string } }>(
    "/meta/scripts/:scriptId",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      const script = await service.getScript(request.params.scriptId);
      return reply.status(200).send(script);
    },
  );

  app.patch<{ Params: { scriptId: string } }>(
    "/meta/scripts/:scriptId",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      const input = UpdateScriptInputSchema.parse(request.body);
      const actorId = request.isDevUser ? null : (request.user?.id ?? null);
      const updated = await service.updateScript(request.params.scriptId, input, actorId);
      return reply.status(200).send(updated);
    },
  );

  app.delete<{ Params: { scriptId: string } }>(
    "/meta/scripts/:scriptId",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      await service.deleteScript(request.params.scriptId);
      return reply.status(204).send();
    },
  );

  app.get<{ Params: { scriptId: string } }>(
    "/meta/scripts/:scriptId/versions",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      const versions = await service.listScriptVersions(request.params.scriptId);
      return reply.status(200).send({ data: versions });
    },
  );

  app.get<{ Params: { scriptId: string } }>(
    "/meta/scripts/:scriptId/logs",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      const parsed = ListLogsQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        throw new ScriptError("INVALID_INPUT", "Invalid script logs query parameters", 400);
      }
      const q = parsed.data;
      const logs = await service.listScriptLogs(request.params.scriptId, {
        limit: q.limit,
        offset: q.offset,
        withTotal: q.withTotal === "true",
      });
      return reply.status(200).send(logs);
    },
  );

  app.post<{ Params: { scriptId: string } }>(
    "/meta/scripts/:scriptId/test",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      const input = DryRunScriptInputSchema.parse(request.body ?? {});
      const result = await service.dryRunScript(
        request.params.scriptId,
        input,
        request.user ?? null,
        request.id,
      );
      return reply.status(200).send(result);
    },
  );

  app.get<{ Params: { appId: string } }>(
    "/meta/apps/:appId/secrets",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      const secrets = await secretsService.listSecrets(request.params.appId);
      return reply.status(200).send({ data: secrets });
    },
  );

  app.put<{ Params: { appId: string } }>(
    "/meta/apps/:appId/secrets",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      const input = UpsertAppSecretInputSchema.parse(request.body);
      const actorId = request.isDevUser ? null : (request.user?.id ?? null);
      const saved = await secretsService.upsertSecret(request.params.appId, input, actorId);
      return reply.status(200).send(saved);
    },
  );

  app.delete<{ Params: { appId: string; name: string } }>(
    "/meta/apps/:appId/secrets/:name",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      await secretsService.deleteSecret(request.params.appId, request.params.name);
      return reply.status(204).send();
    },
  );

  app.get<{ Params: { appId: string } }>(
    "/meta/apps/:appId/http-allowlist",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      const entries = await secretsService.listHttpAllowlist(request.params.appId);
      return reply.status(200).send({ data: entries });
    },
  );

  app.post<{ Params: { appId: string } }>(
    "/meta/apps/:appId/http-allowlist",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      const input = AddAppHttpAllowlistInputSchema.parse(request.body);
      const actorId = request.isDevUser ? null : (request.user?.id ?? null);
      const created = await secretsService.addHttpAllowlistEntry(
        request.params.appId,
        input,
        actorId,
      );
      return reply.status(201).send(created);
    },
  );

  app.delete<{ Params: { appId: string; entryId: string } }>(
    "/meta/apps/:appId/http-allowlist/:entryId",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      await secretsService.deleteHttpAllowlistEntry(request.params.appId, request.params.entryId);
      return reply.status(204).send();
    },
  );
}
