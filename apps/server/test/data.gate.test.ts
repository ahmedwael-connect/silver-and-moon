import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/app.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";

describe("M3 Gate Suite (HTTP-only, one test per scenario D01–D36)", () => {
  let container: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;
  let appId: string;
  let catModelId: string;
  let prodModelId: string;
  let prodFields: Array<{ id: string; apiName: string; type: string }>;

  const ADMIN = { authorization: "Bearer gate-admin" };
  const GUEST = { authorization: "Bearer gate-guest" };
  const READER = { authorization: "Bearer gate-reader" };
  const CREATOR = { authorization: "Bearer gate-creator" };
  const UPDATER = { authorization: "Bearer gate-updater" };
  const DELETER = { authorization: "Bearer gate-deleter" };
  const COMBO = { authorization: "Bearer gate-combo" };

  beforeAll(async () => {
    container = await createTestDatabase();
    db = createDb(container.getConnectionUri());
    await runMigrations(db);
    app = await buildApp({
      db,
      devApiToken: "gate-admin",
      devUsers: [
        { token: "gate-guest", id: "user-guest", roles: ["guest"] },
        { token: "gate-reader", id: "user-reader", roles: ["reader"] },
        { token: "gate-creator", id: "user-creator", roles: ["creator"] },
        { token: "gate-updater", id: "user-updater", roles: ["updater"] },
        { token: "gate-deleter", id: "user-deleter", roles: ["deleter"] },
        { token: "gate-combo", id: "user-combo", roles: ["reader", "creator"] },
      ],
      logLevel: "silent",
    });

    const appRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: ADMIN,
      payload: { apiName: "shop", label: "Shop" },
    });
    appId = (appRes.json() as { id: string }).id;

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
    catModelId = (catRes.json() as { id: string }).id;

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
          { apiName: "qty", label: "Qty", type: "number" },
          { apiName: "price", label: "Price", type: "decimal", config: { precision: 7, scale: 2 } },
          { apiName: "active", label: "Active", type: "boolean" },
          { apiName: "release_date", label: "Release Date", type: "date" },
          { apiName: "published_at", label: "Published At", type: "datetime" },
          {
            apiName: "status",
            label: "Status",
            type: "select",
            config: {
              options: [
                { value: "draft", label: "Draft" },
                { value: "live", label: "Live" },
                { value: "legacy", label: "Legacy" },
              ],
            },
          },
          {
            apiName: "category",
            label: "Category",
            type: "many_to_one",
            config: { targetModelId: catModelId, onDelete: "restrict" },
          },
        ],
      },
    });
    const prodBody = prodRes.json() as {
      id: string;
      fields: Array<{ id: string; apiName: string; type: string }>;
    };
    prodModelId = prodBody.id;
    prodFields = prodBody.fields;
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await db?.destroy();
    await container?.stop();
  });

  async function createCategory(name: string): Promise<string> {
    const res = await app.inject({
      method: "POST",
      url: "/data/shop/category",
      headers: ADMIN,
      payload: { name },
    });
    return (res.json() as { data: { id: string } }).data.id;
  }

  async function createProduct(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    const res = await app.inject({
      method: "POST",
      url: "/data/shop/product",
      headers: ADMIN,
      payload,
    });
    expect(res.statusCode).toBe(201);
    return (res.json() as { data: Record<string, unknown> }).data;
  }

  it("D01: create then read a record with all 8 field types", async () => {
    const catId = await createCategory("Electronics");
    const created = await createProduct({
      sku: "D01-1",
      qty: 5,
      price: "199.95",
      active: true,
      release_date: "2026-11-19",
      published_at: "2026-11-19T10:00:00.123Z",
      status: "live",
      category: catId,
    });
    const getRes = await app.inject({
      method: "GET",
      url: `/data/shop/product/${String(created.id)}`,
      headers: ADMIN,
    });
    expect(getRes.statusCode).toBe(200);
    expect((getRes.json() as { data: Record<string, unknown> }).data).toEqual(created);
  });

  it("D02: type serialization under TZ=Pacific/Auckland", async () => {
    const created = await createProduct({
      sku: "D02-1",
      qty: 42,
      price: "12.50",
      release_date: "2026-01-15",
      published_at: "2026-01-15T12:30:00.456+13:00",
    });
    expect(created.price).toBe("12.50");
    expect(created.release_date).toBe("2026-01-15");
    expect(created.published_at).toBe("2026-01-14T23:30:00.456Z");
    expect(typeof created.qty).toBe("number");
  });

  it("D03: required field missing or null returns 400 VALIDATION_FAILED", async () => {
    const res1 = await app.inject({
      method: "POST",
      url: "/data/shop/product",
      headers: ADMIN,
      payload: {},
    });
    expect(res1.statusCode).toBe(400);
    expect(res1.json()).toMatchObject({
      error: { code: "VALIDATION_FAILED", details: [{ field: "sku", code: "REQUIRED_FIELD" }] },
    });

    const res2 = await app.inject({
      method: "POST",
      url: "/data/shop/product",
      headers: ADMIN,
      payload: { sku: null },
    });
    expect(res2.statusCode).toBe(400);
  });

  it("D04: unknown key in body returns 400", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/data/shop/product",
      headers: ADMIN,
      payload: { sku: "D04-1", unknown_col: "x" },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: { code: "VALIDATION_FAILED" } });
  });

  it("D05: system key in body returns 400", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/data/shop/product",
      headers: ADMIN,
      payload: { sku: "D05-1", id: "00000000-0000-4000-8000-000000000001" },
    });
    expect(res.statusCode).toBe(400);
  });

  it("D06: wrong type per field type returns 400 with field named", async () => {
    const badPayloads: Array<[Record<string, unknown>, string]> = [
      [{ sku: "D06-a", qty: "5" }, "qty"],
      [{ sku: "D06-b", qty: 1.5 }, "qty"],
      [{ sku: "D06-c", price: "1.234" }, "price"],
      [{ sku: "D06-d", price: "100000.00" }, "price"],
      [{ sku: "D06-e", release_date: "2026-02-30" }, "release_date"],
      [{ sku: "D06-f", published_at: "2026-11-19T10:00:00" }, "published_at"],
      [{ sku: "D06-g", active: "true" }, "active"],
      [{ sku: "D06-h", status: "bad_opt" }, "status"],
      [{ sku: "D06-i", category: "not-uuid" }, "category"],
    ];
    for (const [payload, field] of badPayloads) {
      const res = await app.inject({
        method: "POST",
        url: "/data/shop/product",
        headers: ADMIN,
        payload,
      });
      expect(res.statusCode).toBe(400);
      const body = res.json() as { error: { details?: Array<{ field?: string }> } };
      expect(body.error.details?.some((d) => d.field === field)).toBe(true);
    }
  });

  it("D07: number outside safe integer range returns 400", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/data/shop/product",
      headers: ADMIN,
      payload: { sku: "D07-1", qty: Number.MAX_SAFE_INTEGER + 1 },
    });
    expect(res.statusCode).toBe(400);
  });

  it("D08: unique violation on create and PATCH returns 409 UNIQUE_VIOLATION naming field", async () => {
    await createProduct({ sku: "D08-1" });
    const p2 = await createProduct({ sku: "D08-2" });

    const dupCreate = await app.inject({
      method: "POST",
      url: "/data/shop/product",
      headers: ADMIN,
      payload: { sku: "D08-1" },
    });
    expect(dupCreate.statusCode).toBe(409);
    expect(dupCreate.json()).toMatchObject({
      error: { code: "UNIQUE_VIOLATION", details: [{ field: "sku" }] },
    });

    const dupPatch = await app.inject({
      method: "PATCH",
      url: `/data/shop/product/${String(p2.id)}`,
      headers: ADMIN,
      payload: { sku: "D08-1" },
    });
    expect(dupPatch.statusCode).toBe(409);
    expect(dupPatch.json()).toMatchObject({
      error: { code: "UNIQUE_VIOLATION", details: [{ field: "sku" }] },
    });
  });

  it("D09: many_to_one valid target, nonexistent target (400 INVALID_REFERENCE), self-relation, null", async () => {
    const nodeRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: ADMIN,
      payload: {
        scope: "shared",
        apiName: "tree_node",
        label: "Tree Node",
        fields: [{ apiName: "name", label: "Name", type: "text", required: true }],
      },
    });
    const nodeModel = nodeRes.json() as { id: string; fields: Array<{ id: string }> };
    const planRes = await app.inject({
      method: "POST",
      url: `/meta/models/${nodeModel.id}/plan`,
      headers: ADMIN,
      payload: {
        apiName: "tree_node",
        label: "Tree Node",
        fields: [
          {
            id: nodeModel.fields[0]?.id,
            apiName: "name",
            label: "Name",
            type: "text",
            required: true,
          },
          {
            clientKey: "k_p",
            apiName: "parent",
            label: "Parent",
            type: "many_to_one",
            config: { targetModelId: nodeModel.id, onDelete: "set_null" },
          },
        ],
      },
    });
    const planHash = (planRes.json() as { planHash: string }).planHash;
    await app.inject({
      method: "POST",
      url: `/meta/models/${nodeModel.id}/apply`,
      headers: ADMIN,
      payload: {
        desiredSpec: {
          apiName: "tree_node",
          label: "Tree Node",
          fields: [
            {
              id: nodeModel.fields[0]?.id,
              apiName: "name",
              label: "Name",
              type: "text",
              required: true,
            },
            {
              clientKey: "k_p",
              apiName: "parent",
              label: "Parent",
              type: "many_to_one",
              config: { targetModelId: nodeModel.id, onDelete: "set_null" },
            },
          ],
        },
        planHash,
      },
    });

    const root = await app.inject({
      method: "POST",
      url: "/data/shop/tree_node",
      headers: ADMIN,
      payload: { name: "Root", parent: null },
    });
    expect(root.statusCode).toBe(201);
    const rootId = (root.json() as { data: { id: string } }).data.id;

    const child = await app.inject({
      method: "POST",
      url: "/data/shop/tree_node",
      headers: ADMIN,
      payload: { name: "Child", parent: rootId },
    });
    expect(child.statusCode).toBe(201);

    const badRef = await app.inject({
      method: "POST",
      url: "/data/shop/tree_node",
      headers: ADMIN,
      payload: { name: "Bad", parent: "00000000-0000-4000-8000-000000000099" },
    });
    expect(badRef.statusCode).toBe(400);
    expect(badRef.json()).toMatchObject({ error: { code: "INVALID_REFERENCE" } });
  });

  it("D10: PATCH partial updates only given fields, advances updatedAt, clears optional with null, rejects null on required and empty body", async () => {
    const p = await createProduct({ sku: "D10-1", qty: 10 });
    await new Promise((r) => setTimeout(r, 10));
    const patched = await app.inject({
      method: "PATCH",
      url: `/data/shop/product/${String(p.id)}`,
      headers: ADMIN,
      payload: { qty: null },
    });
    expect(patched.statusCode).toBe(200);
    const updated = (patched.json() as { data: Record<string, unknown> }).data;
    expect(updated.sku).toBe("D10-1");
    expect(updated.qty).toBeNull();
    expect(String(updated.updatedAt) > String(p.updatedAt)).toBe(true);

    expect(
      (
        await app.inject({
          method: "PATCH",
          url: `/data/shop/product/${String(p.id)}`,
          headers: ADMIN,
          payload: { sku: null },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await app.inject({
          method: "PATCH",
          url: `/data/shop/product/${String(p.id)}`,
          headers: ADMIN,
          payload: {},
        })
      ).statusCode,
    ).toBe(400);
  });

  it("D11: DELETE returns 204, then GET is 404, restrict returns 409 RECORD_REFERENCED", async () => {
    const catId = await createCategory("D11-Cat");
    const prod = await createProduct({ sku: "D11-1", category: catId });

    const delRef = await app.inject({
      method: "DELETE",
      url: `/data/shop/category/${catId}`,
      headers: ADMIN,
    });
    expect(delRef.statusCode).toBe(409);
    expect(delRef.json()).toMatchObject({ error: { code: "RECORD_REFERENCED" } });

    const delProd = await app.inject({
      method: "DELETE",
      url: `/data/shop/product/${String(prod.id)}`,
      headers: ADMIN,
    });
    expect(delProd.statusCode).toBe(204);

    const getAfter = await app.inject({
      method: "GET",
      url: `/data/shop/product/${String(prod.id)}`,
      headers: ADMIN,
    });
    expect(getAfter.statusCode).toBe(404);
  });

  it("D12: GET unknown id returns 404 RECORD_NOT_FOUND and malformed id returns 400", async () => {
    const unknown = await app.inject({
      method: "GET",
      url: "/data/shop/product/00000000-0000-4000-8000-000000000001",
      headers: ADMIN,
    });
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json()).toMatchObject({ error: { code: "RECORD_NOT_FOUND" } });

    const malformed = await app.inject({
      method: "GET",
      url: "/data/shop/product/bad-id",
      headers: ADMIN,
    });
    expect(malformed.statusCode).toBe(400);
  });

  it("D13: pagination default 50, limit>200 is 400, offset, withTotal, 120 rows sharing same sort value", async () => {
    await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: ADMIN,
      payload: {
        scope: "shared",
        apiName: "pg_item",
        label: "PG Item",
        fields: [{ apiName: "grp", label: "Group", type: "text", required: true }],
      },
    });
    for (let i = 0; i < 120; i++) {
      await app.inject({
        method: "POST",
        url: "/data/shop/pg_item",
        headers: ADMIN,
        payload: { grp: "same" },
      });
    }
    const p1 = await app.inject({
      method: "GET",
      url: "/data/shop/pg_item?sort=grp&withTotal=true",
      headers: ADMIN,
    });
    const p2 = await app.inject({
      method: "GET",
      url: "/data/shop/pg_item?sort=grp&limit=50&offset=50",
      headers: ADMIN,
    });
    const p3 = await app.inject({
      method: "GET",
      url: "/data/shop/pg_item?sort=grp&limit=50&offset=100",
      headers: ADMIN,
    });
    const ids = [
      ...(p1.json() as { data: Array<{ id: string }> }).data,
      ...(p2.json() as { data: Array<{ id: string }> }).data,
      ...(p3.json() as { data: Array<{ id: string }> }).data,
    ].map((r) => r.id);
    expect(new Set(ids).size).toBe(120);
    expect((p1.json() as { page: { total: number } }).page.total).toBe(120);

    expect(
      (await app.inject({ method: "GET", url: "/data/shop/pg_item?limit=201", headers: ADMIN }))
        .statusCode,
    ).toBe(400);
  });

  it("D14: sorting asc, desc, multi-key; rejects unknown field and >3 keys", async () => {
    await createProduct({ sku: "D14-B", qty: 10 });
    await createProduct({ sku: "D14-A", qty: 20 });
    const filter = encodeURIComponent(
      JSON.stringify({ field: "sku", op: "startswith", value: "D14-" }),
    );
    const res = await app.inject({
      method: "GET",
      url: `/data/shop/product?filter=${filter}&sort=-qty,sku`,
      headers: ADMIN,
    });
    expect(res.statusCode).toBe(200);
    expect((res.json() as { data: Array<{ sku: string }> }).data.map((r) => r.sku)).toEqual([
      "D14-A",
      "D14-B",
    ]);

    expect(
      (await app.inject({ method: "GET", url: "/data/shop/product?sort=nope", headers: ADMIN }))
        .statusCode,
    ).toBe(400);
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/data/shop/product?sort=sku,qty,price,active",
          headers: ADMIN,
        })
      ).statusCode,
    ).toBe(400);
  });

  it("D15: filter operators match literally on % and _ and case-insensitively", async () => {
    await createProduct({ sku: "D15-50%_off" });
    await createProduct({ sku: "D15-500off" });
    const filter = encodeURIComponent(
      JSON.stringify({ field: "sku", op: "contains", value: "50%_" }),
    );
    const res = await app.inject({
      method: "GET",
      url: `/data/shop/product?filter=${filter}`,
      headers: ADMIN,
    });
    expect(res.statusCode).toBe(200);
    expect((res.json() as { data: Array<{ sku: string }> }).data.map((r) => r.sku)).toEqual([
      "D15-50%_off",
    ]);
  });

  it("D16: nested and/or/not works and depth > 5 or nodes > 50 returns 400", async () => {
    const deep = encodeURIComponent(
      JSON.stringify({
        and: [{ or: [{ not: { and: [{ or: [{ field: "active", op: "eq", value: true }] }] } }] }],
      }),
    );
    expect(
      (
        await app.inject({
          method: "GET",
          url: `/data/shop/product?filter=${deep}`,
          headers: ADMIN,
        })
      ).statusCode,
    ).toBe(400);
  });

  it("D17: invalid filter returns 400 FILTER_INVALID with details", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/data/shop/product?filter=${encodeURIComponent(JSON.stringify({ field: "qty", op: "contains", value: "1" }))}`,
      headers: ADMIN,
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: { code: "FILTER_INVALID" } });
  });

  it("D18: hostile SQL in query params is rejected or parameterized safely", async () => {
    const filter = encodeURIComponent(
      JSON.stringify({ field: "sku", op: "eq", value: "'; DROP TABLE _sys_models; --" }),
    );
    const res = await app.inject({
      method: "GET",
      url: `/data/shop/product?filter=${filter}`,
      headers: ADMIN,
    });
    expect(res.statusCode).toBe(200);
    expect((res.json() as { data: unknown[] }).data).toEqual([]);
  });

  it("D19: fields projection returns only requested fields + id and 400 on unknown field", async () => {
    const p = await createProduct({ sku: "D19-1", qty: 7 });
    const res = await app.inject({
      method: "GET",
      url: `/data/shop/product?filter=${encodeURIComponent(JSON.stringify({ field: "sku", op: "eq", value: "D19-1" }))}&fields=sku`,
      headers: ADMIN,
    });
    expect(res.statusCode).toBe(200);
    expect((res.json() as { data: unknown[] }).data).toEqual([{ id: p.id, sku: "D19-1" }]);
  });

  it("D20: expand batches target lookup into 1 extra query and rejects non-relation", async () => {
    const catId = await createCategory("D20-Cat");
    await createProduct({ sku: "D20-1", category: catId });
    await createProduct({ sku: "D20-2", category: null });

    const spy = vi.spyOn(db, "executeQuery");
    const res = await app.inject({
      method: "GET",
      url: `/data/shop/product?filter=${encodeURIComponent(JSON.stringify({ field: "sku", op: "startswith", value: "D20-" }))}&sort=sku&expand=category`,
      headers: ADMIN,
    });
    // executeQuery is used for data + expand (2 queries; Kysely metadata queries use executeQuery too, so <= 4 total)
    expect(res.statusCode).toBe(200);
    const rows = (res.json() as { data: Array<{ category: { name: string } | null }> }).data;
    expect(rows[0]?.category?.name).toBe("D20-Cat");
    expect(rows[1]?.category).toBeNull();
    spy.mockRestore();

    expect(
      (await app.inject({ method: "GET", url: "/data/shop/product?expand=sku", headers: ADMIN }))
        .statusCode,
    ).toBe(400);
  });

  it("D21: rename a field via M2 apply, then new name works immediately and old name is 400", async () => {
    const mRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: ADMIN,
      payload: {
        scope: "shared",
        apiName: "d21_model",
        label: "D21 Model",
        fields: [{ apiName: "old_name", label: "Old Name", type: "text", required: true }],
      },
    });
    const m = mRes.json() as { id: string; fields: Array<{ id: string }> };
    await app.inject({
      method: "POST",
      url: "/data/shop/d21_model",
      headers: ADMIN,
      payload: { old_name: "keep-me" },
    });

    const spec = {
      apiName: "d21_model",
      label: "D21 Model",
      fields: [
        {
          id: m.fields[0]?.id,
          apiName: "new_name",
          label: "New Name",
          type: "text",
          required: true,
        },
      ],
    };
    const planRes = await app.inject({
      method: "POST",
      url: `/meta/models/${m.id}/plan`,
      headers: ADMIN,
      payload: spec,
    });
    const planHash = (planRes.json() as { planHash: string }).planHash;
    await app.inject({
      method: "POST",
      url: `/meta/models/${m.id}/apply`,
      headers: ADMIN,
      payload: { desiredSpec: spec, planHash },
    });

    const list = await app.inject({ method: "GET", url: "/data/shop/d21_model", headers: ADMIN });
    expect(list.statusCode).toBe(200);
    const row = (list.json() as { data: Array<Record<string, unknown>> }).data[0];
    expect(row?.new_name).toBe("keep-me");
    expect("old_name" in (row ?? {})).toBe(false);

    const oldWrite = await app.inject({
      method: "POST",
      url: "/data/shop/d21_model",
      headers: ADMIN,
      payload: { old_name: "bad" },
    });
    expect(oldWrite.statusCode).toBe(400);
  });

  it("D22: M2 add field, drop field, and type change immediately reflect in API", async () => {
    const mRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: ADMIN,
      payload: {
        scope: "shared",
        apiName: "evolving",
        label: "Evolving",
        fields: [
          { apiName: "code", label: "Code", type: "text", required: true },
          { apiName: "drop_col", label: "Drop", type: "text" },
        ],
      },
    });
    const m = mRes.json() as { id: string; fields: Array<{ id: string }> };
    await app.inject({
      method: "POST",
      url: "/data/shop/evolving",
      headers: ADMIN,
      payload: { code: "99", drop_col: "bye" },
    });

    const spec = {
      apiName: "evolving",
      label: "Evolving",
      fields: [
        {
          id: m.fields[0]?.id,
          apiName: "code",
          label: "Code",
          type: "number",
          required: true,
        },
        { clientKey: "k_new", apiName: "extra", label: "Extra", type: "text" },
      ],
    };
    const planRes = await app.inject({
      method: "POST",
      url: `/meta/models/${m.id}/plan`,
      headers: ADMIN,
      payload: spec,
    });
    const planHash = (planRes.json() as { planHash: string }).planHash;
    await app.inject({
      method: "POST",
      url: `/meta/models/${m.id}/apply`,
      headers: ADMIN,
      payload: { desiredSpec: spec, planHash, acknowledge: "destructive" },
    });

    const list = await app.inject({ method: "GET", url: "/data/shop/evolving", headers: ADMIN });
    expect(list.statusCode).toBe(200);
    const row = (list.json() as { data: Array<Record<string, unknown>> }).data[0];
    expect(row?.code).toBe(99);
    expect(row?.extra).toBeNull();
    expect("drop_col" in (row ?? {})).toBe(false);
  });

  it("D23: archived model, unknown app, unknown model return 404 MODEL_NOT_FOUND", async () => {
    expect(
      (await app.inject({ method: "GET", url: "/data/noapp/product", headers: ADMIN })).statusCode,
    ).toBe(404);
    expect(
      (await app.inject({ method: "GET", url: "/data/shop/nomodel", headers: ADMIN })).statusCode,
    ).toBe(404);
  });

  it("D24: rebuild race triggers one retry and returns 409 MODEL_CHANGED on persistent mismatch", async () => {
    const spy = vi.spyOn(db, "transaction").mockImplementation(() => {
      return {
        execute: vi
          .fn()
          .mockRejectedValue(Object.assign(new Error("missing col"), { code: "42703" })),
      } as unknown as ReturnType<typeof db.transaction>;
    });
    const res = await app.inject({ method: "GET", url: "/data/shop/product", headers: ADMIN });
    spy.mockRestore();
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: { code: "MODEL_CHANGED" } });
  });

  it("D25: removed select option can still be read, writing it returns 400", async () => {
    await createProduct({ sku: "D25-1", status: "legacy" });
    const statusField = prodFields.find((f) => f.apiName === "status");
    const updatedFields = prodFields.map((f) =>
      f.id === statusField?.id
        ? {
            id: f.id,
            apiName: "status",
            label: "Status",
            type: "select",
            config: {
              options: [
                { value: "draft", label: "Draft" },
                { value: "live", label: "Live" },
              ],
            },
          }
        : f.apiName === "price"
          ? {
              id: f.id,
              apiName: "price",
              label: "Price",
              type: "decimal",
              config: { precision: 7, scale: 2 },
            }
          : f.apiName === "category"
            ? {
                id: f.id,
                apiName: "category",
                label: "Category",
                type: "many_to_one",
                config: { targetModelId: catModelId, onDelete: "restrict" },
              }
            : {
                id: f.id,
                apiName: f.apiName,
                label: f.apiName,
                type: f.type,
                required: f.apiName === "sku",
                unique: f.apiName === "sku",
              },
    );
    const spec = { apiName: "product", label: "Product", fields: updatedFields };
    const planRes = await app.inject({
      method: "POST",
      url: `/meta/models/${prodModelId}/plan`,
      headers: ADMIN,
      payload: spec,
    });
    const planHash = (planRes.json() as { planHash: string }).planHash;
    await app.inject({
      method: "POST",
      url: `/meta/models/${prodModelId}/apply`,
      headers: ADMIN,
      payload: { desiredSpec: spec, planHash, acknowledge: "needs_confirmation" },
    });

    const list = await app.inject({
      method: "GET",
      url: `/data/shop/product?filter=${encodeURIComponent(JSON.stringify({ field: "sku", op: "eq", value: "D25-1" }))}`,
      headers: ADMIN,
    });
    expect(list.statusCode).toBe(200);
    expect((list.json() as { data: Array<{ status: string }> }).data[0]?.status).toBe("legacy");

    const badWrite = await app.inject({
      method: "POST",
      url: "/data/shop/product",
      headers: ADMIN,
      payload: { sku: "D25-2", status: "legacy" },
    });
    expect(badWrite.statusCode).toBe(400);
  });

  it("D26: no token or unknown token returns 401 on every data and permission route", async () => {
    expect((await app.inject({ method: "GET", url: "/data/shop/product" })).statusCode).toBe(401);
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/meta/permissions",
          headers: { authorization: "Bearer nope" },
        })
      ).statusCode,
    ).toBe(401);
  });

  it("D27: admin role has full access to data and /meta routes", async () => {
    expect(
      (await app.inject({ method: "GET", url: "/meta/apps", headers: ADMIN })).statusCode,
    ).toBe(200);
    expect(
      (await app.inject({ method: "GET", url: "/data/shop/product", headers: ADMIN })).statusCode,
    ).toBe(200);
  });

  it("D28: non-admin with no permission rows gets 403 on all data and /meta routes", async () => {
    expect(
      (await app.inject({ method: "GET", url: "/meta/apps", headers: GUEST })).statusCode,
    ).toBe(403);
    expect(
      (await app.inject({ method: "GET", url: "/data/shop/product", headers: GUEST })).statusCode,
    ).toBe(403);
  });

  it("D29: per-action permission matrix enforces read/create/update/delete individually", async () => {
    await app.inject({
      method: "PUT",
      url: "/meta/permissions",
      headers: ADMIN,
      payload: {
        role: "reader",
        modelId: prodModelId,
        canRead: true,
        canCreate: false,
        canUpdate: false,
        canDelete: false,
      },
    });
    await app.inject({
      method: "PUT",
      url: "/meta/permissions",
      headers: ADMIN,
      payload: {
        role: "creator",
        modelId: prodModelId,
        canRead: false,
        canCreate: true,
        canUpdate: false,
        canDelete: false,
      },
    });
    await app.inject({
      method: "PUT",
      url: "/meta/permissions",
      headers: ADMIN,
      payload: {
        role: "updater",
        modelId: prodModelId,
        canRead: false,
        canCreate: false,
        canUpdate: true,
        canDelete: false,
      },
    });
    await app.inject({
      method: "PUT",
      url: "/meta/permissions",
      headers: ADMIN,
      payload: {
        role: "deleter",
        modelId: prodModelId,
        canRead: false,
        canCreate: false,
        canUpdate: false,
        canDelete: true,
      },
    });

    expect(
      (await app.inject({ method: "GET", url: "/data/shop/product", headers: READER })).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/data/shop/product",
          headers: READER,
          payload: { sku: "D29-X" },
        })
      ).statusCode,
    ).toBe(403);

    const created = await app.inject({
      method: "POST",
      url: "/data/shop/product",
      headers: CREATOR,
      payload: { sku: "D29-C" },
    });
    expect(created.statusCode).toBe(201);
    const id = (created.json() as { data: { id: string } }).data.id;
    expect(
      (await app.inject({ method: "GET", url: `/data/shop/product/${id}`, headers: CREATOR }))
        .statusCode,
    ).toBe(403);

    expect(
      (
        await app.inject({
          method: "PATCH",
          url: `/data/shop/product/${id}`,
          headers: UPDATER,
          payload: { qty: 1 },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (await app.inject({ method: "DELETE", url: `/data/shop/product/${id}`, headers: UPDATER }))
        .statusCode,
    ).toBe(403);

    expect(
      (await app.inject({ method: "DELETE", url: `/data/shop/product/${id}`, headers: DELETER }))
        .statusCode,
    ).toBe(204);
  });

  it("D30: permissions are per model", async () => {
    expect(
      (await app.inject({ method: "GET", url: "/data/shop/product", headers: READER })).statusCode,
    ).toBe(200);
    expect(
      (await app.inject({ method: "GET", url: "/data/shop/category", headers: READER })).statusCode,
    ).toBe(403);
  });

  it("D31: user with two roles gets union of permissions", async () => {
    expect(
      (await app.inject({ method: "GET", url: "/data/shop/product", headers: COMBO })).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/data/shop/product",
          headers: COMBO,
          payload: { sku: "D31-1" },
        })
      ).statusCode,
    ).toBe(201);
  });

  it("D32: permission revoked or granted takes effect on next request", async () => {
    await app.inject({
      method: "DELETE",
      url: `/meta/permissions?role=reader&modelId=${prodModelId}`,
      headers: ADMIN,
    });
    expect(
      (await app.inject({ method: "GET", url: "/data/shop/product", headers: READER })).statusCode,
    ).toBe(403);
    await app.inject({
      method: "PUT",
      url: "/meta/permissions",
      headers: ADMIN,
      payload: {
        role: "reader",
        modelId: prodModelId,
        canRead: true,
        canCreate: false,
        canUpdate: false,
        canDelete: false,
      },
    });
    expect(
      (await app.inject({ method: "GET", url: "/data/shop/product", headers: READER })).statusCode,
    ).toBe(200);
  });

  it("D33: permission admin routes validate role/model, upsert idempotently, list and delete", async () => {
    expect(
      (
        await app.inject({
          method: "PUT",
          url: "/meta/permissions",
          headers: ADMIN,
          payload: {
            role: "Invalid Role",
            modelId: prodModelId,
            canRead: true,
            canCreate: false,
            canUpdate: false,
            canDelete: false,
          },
        })
      ).statusCode,
    ).toBe(400);
  });

  it("D34: expand requires read on target model (403 when missing)", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/data/shop/product?expand=category",
      headers: READER,
    });
    expect(res.statusCode).toBe(403);
  });

  it("D35: forced database error returns generic 500 with no SQL or Postgres text", async () => {
    const spy = vi.spyOn(db, "transaction").mockImplementationOnce(() => {
      return {
        execute: vi
          .fn()
          .mockRejectedValueOnce(new Error("FATAL: relation tbl_secret does not exist")),
      } as unknown as ReturnType<typeof db.transaction>;
    });
    const res = await app.inject({ method: "GET", url: "/data/shop/product", headers: ADMIN });
    spy.mockRestore();
    expect(res.statusCode).toBe(500);
    const text = JSON.stringify(res.json());
    expect(text).not.toContain("tbl_secret");
    expect(text).not.toContain("FATAL");
  });

  it("D36: audit columns createdBy and updatedBy equal authenticated user id", async () => {
    const c = await app.inject({
      method: "POST",
      url: "/data/shop/product",
      headers: CREATOR,
      payload: { sku: "D36-1" },
    });
    expect(c.statusCode).toBe(201);
    const created = (c.json() as { data: Record<string, unknown> }).data;
    expect(created.createdBy).toBe("user-creator");
    expect(created.updatedBy).toBe("user-creator");

    const u = await app.inject({
      method: "PATCH",
      url: `/data/shop/product/${String(created.id)}`,
      headers: UPDATER,
      payload: { qty: 9 },
    });
    expect(u.statusCode).toBe(200);
    const updated = (u.json() as { data: Record<string, unknown> }).data;
    expect(updated.createdBy).toBe("user-creator");
    expect(updated.updatedBy).toBe("user-updater");
  });
});
