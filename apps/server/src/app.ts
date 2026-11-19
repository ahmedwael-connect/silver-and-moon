import type { ErrorResponse } from "@erp/shared";
import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import { ZodError } from "zod";
import { type AuthProvider, createAuthPreHandler, DevTokenAuthProvider } from "./auth/stub.js";
import type { DbClient } from "./db/client.js";
import { MetadataError } from "./metadata/errors.js";
import { registerHealthRoutes } from "./routes/health.js";
import { registerMeRoutes } from "./routes/me.js";
import { registerMetaRoutes } from "./routes/meta.js";

export interface BuildAppOptions {
  db: DbClient;
  logLevel?: string;
  devApiToken?: string;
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

  app.setErrorHandler((error: FastifyError | MetadataError | ZodError, request, reply) => {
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
  });

  const authProvider =
    options.authProvider ?? new DevTokenAuthProvider(options.devApiToken ?? "dev-secret-token");
  const authPreHandler = createAuthPreHandler(authProvider);

  await registerHealthRoutes(app, options.db);
  await registerMeRoutes(app, authPreHandler);
  await registerMetaRoutes(app, options.db, authPreHandler, {
    ...(options.lockTimeoutMs !== undefined ? { lockTimeoutMs: options.lockTimeoutMs } : {}),
    ...(options.statementTimeoutMs !== undefined
      ? { statementTimeoutMs: options.statementTimeoutMs }
      : {}),
  });

  return app;
}
