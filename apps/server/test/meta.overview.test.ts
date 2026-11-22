import type {
  AppDto,
  ChangeLogEntryDto,
  MetaOverviewResponseDto,
  ModelWithFieldsDto,
} from "@erp/shared";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Kysely, PostgresDialect } from "kysely";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createDb, type Database, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";

const DEV_TOKEN = "test-admin-token";
const ADMIN_AUTH = { authorization: `Bearer ${DEV_TOKEN}` };
const READER_TOKEN = "test-reader-token";
const READER_AUTH = { authorization: `Bearer ${READER_TOKEN}` };

describe("M4.4a Builder Backend Overview & DTOs (B01–B04)", () => {
  let container: StartedPostgreSqlContainer;
  let db: DbClient;
  let connectionUri: string;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17-alpine").start();
    connectionUri = container.getConnectionUri();
    db = createDb(connectionUri);
    await runMigrations(db);
  }, 60_000);

  afterAll(async () => {
    await db?.destroy();
    await container?.stop();
  });

  it("B01: GET /meta/overview returns 401 without session and 403 for non-admins", async () => {
    const app = await buildApp({
      db,
      logLevel: "silent",
      devApiToken: DEV_TOKEN,
      devUsers: [
        { token: DEV_TOKEN, id: "dev-admin", displayName: "Dev Admin", roles: ["admin"] },
        { token: READER_TOKEN, id: "dev-reader", displayName: "Dev Reader", roles: ["reader"] },
      ],
    });
    try {
      const unauthRes = await app.inject({ method: "GET", url: "/meta/overview" });
      expect(unauthRes.statusCode).toBe(401);
      expect(unauthRes.json()).toMatchObject({ error: { code: "UNAUTHORIZED" } });

      const forbiddenRes = await app.inject({
        method: "GET",
        url: "/meta/overview",
        headers: READER_AUTH,
      });
      expect(forbiddenRes.statusCode).toBe(403);
      expect(forbiddenRes.json()).toMatchObject({ error: { code: "PERMISSION_DENIED" } });
    } finally {
      await app.close();
    }
  });

  it("B02: GET /meta/overview returns active apps and models with active-only fieldCount and excludes archived models", async () => {
    const app = await buildApp({ db, logLevel: "silent", devApiToken: DEV_TOKEN });
    try {
      const appRes = await app.inject({
        method: "POST",
        url: "/meta/apps",
        headers: ADMIN_AUTH,
        payload: { apiName: "b02_crm", label: "B02 CRM" },
      });
      expect(appRes.statusCode).toBe(201);
      const createdApp = appRes.json() as AppDto;

      // Active model with 2 fields, then 1 archived via plan/apply -> active fieldCount = 1
      const activeModelRes = await app.inject({
        method: "POST",
        url: `/meta/apps/${createdApp.id}/models`,
        headers: ADMIN_AUTH,
        payload: {
          apiName: "contact",
          label: "Contact",
          scope: "company",
          fields: [
            { apiName: "name", label: "Name", type: "text", required: true },
            { apiName: "temp_note", label: "Temp Note", type: "text", required: false },
          ],
        },
      });
      expect(activeModelRes.statusCode).toBe(201);
      const activeModel = activeModelRes.json() as ModelWithFieldsDto;

      const dropSpec = {
        apiName: activeModel.apiName,
        label: activeModel.label,
        scope: activeModel.scope,
        fields: activeModel.fields
          .filter((f) => f.apiName !== "temp_note")
          .map((f) => ({
            id: f.id,
            apiName: f.apiName,
            label: f.label,
            type: f.type,
            required: f.required,
            unique: f.unique,
            config: f.config,
          })),
      };
      const planDropRes = await app.inject({
        method: "POST",
        url: `/meta/models/${activeModel.id}/plan`,
        headers: ADMIN_AUTH,
        payload: dropSpec,
      });
      expect(planDropRes.statusCode).toBe(200);
      const planDrop = planDropRes.json() as { planHash: string };
      const applyDropRes = await app.inject({
        method: "POST",
        url: `/meta/models/${activeModel.id}/apply`,
        headers: ADMIN_AUTH,
        payload: {
          desiredSpec: dropSpec,
          planHash: planDrop.planHash,
          acknowledge: "destructive",
        },
      });
      expect(applyDropRes.statusCode).toBe(200);

      // Archived model should not appear in overview
      const archivedModelRes = await app.inject({
        method: "POST",
        url: `/meta/apps/${createdApp.id}/models`,
        headers: ADMIN_AUTH,
        payload: {
          apiName: "obsolete",
          label: "Obsolete",
          scope: "shared",
          fields: [{ apiName: "code", label: "Code", type: "text", required: true }],
        },
      });
      expect(archivedModelRes.statusCode).toBe(201);
      const archivedModel = archivedModelRes.json() as ModelWithFieldsDto;
      const planArchiveRes = await app.inject({
        method: "POST",
        url: `/meta/models/${archivedModel.id}/plan`,
        headers: ADMIN_AUTH,
        payload: { archive: true },
      });
      expect(planArchiveRes.statusCode).toBe(200);
      const archivePlan = planArchiveRes.json() as { planHash: string };
      const applyArchiveRes = await app.inject({
        method: "POST",
        url: `/meta/models/${archivedModel.id}/apply`,
        headers: ADMIN_AUTH,
        payload: {
          desiredSpec: { archive: true },
          planHash: archivePlan.planHash,
          acknowledge: "destructive",
        },
      });
      expect(applyArchiveRes.statusCode).toBe(200);

      const overviewRes = await app.inject({
        method: "GET",
        url: "/meta/overview",
        headers: ADMIN_AUTH,
      });
      expect(overviewRes.statusCode).toBe(200);
      const overview = overviewRes.json() as MetaOverviewResponseDto;
      const crmOverview = overview.apps.find((a) => a.apiName === "b02_crm");
      expect(crmOverview).toBeDefined();
      expect(crmOverview?.models).toHaveLength(1);
      expect(crmOverview?.models[0]).toMatchObject({
        id: activeModel.id,
        apiName: "contact",
        label: "Contact",
        scope: "company",
        revision: 2,
        fieldCount: 1,
      });
    } finally {
      await app.close();
    }
  });

  it("B03: GET /meta/overview executes at most 3 queries with 1 app and with 20 apps", async () => {
    let queryCount = 0;
    const pool = new Pool({ connectionString: connectionUri });
    const countingDb = new Kysely<Database>({
      dialect: new PostgresDialect({ pool }),
      log(event) {
        if (event.level === "query") {
          queryCount += 1;
        }
      },
    });

    const app = await buildApp({ db: countingDb, logLevel: "silent", devApiToken: DEV_TOKEN });
    try {
      // Measure with 1+ existing app(s)
      queryCount = 0;
      const res1 = await app.inject({ method: "GET", url: "/meta/overview", headers: ADMIN_AUTH });
      expect(res1.statusCode).toBe(200);
      // Auth check + at most 2 overview queries -> <= 3 queries total
      expect(queryCount).toBeLessThanOrEqual(3);

      // Seed 20 more apps with models
      for (let i = 1; i <= 20; i += 1) {
        const aRes = await app.inject({
          method: "POST",
          url: "/meta/apps",
          headers: ADMIN_AUTH,
          payload: { apiName: `b03_app_${i}`, label: `B03 App ${i}` },
        });
        expect(aRes.statusCode).toBe(201);
        const aDto = aRes.json() as AppDto;
        const mRes = await app.inject({
          method: "POST",
          url: `/meta/apps/${aDto.id}/models`,
          headers: ADMIN_AUTH,
          payload: {
            apiName: `item_${i}`,
            label: `Item ${i}`,
            scope: "company",
            fields: [{ apiName: "name", label: "Name", type: "text", required: true }],
          },
        });
        expect(mRes.statusCode).toBe(201);
      }

      queryCount = 0;
      const res20 = await app.inject({ method: "GET", url: "/meta/overview", headers: ADMIN_AUTH });
      expect(res20.statusCode).toBe(200);
      const body20 = res20.json() as MetaOverviewResponseDto;
      expect(body20.apps.length).toBeGreaterThanOrEqual(20);
      expect(queryCount).toBeLessThanOrEqual(3);
    } finally {
      await app.close();
      await countingDb.destroy();
    }
  });

  it("B04: GET /meta/models/:id and /changes return enriched relation targets and change-log summary/actor fields", async () => {
    const app = await buildApp({ db, logLevel: "silent", devApiToken: DEV_TOKEN });
    try {
      const aRes = await app.inject({
        method: "POST",
        url: "/meta/apps",
        headers: ADMIN_AUTH,
        payload: { apiName: "b04_inv", label: "B04 Inventory" },
      });
      expect(aRes.statusCode).toBe(201);
      const invApp = aRes.json() as AppDto;

      const catRes = await app.inject({
        method: "POST",
        url: `/meta/apps/${invApp.id}/models`,
        headers: ADMIN_AUTH,
        payload: {
          apiName: "category",
          label: "Category",
          scope: "shared",
          fields: [{ apiName: "name", label: "Name", type: "text", required: true }],
        },
      });
      expect(catRes.statusCode).toBe(201);
      const catModel = catRes.json() as ModelWithFieldsDto;

      const prodRes = await app.inject({
        method: "POST",
        url: `/meta/apps/${invApp.id}/models`,
        headers: ADMIN_AUTH,
        payload: {
          apiName: "product",
          label: "Product",
          scope: "company",
          fields: [
            { apiName: "title", label: "Title", type: "text", required: true },
            {
              apiName: "category_id",
              label: "Category",
              type: "many_to_one",
              config: { targetModelId: catModel.id, onDelete: "restrict" },
            },
          ],
        },
      });
      expect(prodRes.statusCode).toBe(201);
      const prodModel = prodRes.json() as ModelWithFieldsDto;

      const detailRes = await app.inject({
        method: "GET",
        url: `/meta/models/${prodModel.id}`,
        headers: ADMIN_AUTH,
      });
      expect(detailRes.statusCode).toBe(200);
      const detail = detailRes.json() as ModelWithFieldsDto;
      const relField = detail.fields.find((f) => f.apiName === "category_id");
      expect(relField?.relation).toMatchObject({
        targetModelId: catModel.id,
        targetModelApiName: "category",
        targetModelLabel: "Category",
        targetAppApiName: "b04_inv",
        onDelete: "restrict",
      });

      const changesRes = await app.inject({
        method: "GET",
        url: `/meta/models/${prodModel.id}/changes`,
        headers: ADMIN_AUTH,
      });
      expect(changesRes.statusCode).toBe(200);
      const changes = changesRes.json() as ChangeLogEntryDto[];
      expect(changes.length).toBeGreaterThanOrEqual(1);
      expect(changes[0]).toMatchObject({
        revisionFrom: 0,
        revisionTo: 1,
        highestClass: "safe",
        appliedBy: "dev-admin",
      });
      expect(typeof changes[0]?.summary).toBe("string");
      expect(changes[0]?.summary.length).toBeGreaterThan(0);

      // Archived target model cannot be referenced when creating a new model
      const goneRes = await app.inject({
        method: "POST",
        url: `/meta/apps/${invApp.id}/models`,
        headers: ADMIN_AUTH,
        payload: {
          apiName: "temp_target",
          label: "Temp Target",
          scope: "shared",
          fields: [{ apiName: "name", label: "Name", type: "text", required: true }],
        },
      });
      expect(goneRes.statusCode).toBe(201);
      const goneTarget = goneRes.json() as ModelWithFieldsDto;
      const archivePlan = (
        await app.inject({
          method: "POST",
          url: `/meta/models/${goneTarget.id}/plan`,
          headers: ADMIN_AUTH,
          payload: { archive: true },
        })
      ).json() as { planHash: string };
      await app.inject({
        method: "POST",
        url: `/meta/models/${goneTarget.id}/apply`,
        headers: ADMIN_AUTH,
        payload: {
          desiredSpec: { archive: true },
          planHash: archivePlan.planHash,
          acknowledge: "destructive",
        },
      });

      const refArchivedRes = await app.inject({
        method: "POST",
        url: `/meta/apps/${invApp.id}/models`,
        headers: ADMIN_AUTH,
        payload: {
          apiName: "broken_child",
          label: "Broken Child",
          scope: "company",
          fields: [
            {
              apiName: "gone_id",
              label: "Gone",
              type: "many_to_one",
              config: { targetModelId: goneTarget.id, onDelete: "restrict" },
            },
          ],
        },
      });
      expect(refArchivedRes.statusCode).toBe(400);
      expect(refArchivedRes.json()).toMatchObject({
        error: { code: "RELATION_TARGET_NOT_FOUND" },
      });
    } finally {
      await app.close();
    }
  });
});
