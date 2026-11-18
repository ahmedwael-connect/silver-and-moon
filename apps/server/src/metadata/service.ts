import { type AppDto, type CreateAppInput, CreateAppInputSchema } from "@erp/shared";
import { sql } from "kysely";
import type { DbClient } from "../db/client.js";
import { type DdlStatement, planCreateAppSchema } from "./ddl.js";
import { MetadataError } from "./errors.js";
import { generateId } from "./ids.js";
import { validateApiName } from "./names.js";
import {
  type DbExecutor,
  findAppByApiName,
  findAppById,
  insertApp,
  listApps as repoListApps,
} from "./repository.js";

const DDL_ADVISORY_LOCK_KEY = 7357001;

async function acquireDdlLock(trx: DbExecutor): Promise<void> {
  await sql`SELECT pg_advisory_xact_lock(${DDL_ADVISORY_LOCK_KEY})`.execute(trx);
}

async function executeDdlStatements(trx: DbExecutor, statements: DdlStatement[]): Promise<void> {
  for (const stmt of statements) {
    await sql.raw(stmt.sql).execute(trx);
  }
}

export interface CreateAppHooks {
  onAfterCatalogInsert?: () => Promise<void>;
}

export class MetadataService {
  constructor(private readonly db: DbClient) {}

  async createApp(input: CreateAppInput, hooks?: CreateAppHooks): Promise<AppDto> {
    const parsed = CreateAppInputSchema.safeParse(input);
    if (!parsed.success) {
      const msg = parsed.error.issues.map((i) => i.message).join("; ");
      if (typeof input.apiName === "string") {
        validateApiName(input.apiName, "app");
      }
      throw new MetadataError("INVALID_INPUT", msg);
    }

    validateApiName(parsed.data.apiName, "app");

    return this.db.transaction().execute(async (trx) => {
      await acquireDdlLock(trx);

      const existing = await findAppByApiName(trx, parsed.data.apiName);
      if (existing) {
        throw new MetadataError(
          "APP_NAME_TAKEN",
          `App with api_name "${parsed.data.apiName}" already exists`,
        );
      }

      const appId = generateId();
      const app = await insertApp(trx, {
        id: appId,
        apiName: parsed.data.apiName,
        label: parsed.data.label,
      });

      if (hooks?.onAfterCatalogInsert) {
        await hooks.onAfterCatalogInsert();
      }

      const ddl = planCreateAppSchema(appId);
      await executeDdlStatements(trx, ddl);

      return app;
    });
  }

  async listApps(): Promise<AppDto[]> {
    return repoListApps(this.db);
  }

  async getApp(appId: string): Promise<AppDto> {
    const app = await findAppById(this.db, appId);
    if (!app) {
      throw new MetadataError("APP_NOT_FOUND", `App "${appId}" not found`);
    }
    return app;
  }
}
