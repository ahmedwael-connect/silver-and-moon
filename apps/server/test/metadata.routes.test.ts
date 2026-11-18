import type { AppDto, ModelWithFieldsDto, ModelVerificationReport } from "@erp/shared";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";

const DEV_TOKEN = "test-admin-token";
const AUTH_HEADER = { authorization: `Bearer ${DEV_TOKEN}` };

describe("meta admin routes (integration)", () => {
  let container: StartedPostgreSqlContainer;
  let db: DbClient;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17-alpine").start();
    db = createDb(container.getConnectionUri());
    await runMigrations(db);
  }, 60_000);

  afterAll(async () => {
    await db?.destroy();
    await container?.stop();
  });

  it("returns 401 on every /meta route without a valid token", async () => {
    const app = await buildApp({ db, logLevel: "silent", devApiToken: DEV_TOKEN });
    try {
      const endpoints: Array<{ method: "GET" | "POST"; url: string }> = [
        { method: "POST", url: "/meta/apps" },
        { method: "GET", url: "/meta/apps" },
        { method: "POST", url: "/meta/apps/0000000000000000/models" },
        { method: "GET", url: "/meta/apps/0000000000000000/models" },
        { method: "GET", url: "/meta/models/0000000000000000" },
        { method: "GET", url: "/meta/models/0000000000000000/verify" },
      ];

      for (const ep of endpoints) {
        const res = await app.inject({ method: ep.method, url: ep.url });
        expect(res.statusCode).toBe(401);
        expect(res.json()).toMatchObject({ error: { code: "UNAUTHORIZED" } });
      }
    } finally {
      await app.close();
    }
  });

  it("creates app, creates model with relation, fetches, verifies, and confirms Postgres table", async () => {
    const app = await buildApp({ db, logLevel: "silent", devApiToken: DEV_TOKEN });
    try {
      const appRes = await app.inject({
        method: "POST",
        url: "/meta/apps",
        headers: AUTH_HEADER,
        payload: { apiName: "crm", label: "CRM" },
      });
      expect(appRes.statusCode).toBe(201);
      const createdApp = appRes.json<AppDto>();

      const listAppsRes = await app.inject({
        method: "GET",
        url: "/meta/apps",
        headers: AUTH_HEADER,
      });
      expect(listAppsRes.statusCode).toBe(200);
      expect(listAppsRes.json<AppDto[]>().some((a) => a.id === createdApp.id)).toBe(true);

      const accountRes = await app.inject({
        method: "POST",
        url: `/meta/apps/${createdApp.id}/models`,
        headers: AUTH_HEADER,
        payload: {
          apiName: "account",
          label: "Account",
          fields: [{ apiName: "name", label: "Name", type: "text", required: true }],
        },
      });
      expect(accountRes.statusCode).toBe(201);
      const account = accountRes.json<ModelWithFieldsDto>();

      const contactRes = await app.inject({
        method: "POST",
        url: `/meta/apps/${createdApp.id}/models`,
        headers: AUTH_HEADER,
        payload: {
          apiName: "contact",
          label: "Contact",
          fields: [
            { apiName: "email", label: "Email", type: "text", required: true, unique: true },
            {
              apiName: "account_id",
              label: "Account",
              type: "many_to_one",
              required: true,
              config: { targetModelId: account.id, onDelete: "restrict" },
            },
          ],
        },
      });
      expect(contactRes.statusCode).toBe(201);
      const contact = contactRes.json<ModelWithFieldsDto>();

      const getModelRes = await app.inject({
        method: "GET",
        url: `/meta/models/${contact.id}`,
        headers: AUTH_HEADER,
      });
      expect(getModelRes.statusCode).toBe(200);
      expect(getModelRes.json<ModelWithFieldsDto>().fields[1]?.relation?.targetModelId).toBe(
        account.id,
      );

      const verifyRes = await app.inject({
        method: "GET",
        url: `/meta/models/${contact.id}/verify`,
        headers: AUTH_HEADER,
      });
      expect(verifyRes.statusCode).toBe(200);
      expect(verifyRes.json<ModelVerificationReport>().clean).toBe(true);

      const tableCheck = await sql<{ table_name: string }>`
        SELECT table_name
        FROM information_schema.tables
        WHERE table_schema = ${contact.physicalSchema}
          AND table_name = ${contact.physicalTable}
      `.execute(db);
      expect(tableCheck.rows).toHaveLength(1);
    } finally {
      await app.close();
    }
  });

  it("maps typed errors to expected HTTP status codes and standard error JSON shape", async () => {
    const app = await buildApp({ db, logLevel: "silent", devApiToken: DEV_TOKEN });
    try {
      // 400 INVALID_INPUT (Zod validation)
      const invalidApp = await app.inject({
        method: "POST",
        url: "/meta/apps",
        headers: AUTH_HEADER,
        payload: { apiName: "Invalid Name", label: "Bad" },
      });
      expect(invalidApp.statusCode).toBe(400);
      expect(invalidApp.json()).toMatchObject({ error: { code: "INVALID_INPUT" } });

      // 404 APP_NOT_FOUND
      const missingApp = await app.inject({
        method: "GET",
        url: "/meta/apps/0000000000000000/models",
        headers: AUTH_HEADER,
      });
      expect(missingApp.statusCode).toBe(404);
      expect(missingApp.json()).toMatchObject({ error: { code: "APP_NOT_FOUND" } });

      // 404 MODEL_NOT_FOUND
      const missingModel = await app.inject({
        method: "GET",
        url: "/meta/models/0000000000000000",
        headers: AUTH_HEADER,
      });
      expect(missingModel.statusCode).toBe(404);
      expect(missingModel.json()).toMatchObject({ error: { code: "MODEL_NOT_FOUND" } });

      // 409 APP_NAME_TAKEN
      const dupApp = await app.inject({
        method: "POST",
        url: "/meta/apps",
        headers: AUTH_HEADER,
        payload: { apiName: "crm", label: "CRM Dup" },
      });
      expect(dupApp.statusCode).toBe(409);
      expect(dupApp.json()).toMatchObject({ error: { code: "APP_NAME_TAKEN" } });
    } finally {
      await app.close();
    }
  });
});
