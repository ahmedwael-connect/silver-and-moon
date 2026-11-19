import type { ErrorResponse } from "@erp/shared";
import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import { ZodError } from "zod";
import {
  type AuthProvider,
  createAuthPreHandler,
  DevTokenAuthProvider,
  requireRole,
} from "./auth/stub.js";
import type { DevUserConfig } from "./config.js";
import { DataError } from "./data/errors.js";
import type { DbClient } from "./db/client.js";
import { MetadataError } from "./metadata/errors.js";
import { registerDataRoutes } from "./routes/data.js";
import { registerHealthRoutes } from "./routes/health.js";
import { registerMeRoutes } from "./routes/me.js";
import { registerMetaRoutes } from "./routes/meta.js";
import { registerPermissionRoutes } from "./routes/permissions.js";

export interface BuildAppOptions {
  db: DbClient;
  logLevel?: string;
  devApiToken?: string;
  devUsers?: DevUserConfig[];
  authProvider?: AuthProvider;
  lockTimeoutMs?: number;
  statementTimeoutMs?: number;
}

export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger: {
      level: options.logLevel ?? "info",
    },
    requestIdHeader: "x-request-id",
  });

  app.setErrorHandler(
    (error: FastifyError | MetadataError | DataError | ZodError, request, reply) => {
      if (error instanceof DataError) {
        const body: ErrorResponse = {
          error: {
            code: error.code,
            message: error.message,
            ...(error.details !== undefined ? { details: error.details } : {}),
          },
        };
        return reply.status(error.statusCode).send(body);
      }

      if (error instanceof MetadataError) {
        const body: ErrorResponse = {
          error: {
            code: error.code,
            message: error.message,
          },
        };
        return reply.status(error.statusCode).send(body);
      }

      if (error instanceof ZodError) {
        const message = error.issues
          .map((issue) => `${issue.path.join(".") || "body"}: ${issue.message}`)
          .join("; ");
        const body: ErrorResponse = {
          error: {
            code: "INVALID_INPUT",
            message,
          },
        };
        return reply.status(400).send(body);
      }

      const statusCode =
        typeof error.statusCode === "number" && error.statusCode >= 400 ? error.statusCode : 500;
      const code = error.code || (statusCode >= 500 ? "INTERNAL_SERVER_ERROR" : "BAD_REQUEST");
      const message = statusCode >= 500 ? "Internal server error" : error.message;

      request.log.error({ err: error, statusCode }, "Request error");

      const body: ErrorResponse = {
        error: {
          code,
          message,
        },
      };
      return reply.status(statusCode).send(body);
    },
  );

  const authProvider =
    options.authProvider ??
    new DevTokenAuthProvider(options.devApiToken ?? "dev-secret-token", options.devUsers ?? []);
  const authPreHandler = createAuthPreHandler(authProvider);
  const adminPreHandlers = [authPreHandler, requireRole("admin")];

  await registerHealthRoutes(app, options.db);
  await registerMeRoutes(app, authPreHandler);
  await registerMetaRoutes(app, options.db, adminPreHandlers, {
    ...(options.lockTimeoutMs !== undefined ? { lockTimeoutMs: options.lockTimeoutMs } : {}),
    ...(options.statementTimeoutMs !== undefined
      ? { statementTimeoutMs: options.statementTimeoutMs }
      : {}),
  });
  await registerPermissionRoutes(app, options.db, adminPreHandlers);
  await registerDataRoutes(app, options.db, authPreHandler);

  return app;
}
