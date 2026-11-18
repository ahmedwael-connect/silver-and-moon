import type { HealthResponse } from "@erp/shared";
import { PLATFORM_VERSION } from "@erp/shared";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import type { DbClient } from "../db/client.js";

export async function registerHealthRoutes(app: FastifyInstance, db: DbClient): Promise<void> {
  app.get("/health", async (): Promise<HealthResponse> => {
    let dbStatus: "up" | "down" = "up";
    try {
      await sql`SELECT 1`.execute(db);
    } catch {
      dbStatus = "down";
    }

    return {
      status: "ok",
      db: dbStatus,
      version: PLATFORM_VERSION,
    };
  });
}
