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
          scope: "shared",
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
          scope: "shared",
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

describe("rebuild admin routes (integration)", () => {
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

  it("returns 401 on all rebuild and rename routes without a token", async () => {
    const app = await buildApp({ db, logLevel: "silent", devApiToken: DEV_TOKEN });
    try {
      const endpoints: Array<{ method: "GET" | "POST"; url: string }> = [
        { method: "POST", url: "/meta/models/0000000000000000/plan" },
        { method: "POST", url: "/meta/models/0000000000000000/apply" },
        { method: "GET", url: "/meta/models/0000000000000000/changes" },
        { method: "POST", url: "/meta/apps/0000000000000000/rename" },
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

  it("plans, inspects, applies with hash, verifies, fetches changes, renames app, and maps M2 errors", async () => {
    const app = await buildApp({ db, logLevel: "silent", devApiToken: DEV_TOKEN });
    try {
      const appRes = await app.inject({
        method: "POST",
        url: "/meta/apps",
        headers: AUTH_HEADER,
        payload: { apiName: "hr", label: "HR" },
      });
      const createdApp = appRes.json<AppDto>();

      const modelRes = await app.inject({
        method: "POST",
        url: `/meta/apps/${createdApp.id}/models`,
        headers: AUTH_HEADER,
        payload: {
          scope: "shared",
          apiName: "employee",
          label: "Employee",
          fields: [{ apiName: "badge", label: "Badge", type: "text", required: true }],
        },
      });
      const model = modelRes.json<ModelWithFieldsDto>();
      const badgeField = model.fields[0];
      if (!badgeField) {
        throw new Error("Expected badge field");
      }

      // Plan adding a new field + converting badge -> number (needs_confirmation)
      const desiredSpec = {
        apiName: "employee",
        label: "Employee",
        fields: [
          { id: badgeField.id, apiName: "badge", label: "Badge", type: "number", required: true },
          { clientKey: "ck_active", apiName: "active", label: "Active", type: "boolean" },
        ],
      };

      const planRes = await app.inject({
        method: "POST",
        url: `/meta/models/${model.id}/plan`,
        headers: AUTH_HEADER,
        payload: desiredSpec,
      });
      expect(planRes.statusCode).toBe(200);
      const plan = planRes.json<{ planHash: string; highestClass: string }>();
      expect(plan.highestClass).toBe("needs_confirmation");

      // Apply without acknowledge -> 400 ACKNOWLEDGEMENT_REQUIRED
      const unackRes = await app.inject({
        method: "POST",
        url: `/meta/models/${model.id}/apply`,
        headers: AUTH_HEADER,
        payload: { desiredSpec, planHash: plan.planHash },
      });
      expect(unackRes.statusCode).toBe(400);
      expect(unackRes.json()).toMatchObject({ error: { code: "ACKNOWLEDGEMENT_REQUIRED" } });

      // Apply with stale hash -> 409 PLAN_STALE
      const staleRes = await app.inject({
        method: "POST",
        url: `/meta/models/${model.id}/apply`,
        headers: AUTH_HEADER,
        payload: {
          desiredSpec,
          planHash: "00000000000000000000000000000000",
          acknowledge: "needs_confirmation",
        },
      });
      expect(staleRes.statusCode).toBe(409);
      expect(staleRes.json()).toMatchObject({ error: { code: "PLAN_STALE" } });

      // Apply with valid hash and acknowledge -> 200
      const applyRes = await app.inject({
        method: "POST",
        url: `/meta/models/${model.id}/apply`,
        headers: AUTH_HEADER,
        payload: {
          desiredSpec,
          planHash: plan.planHash,
          acknowledge: "needs_confirmation",
        },
      });
      expect(applyRes.statusCode).toBe(200);
      const applied = applyRes.json<{
        model: ModelWithFieldsDto;
        changeLog: { revisionTo: number };
      }>();
      expect(applied.model.revision).toBe(2);
      expect(applied.changeLog.revisionTo).toBe(2);

      // Verify clean
      const verifyRes = await app.inject({
        method: "GET",
        url: `/meta/models/${model.id}/verify`,
        headers: AUTH_HEADER,
      });
      expect(verifyRes.statusCode).toBe(200);
      expect(verifyRes.json<ModelVerificationReport>().clean).toBe(true);

      // Change log has both rev 0->1 and rev 1->2
      const changesRes = await app.inject({
        method: "GET",
        url: `/meta/models/${model.id}/changes`,
        headers: AUTH_HEADER,
      });
      expect(changesRes.statusCode).toBe(200);
      expect(changesRes.json<unknown[]>()).toHaveLength(2);

      // Unsupported conversion -> 400 UNSUPPORTED_CONVERSION
      const unsupportedSpec = {
        apiName: "employee",
        label: "Employee",
        fields: [
          {
            id: badgeField.id,
            apiName: "badge",
            label: "Badge",
            type: "many_to_one",
            config: { targetModelId: model.id },
          },
        ],
      };
      const unsupPlanRes = await app.inject({
        method: "POST",
        url: `/meta/models/${model.id}/plan`,
        headers: AUTH_HEADER,
        payload: unsupportedSpec,
      });
      const unsupPlan = unsupPlanRes.json<{ planHash: string }>();
      const unsupApplyRes = await app.inject({
        method: "POST",
        url: `/meta/models/${model.id}/apply`,
        headers: AUTH_HEADER,
        payload: { desiredSpec: unsupportedSpec, planHash: unsupPlan.planHash },
      });
      expect(unsupApplyRes.statusCode).toBe(400);
      expect(unsupApplyRes.json()).toMatchObject({ error: { code: "UNSUPPORTED_CONVERSION" } });

      // Rename app
      const renameRes = await app.inject({
        method: "POST",
        url: `/meta/apps/${createdApp.id}/rename`,
        headers: AUTH_HEADER,
        payload: { apiName: "people", label: "People" },
      });
      expect(renameRes.statusCode).toBe(200);
      expect(renameRes.json<AppDto>().apiName).toBe("people");
    } finally {
      await app.close();
    }
  });
});
