import fastifyCookie from "@fastify/cookie";
import type { ErrorResponse } from "@erp/shared";
import Fastify, {
  type FastifyError,
  type FastifyInstance,
  type FastifyServerOptions,
} from "fastify";
import { ZodError } from "zod";
import { AuthError } from "./auth/errors.js";
import { CompositeAuthProvider, SessionAuthProvider } from "./auth/provider.js";
import { SessionService } from "./auth/sessions.js";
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
  logStream?: NodeJS.WritableStream;
  devApiToken?: string;
  devUsers?: DevUserConfig[];
  enableDevAuth?: boolean;
  authProvider?: AuthProvider;
  sessionService?: SessionService;
  lockTimeoutMs?: number;
  statementTimeoutMs?: number;
}

const LOG_REDACT_PATHS = [
  "req.headers.authorization",
  "req.headers.cookie",
  "res.headers['set-cookie']",
  "*.password",
  "*.currentPassword",
  "*.newPassword",
  "password",
  "currentPassword",
  "newPassword",
];

export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const loggerOptions: FastifyServerOptions["logger"] = {
    level: options.logLevel ?? "info",
    redact: {
      paths: LOG_REDACT_PATHS,
      censor: "[REDACTED]",
    },
    ...(options.logStream ? { stream: options.logStream } : {}),
  };

  const app = Fastify({
    logger: loggerOptions,
    requestIdHeader: "x-request-id",
  });

  await app.register(fastifyCookie);

  app.setErrorHandler(
    (error: FastifyError | MetadataError | DataError | AuthError | ZodError, request, reply) => {
      if (error instanceof AuthError) {
        if (error.retryAfterSeconds !== undefined) {
          reply.header("Retry-After", String(error.retryAfterSeconds));
        }
        const body: ErrorResponse = {
          error: {
            code: error.code,
            message: error.message,
          },
        };
        return reply.status(error.statusCode).send(body);
      }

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

  const sessionService = options.sessionService ?? new SessionService(options.db);
  const devAuthEnabled =
    options.enableDevAuth ??
    (process.env.ENABLE_DEV_AUTH === "true" && process.env.NODE_ENV !== "production");
  const devProvider = devAuthEnabled
    ? new DevTokenAuthProvider(options.devApiToken ?? "dev-secret-token", options.devUsers ?? [])
    : null;
  const authProvider =
    options.authProvider ??
    new CompositeAuthProvider(devProvider, new SessionAuthProvider(sessionService));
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
