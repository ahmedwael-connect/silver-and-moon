import { CatalogResponseSchema, ModelWithFieldsDtoSchema } from "@erp/shared";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { UserService } from "../src/auth/users.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { applyModelChange } from "../src/metadata/rebuild/executor.js";
import { planModelChange } from "../src/metadata/rebuild/planner.js";
import { MetadataService } from "../src/metadata/service.js";
import { verifyModel } from "../src/metadata/verify.js";

describe("M4.4c Model Settings Gate (Y01–Y08)", () => {
  let container: StartedPostgreSqlContainer;
  let db: DbClient;
  let app: FastifyInstance;
  let meta: MetadataService;
  let users: UserService;

  let adminToken: string;
  let readerToken: string;

  let appId: string;
  let productId: string;
  let otherModelId: string;

  let skuFieldId: string;
  let nameFieldId: string;
  let priceFieldId: string;
  let qtyFieldId: string;
  let archivedFieldId: string;
  let otherTextFieldId: string;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17-alpine").start();
    db = createDb(container.getConnectionUri());
    await runMigrations(db);

    meta = new MetadataService(db);
    users = new UserService(db, 1024);

    await users.createUser({
      email: "settings-admin@example.com",
      displayName: "Settings Admin",
      password: "admin-password-1234",
      roles: ["admin"],
    });
    await users.createUser({
      email: "settings-reader@example.com",
      displayName: "Settings Reader",
      password: "reader-password-1234",
      roles: ["reader"],
    });

    app = await buildApp({
      db,
      enableDevAuth: false,
      scryptN: 1024,
      logLevel: "silent",
    });

    const login = async (email: string, password: string): Promise<string> => {
      const res = await app.inject({
        method: "POST",
        url: "/auth/login",
        payload: { email, password },
      });
      return res.json().token as string;
    };

    adminToken = await login("settings-admin@example.com", "admin-password-1234");
    readerToken = await login("settings-reader@example.com", "reader-password-1234");

    const createdApp = await meta.createApp({ apiName: "shop", label: "Shop" });
    appId = createdApp.id;

    // Seed product with 14 active fields + 1 archived field so we can test >12 columns and archived validation
    const product = await meta.createModel(appId, {
      apiName: "product",
      label: "Product",
      scope: "company",
      fields: [
        { apiName: "name", label: "Name", type: "text", required: true },
        { apiName: "sku", label: "SKU", type: "text", required: true, unique: true },
        {
          apiName: "price",
          label: "Price",
          type: "decimal",
          config: { precision: 10, scale: 2 },
        },
        { apiName: "qty", label: "Quantity", type: "number" },
        { apiName: "active", label: "Active", type: "boolean" },
        { apiName: "legacy_field", label: "Legacy", type: "text" },
        ...Array.from({ length: 10 }, (_, idx) => ({
          apiName: `extra_${idx + 1}`,
          label: `Extra ${idx + 1}`,
          type: "text" as const,
        })),
      ],
    });
    productId = product.id;
    nameFieldId = product.fields.find((f) => f.apiName === "name")?.id ?? "";
    skuFieldId = product.fields.find((f) => f.apiName === "sku")?.id ?? "";
    priceFieldId = product.fields.find((f) => f.apiName === "price")?.id ?? "";
    qtyFieldId = product.fields.find((f) => f.apiName === "qty")?.id ?? "";
    archivedFieldId = product.fields.find((f) => f.apiName === "legacy_field")?.id ?? "";

    // Archive legacy_field
    const dropSpec = {
      apiName: product.apiName,
      label: product.label,
      fields: product.fields
        .filter((f) => f.apiName !== "legacy_field")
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
    const dropPlan = await planModelChange(db, productId, dropSpec);
    await applyModelChange(db, productId, dropSpec, dropPlan.planHash, "destructive");

    const other = await meta.createModel(appId, {
      apiName: "brand",
      label: "Brand",
      scope: "shared",
      fields: [{ apiName: "title", label: "Title", type: "text", required: true }],
    });
    otherModelId = other.id;
    otherTextFieldId = other.fields[0]?.id ?? "";
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await db?.destroy();
    await container?.stop();
  });

  it("Y01: stores valid settings, bumps revision, logs metadata_only entry without physical names, and includes settings in GET model", async () => {
    const before = await meta.getModel(productId);
    const res = await app.inject({
      method: "PUT",
      url: `/meta/models/${productId}/settings`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        baseRevision: before.revision,
        displayFieldId: skuFieldId,
        defaultColumnIds: [skuFieldId, priceFieldId, nameFieldId],
      },
    });

    expect(res.statusCode).toBe(200);
    const updated = ModelWithFieldsDtoSchema.parse(res.json());
    expect(updated.revision).toBe(before.revision + 1);
    expect(updated.settings).toEqual({
      displayFieldId: skuFieldId,
      defaultColumnIds: [skuFieldId, priceFieldId, nameFieldId],
    });

    // GET /meta/models/:id includes settings
    const getRes = await app.inject({
      method: "GET",
      url: `/meta/models/${productId}`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(getRes.statusCode).toBe(200);
    const fetched = ModelWithFieldsDtoSchema.parse(getRes.json());
    expect(fetched.settings).toEqual({
      displayFieldId: skuFieldId,
      defaultColumnIds: [skuFieldId, priceFieldId, nameFieldId],
    });

    // Change log entry is metadata_only with plain summary (no physical names or IDs)
    const changesRes = await app.inject({
      method: "GET",
      url: `/meta/models/${productId}/changes`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(changesRes.statusCode).toBe(200);
    const logs = changesRes.json() as Array<{
      revisionFrom: number;
      revisionTo: number;
      highestClass: string;
      summary: string;
    }>;
    const latest = logs[0];
    expect(latest).toBeDefined();
    expect(latest?.revisionFrom).toBe(before.revision);
    expect(latest?.revisionTo).toBe(before.revision + 1);
    expect(latest?.highestClass).toBe("metadata_only");
    expect(latest?.summary).toContain("Update model settings");
    expect(latest?.summary).not.toMatch(/\b[amfz]_[0-9a-f]{16}\b/);
    expect(latest?.summary).not.toContain(skuFieldId);

    // /catalog exposes displayField and defaultColumns as API names
    const catRes = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(catRes.statusCode).toBe(200);
    const parsedCat = CatalogResponseSchema.parse(catRes.json());
    const prodCat = parsedCat.apps
      .find((a) => a.apiName === "shop")
      ?.models.find((m) => m.apiName === "product");
    expect(prodCat?.displayField).toBe("sku");
    expect(prodCat?.defaultColumns).toEqual(["sku", "price", "name"]);
    expect(catRes.body).not.toContain(skuFieldId);
  });

  it("Y02: rejects non-text, archived, cross-model displayFieldId and unknown, duplicate, >12, empty, system defaultColumnIds with 400 SETTINGS_INVALID", async () => {
    const before = await meta.getModel(productId);
    const activeIds = before.fields.map((f) => f.id);
    expect(activeIds.length).toBeGreaterThanOrEqual(13);

    const invalidPayloads: Array<{
      label: string;
      payload: Record<string, unknown>;
      expectedField?: string;
    }> = [
      {
        label: "non-text displayFieldId (decimal)",
        payload: {
          baseRevision: before.revision,
          displayFieldId: priceFieldId,
          defaultColumnIds: null,
        },
        expectedField: "displayFieldId",
      },
      {
        label: "non-text displayFieldId (number)",
        payload: {
          baseRevision: before.revision,
          displayFieldId: qtyFieldId,
          defaultColumnIds: null,
        },
        expectedField: "displayFieldId",
      },
      {
        label: "archived displayFieldId",
        payload: {
          baseRevision: before.revision,
          displayFieldId: archivedFieldId,
          defaultColumnIds: null,
        },
        expectedField: "displayFieldId",
      },
      {
        label: "other model displayFieldId",
        payload: {
          baseRevision: before.revision,
          displayFieldId: otherTextFieldId,
          defaultColumnIds: null,
        },
        expectedField: "displayFieldId",
      },
      {
        label: "unknown defaultColumnIds",
        payload: {
          baseRevision: before.revision,
          displayFieldId: null,
          defaultColumnIds: [skuFieldId, "nonexistent_id"],
        },
        expectedField: "defaultColumnIds",
      },
      {
        label: "duplicate defaultColumnIds",
        payload: {
          baseRevision: before.revision,
          displayFieldId: null,
          defaultColumnIds: [skuFieldId, skuFieldId],
        },
        expectedField: "defaultColumnIds",
      },
      {
        label: "more than 12 defaultColumnIds",
        payload: {
          baseRevision: before.revision,
          displayFieldId: null,
          defaultColumnIds: activeIds.slice(0, 13),
        },
        expectedField: "defaultColumnIds",
      },
      {
        label: "empty defaultColumnIds array",
        payload: {
          baseRevision: before.revision,
          displayFieldId: null,
          defaultColumnIds: [],
        },
        expectedField: "defaultColumnIds",
      },
      {
        label: "system column name in defaultColumnIds",
        payload: {
          baseRevision: before.revision,
          displayFieldId: null,
          defaultColumnIds: [skuFieldId, "createdAt"],
        },
        expectedField: "defaultColumnIds",
      },
      {
        label: "unknown setting key",
        payload: {
          baseRevision: before.revision,
          displayFieldId: null,
          defaultColumnIds: null,
          extraUnknownKey: true,
        },
      },
    ];

    for (const tc of invalidPayloads) {
      const res = await app.inject({
        method: "PUT",
        url: `/meta/models/${productId}/settings`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: tc.payload,
      });
      expect(res.statusCode, tc.label).toBe(400);
      const body = res.json() as {
        error: { code: string; details?: Array<{ field?: string; code: string; message: string }> };
      };
      expect(body.error.code, tc.label).toBe("SETTINGS_INVALID");
      expect(body.error.details?.length ?? 0, tc.label).toBeGreaterThan(0);
      if (tc.expectedField) {
        expect(body.error.details?.[0]?.field, tc.label).toBe(tc.expectedField);
      }
    }

    // Nothing changed
    const after = await meta.getModel(productId);
    expect(after.revision).toBe(before.revision);
    expect(after.settings).toEqual(before.settings);
    void otherModelId;
  });

  it("Y03: returns 409 PLAN_STALE when baseRevision is stale and leaves settings unchanged", async () => {
    const before = await meta.getModel(productId);
    const res = await app.inject({
      method: "PUT",
      url: `/meta/models/${productId}/settings`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        baseRevision: before.revision - 1,
        displayFieldId: nameFieldId,
        defaultColumnIds: [nameFieldId],
      },
    });

    expect(res.statusCode).toBe(409);
    const body = res.json() as { error: { code: string } };
    expect(body.error.code).toBe("PLAN_STALE");

    const after = await meta.getModel(productId);
    expect(after.revision).toBe(before.revision);
    expect(after.settings).toEqual(before.settings);
  });

  it("Y04: returns 401 without session/token and 403 for non-admin user", async () => {
    const current = await meta.getModel(productId);

    const unauthRes = await app.inject({
      method: "PUT",
      url: `/meta/models/${productId}/settings`,
      payload: {
        baseRevision: current.revision,
        displayFieldId: nameFieldId,
        defaultColumnIds: null,
      },
    });
    expect(unauthRes.statusCode).toBe(401);

    const nonAdminRes = await app.inject({
      method: "PUT",
      url: `/meta/models/${productId}/settings`,
      headers: { authorization: `Bearer ${readerToken}` },
      payload: {
        baseRevision: current.revision,
        displayFieldId: nameFieldId,
        defaultColumnIds: null,
      },
    });
    expect(nonAdminRes.statusCode).toBe(403);
  });

  it("Y05: renaming a referenced field keeps settings valid and updates catalog API names immediately", async () => {
    const before = await meta.getModel(productId);
    const spec = {
      apiName: before.apiName,
      label: before.label,
      fields: before.fields.map((f) => ({
        id: f.id,
        apiName: f.id === skuFieldId ? "item_sku" : f.apiName,
        label: f.id === skuFieldId ? "Item SKU" : f.label,
        type: f.type,
        required: f.required,
        unique: f.unique,
        config: f.config,
      })),
    };
    const plan = await planModelChange(db, productId, spec);
    expect(plan.steps.some((s) => s.op === "clear_setting")).toBe(false);
    await applyModelChange(db, productId, spec, plan.planHash);

    const catRes = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(catRes.statusCode).toBe(200);
    const parsed = CatalogResponseSchema.parse(catRes.json());
    const prod = parsed.apps
      .find((a) => a.apiName === "shop")
      ?.models.find((m) => m.apiName === "product");
    expect(prod?.displayField).toBe("item_sku");
    expect(prod?.defaultColumns).toEqual(["item_sku", "price", "name"]);
  });

  it("Y06: archiving a referenced field emits clear_setting step, cleans settings in same transaction, and passes drift verifier", async () => {
    // First test converting a setting with only 1 column so removing it leaves defaultColumnIds undefined/null
    const current = await meta.getModel(productId);
    const setRes = await app.inject({
      method: "PUT",
      url: `/meta/models/${productId}/settings`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        baseRevision: current.revision,
        displayFieldId: skuFieldId,
        defaultColumnIds: [skuFieldId],
      },
    });
    expect(setRes.statusCode).toBe(200);

    const beforeArchive = await meta.getModel(productId);
    const removeSpec = {
      apiName: beforeArchive.apiName,
      label: beforeArchive.label,
      fields: beforeArchive.fields
        .filter((f) => f.id !== skuFieldId)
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
    const plan = await planModelChange(db, productId, removeSpec);
    const clearSteps = plan.steps.filter((s) => s.op === "clear_setting");
    expect(clearSteps.length).toBe(2);
    expect(clearSteps.every((s) => s.class === "metadata_only")).toBe(true);
    expect(clearSteps[0]?.description).toContain("cleared");

    const applied = await applyModelChange(db, productId, removeSpec, plan.planHash, "destructive");
    expect(applied.model.revision).toBe(beforeArchive.revision + 1);
    expect(applied.model.settings).toEqual({});

    // Only one change-log entry created for this revision bump
    const changesRes = await app.inject({
      method: "GET",
      url: `/meta/models/${productId}/changes`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    const logs = changesRes.json() as Array<{ revisionTo: number }>;
    expect(logs.filter((l) => l.revisionTo === applied.model.revision)).toHaveLength(1);

    // Verifier is clean and also catches manually injected dangling IDs
    const cleanReport = await verifyModel(db, productId);
    expect(cleanReport.clean).toBe(true);

    await db
      .updateTable("_sys_models")
      .set({ settings: { displayFieldId: "dangling_id" } })
      .where("id", "=", productId)
      .execute();
    const dirtyReport = await verifyModel(db, productId);
    expect(dirtyReport.clean).toBe(false);
    expect(dirtyReport.discrepancies.some((d) => d.kind === "invalid_setting_reference")).toBe(
      true,
    );

    // Restore clean empty settings for subsequent tests
    await sql`UPDATE _sys_models SET settings = '{}'::jsonb WHERE id = ${productId}`.execute(db);
  });

  it("Y07: converting display field away from text emits clear_setting step for displayFieldId only while keeping defaultColumnIds", async () => {
    // Seed a text field whose value can convert to number cleanly (model has 0 rows)
    const current = await meta.getModel(productId);
    const extra1 = current.fields.find((f) => f.apiName === "extra_1");
    expect(extra1).toBeDefined();
    const extra1Id = extra1?.id ?? "";

    const putRes = await app.inject({
      method: "PUT",
      url: `/meta/models/${productId}/settings`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        baseRevision: current.revision,
        displayFieldId: extra1Id,
        defaultColumnIds: [extra1Id, priceFieldId],
      },
    });
    expect(putRes.statusCode).toBe(200);

    const beforeConv = await meta.getModel(productId);
    const convSpec = {
      apiName: beforeConv.apiName,
      label: beforeConv.label,
      fields: beforeConv.fields.map((f) => ({
        id: f.id,
        apiName: f.apiName,
        label: f.label,
        type: f.id === extra1Id ? ("number" as const) : f.type,
        required: f.required,
        unique: f.unique,
        config: f.id === extra1Id ? {} : f.config,
      })),
    };
    const convPlan = await planModelChange(db, productId, convSpec);
    const clearSteps = convPlan.steps.filter((s) => s.op === "clear_setting");
    expect(clearSteps).toHaveLength(1);
    expect(clearSteps[0]?.class).toBe("metadata_only");
    expect(clearSteps[0]?.description).toContain("no longer a text field");

    const convApplied = await applyModelChange(
      db,
      productId,
      convSpec,
      convPlan.planHash,
      "needs_confirmation",
    );
    expect(convApplied.model.settings).toEqual({
      defaultColumnIds: [extra1Id, priceFieldId],
    });
    const report = await verifyModel(db, productId);
    expect(report.clean).toBe(true);
  });

  it("Y08: models without settings have identical plans/hashes, catalog returns null settings fields, and ETag is stable until changed", async () => {
    const before = await meta.getModel(otherModelId);
    expect(before.settings).toEqual({});

    const renameSpec = {
      apiName: before.apiName,
      label: "Brand Updated",
      fields: before.fields.map((f) => ({
        id: f.id,
        apiName: f.apiName,
        label: f.label,
        type: f.type,
        required: f.required,
        unique: f.unique,
        config: f.config,
      })),
    };
    const plan1 = await planModelChange(db, otherModelId, renameSpec);
    const plan2 = await planModelChange(db, otherModelId, renameSpec);
    expect(plan1.steps.some((s) => s.op === "clear_setting")).toBe(false);
    expect(plan1.planHash).toBe(plan2.planHash);

    const cat1 = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(cat1.statusCode).toBe(200);
    const parsedCat = CatalogResponseSchema.parse(cat1.json());
    const brandCat = parsedCat.apps
      .find((a) => a.apiName === "shop")
      ?.models.find((m) => m.apiName === "brand");
    expect(brandCat?.displayField).toBeNull();
    expect(brandCat?.defaultColumns).toBeNull();

    const etag1 = cat1.headers.etag as string;
    const cat304 = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: { authorization: `Bearer ${adminToken}`, "if-none-match": etag1 },
    });
    expect(cat304.statusCode).toBe(304);

    // Updating brand settings bumps ETag
    const putBrand = await app.inject({
      method: "PUT",
      url: `/meta/models/${otherModelId}/settings`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        baseRevision: before.revision,
        displayFieldId: otherTextFieldId,
        defaultColumnIds: [otherTextFieldId],
      },
    });
    expect(putBrand.statusCode).toBe(200);

    const catAfter = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: { authorization: `Bearer ${adminToken}`, "if-none-match": etag1 },
    });
    expect(catAfter.statusCode).toBe(200);
    expect(catAfter.headers.etag).not.toBe(etag1);
  });
});
