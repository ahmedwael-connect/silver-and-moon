import type { ErrorResponse } from "@erp/shared";
import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import type { DbClient } from "./db/client.js";
import { registerHealthRoutes } from "./routes/health.js";

export interface BuildAppOptions {
  db: DbClient;
  logLevel?: string;
}

export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger: {
      level: options.logLevel ?? "info",
    },
    requestIdHeader: "x-request-id",
  });

  app.setErrorHandler((error: FastifyError, request, reply) => {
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

  await registerHealthRoutes(app, options.db);

  return app;
}
