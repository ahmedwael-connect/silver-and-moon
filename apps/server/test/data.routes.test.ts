import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";

describe("HTTP Data API routes (integration)", () => {
  let container: StartedPostgreSqlContainer;
  let db: DbClient;
  let app: FastifyInstance;

  const ADMIN = { authorization: "Bearer admin-token" };
  const READER = { authorization: "Bearer reader-token" };
  const WRITER = { authorization: "Bearer writer-token" };
  const NOBODY = { authorization: "Bearer nobody-token" };

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17-alpine").start();
    db = createDb(container.getConnectionUri());
    await runMigrations(db);
    app = await buildApp({
      db,
      devApiToken: "admin-token",
      devUsers: [
        { token: "reader-token", id: "u-reader", roles: ["reader"] },
        { token: "writer-token", id: "u-writer", roles: ["writer"] },
        { token: "nobody-token", id: "u-nobody", roles: ["guest"] },
      ],
      logLevel: "silent",
    });
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await db?.destroy();
    await container?.stop();
  });

  it("creates models via HTTP /meta, performs CRUD + filter + expand, and enforces D21/D23/D26/D34", async () => {
    const appRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: ADMIN,
      payload: { apiName: "erp", label: "ERP" },
    });
    expect(appRes.statusCode).toBe(201);
    const appId = (appRes.json() as { id: string }).id;

    const catRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: ADMIN,
      payload: {
        scope: "shared",
        apiName: "category",
        label: "Category",
        fields: [{ apiName: "name", label: "Name", type: "text", required: true }],
      },
    });
    expect(catRes.statusCode).toBe(201);
    const catId = (catRes.json() as { id: string }).id;

    const prodRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: ADMIN,
      payload: {
        scope: "shared",
        apiName: "product",
        label: "Product",
        fields: [
          { apiName: "sku", label: "SKU", type: "text", required: true, unique: true },
          {
            apiName: "category",
            label: "Category",
            type: "many_to_one",
            config: { targetModelId: catId, onDelete: "restrict" },
          },
        ],
      },
    });
    expect(prodRes.statusCode).toBe(201);
    const prodBody = prodRes.json() as {
      id: string;
      fields: Array<{ id: string; apiName: string }>;
    };

    // D26: no token -> 401
    expect((await app.inject({ method: "GET", url: "/data/erp/product" })).statusCode).toBe(401);

    // D23: unknown app/model -> 404 MODEL_NOT_FOUND
    const missingModel = await app.inject({
      method: "GET",
      url: "/data/erp/missing",
      headers: ADMIN,
    });
    expect(missingModel.statusCode).toBe(404);
    expect(missingModel.json()).toMatchObject({ error: { code: "MODEL_NOT_FOUND" } });

    // Create category & product as admin
    const c1 = await app.inject({
      method: "POST",
      url: "/data/erp/category",
      headers: ADMIN,
      payload: { name: "Hardware" },
    });
    expect(c1.statusCode).toBe(201);
    const c1Id = (c1.json() as { data: { id: string } }).data.id;

    const p1 = await app.inject({
      method: "POST",
      url: "/data/erp/product",
      headers: ADMIN,
      payload: { sku: "HW-1", category: c1Id },
    });
    expect(p1.statusCode).toBe(201);
    const p1Id = (p1.json() as { data: { id: string } }).data.id;

    // List with expand
    const listRes = await app.inject({
      method: "GET",
      url: "/data/erp/product?expand=category",
      headers: ADMIN,
    });
    expect(listRes.statusCode).toBe(200);
    expect(
      (listRes.json() as { data: Array<{ category: { name: string } }> }).data[0]?.category.name,
    ).toBe("Hardware");

    // D34: reader has read on product, NOT on category -> expand=category gives 403
    await app.inject({
      method: "PUT",
      url: "/meta/permissions",
      headers: ADMIN,
      payload: {
        role: "reader",
        modelId: prodBody.id,
        canRead: true,
        canCreate: false,
        canUpdate: false,
        canDelete: false,
      },
    });
    const rPlain = await app.inject({
      method: "GET",
      url: "/data/erp/product",
      headers: READER,
    });
    expect(rPlain.statusCode).toBe(200);

    const rExpandDenied = await app.inject({
      method: "GET",
      url: "/data/erp/product?expand=category",
      headers: READER,
    });
    expect(rExpandDenied.statusCode).toBe(403);

    // Nobody gets 403 on all data routes
    expect(
      (await app.inject({ method: "GET", url: "/data/erp/product", headers: NOBODY })).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/data/erp/product",
          headers: WRITER,
          payload: { sku: "X" },
        })
      ).statusCode,
    ).toBe(403);

    // D21: Rename field sku -> code via M2 HTTP plan/apply, then immediate effect
    const skuId = prodBody.fields.find((f) => f.apiName === "sku")?.id;
    const catFieldId = prodBody.fields.find((f) => f.apiName === "category")?.id;
    const renameSpec = {
      apiName: "product",
      label: "Product",
      fields: [
        { id: skuId, apiName: "code", label: "Code", type: "text", required: true, unique: true },
        {
          id: catFieldId,
          apiName: "category",
          label: "Category",
          type: "many_to_one",
          config: { targetModelId: catId, onDelete: "restrict" },
        },
      ],
    };
    const planRes = await app.inject({
      method: "POST",
      url: `/meta/models/${prodBody.id}/plan`,
      headers: ADMIN,
      payload: renameSpec,
    });
    expect(planRes.statusCode).toBe(200);
    const planHash = (planRes.json() as { planHash: string }).planHash;

    const applyRes = await app.inject({
      method: "POST",
      url: `/meta/models/${prodBody.id}/apply`,
      headers: ADMIN,
      payload: { desiredSpec: renameSpec, planHash },
    });
    expect(applyRes.statusCode).toBe(200);

    const afterRename = await app.inject({
      method: "GET",
      url: `/data/erp/product/${p1Id}`,
      headers: ADMIN,
    });
    expect(afterRename.statusCode).toBe(200);
    expect((afterRename.json() as { data: Record<string, unknown> }).data.code).toBe("HW-1");

    const oldNameWrite = await app.inject({
      method: "POST",
      url: "/data/erp/product",
      headers: ADMIN,
      payload: { sku: "HW-2" },
    });
    expect(oldNameWrite.statusCode).toBe(400);
  });
});
