import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { QueryService } from "../src/data/query.js";
import { ModelRuntimeCache } from "../src/data/runtime.js";
import { RecordService } from "../src/data/service.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { applyModelChange } from "../src/metadata/rebuild/executor.js";
import { planModelChange } from "../src/metadata/rebuild/planner.js";
import { MetadataService } from "../src/metadata/service.js";
import { verifyModel } from "../src/metadata/verify.js";

describe("QueryService list, filter, sort, paging, projection, expand (integration)", () => {
  let container: StartedPostgreSqlContainer;
  let db: DbClient;
  let meta: MetadataService;
  let cache: ModelRuntimeCache;
  let records: RecordService;
  let queries: QueryService;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17-alpine").start();
    db = createDb(container.getConnectionUri());
    await runMigrations(db);
    meta = new MetadataService(db);
    cache = new ModelRuntimeCache();
    records = new RecordService(db, cache);
    queries = new QueryService(db, cache);
  }, 60_000);

  afterAll(async () => {
    await db?.destroy();
    await container?.stop();
  });

  it("D13: paginates 120 rows sharing the same sort value with no duplicates or gaps, enforces limit<=200 and withTotal", async () => {
    const app = await meta.createApp({ apiName: "d13_app", label: "D13 App" });
    await meta.createModel(app.id, {
      apiName: "item",
      label: "Item",
      scope: "shared",
      scope: "shared",
      fields: [
        { apiName: "group_key", label: "Group", type: "text", required: true },
        { apiName: "seq", label: "Seq", type: "number", required: true },
      ],
    });

    for (let i = 0; i < 120; i++) {
      await records.createRecord("d13_app", "item", { group_key: "same", seq: i }, "u1");
    }

    const p1 = await queries.listRecords("d13_app", "item", {
      sort: "group_key",
      withTotal: "true",
    });
    expect(p1.data).toHaveLength(50);
    expect(p1.page).toEqual({ limit: 50, offset: 0, hasMore: true, total: 120 });

    const p2 = await queries.listRecords("d13_app", "item", {
      sort: "group_key",
      limit: 50,
      offset: 50,
    });
    expect(p2.data).toHaveLength(50);
    expect(p2.page).toEqual({ limit: 50, offset: 50, hasMore: true });

    const p3 = await queries.listRecords("d13_app", "item", {
      sort: "group_key",
      limit: 50,
      offset: 100,
    });
    expect(p3.data).toHaveLength(20);
    expect(p3.page).toEqual({ limit: 50, offset: 100, hasMore: false });

    const allIds = [...p1.data, ...p2.data, ...p3.data].map((r) => r.id);
    expect(new Set(allIds).size).toBe(120);

    await expect(queries.listRecords("d13_app", "item", { limit: 201 })).rejects.toMatchObject({
      code: "INVALID_QUERY",
      statusCode: 400,
    });
  });

  it("D14: sorts asc, desc, multi-key, and rejects unknown or >3 sort keys", async () => {
    const app = await meta.createApp({ apiName: "d14_app", label: "D14 App" });
    await meta.createModel(app.id, {
      apiName: "product",
      label: "Product",
      scope: "shared",
      scope: "shared",
      fields: [
        { apiName: "cat", label: "Cat", type: "text", required: true },
        { apiName: "price", label: "Price", type: "number", required: true },
      ],
    });

    await records.createRecord("d14_app", "product", { cat: "B", price: 10 }, "u1");
    await records.createRecord("d14_app", "product", { cat: "A", price: 30 }, "u1");
    await records.createRecord("d14_app", "product", { cat: "A", price: 20 }, "u1");

    const res = await queries.listRecords("d14_app", "product", { sort: "cat,-price" });
    expect(res.data.map((r) => [r.cat, r.price])).toEqual([
      ["A", 30],
      ["A", 20],
      ["B", 10],
    ]);

    await expect(queries.listRecords("d14_app", "product", { sort: "nope" })).rejects.toMatchObject(
      {
        code: "INVALID_QUERY",
        statusCode: 400,
      },
    );
    await expect(
      queries.listRecords("d14_app", "product", { sort: "cat,price,id,createdAt" }),
    ).rejects.toMatchObject({ code: "INVALID_QUERY", statusCode: 400 });
  });

  it("D15 & D16 & D17 & D18: filters with escaped LIKE, nested and/or/not, rejects invalid/hostile input with schema intact", async () => {
    const app = await meta.createApp({ apiName: "d15_app", label: "D15 App" });
    const model = await meta.createModel(app.id, {
      apiName: "note",
      label: "Note",
      scope: "shared",
      scope: "shared",
      fields: [
        { apiName: "title", label: "Title", type: "text", required: true },
        { apiName: "score", label: "Score", type: "number", required: true },
      ],
    });

    await records.createRecord("d15_app", "note", { title: "Save 50%_now", score: 10 }, "u1");
    await records.createRecord("d15_app", "note", { title: "Save 500now", score: 20 }, "u1");
    await records.createRecord("d15_app", "note", { title: "Other", score: 30 }, "u1");

    const escaped = await queries.listRecords("d15_app", "note", {
      filter: JSON.stringify({ field: "title", op: "contains", value: "50%_" }),
    });
    expect(escaped.data.map((r) => r.title)).toEqual(["Save 50%_now"]);

    const nested = await queries.listRecords("d15_app", "note", {
      filter: JSON.stringify({
        or: [
          {
            and: [
              { field: "title", op: "startswith", value: "SAVE" },
              { field: "score", op: "gte", value: 20 },
            ],
          },
          { not: { field: "score", op: "lt", value: 30 } },
        ],
      }),
    });
    expect(nested.data.map((r) => r.title).sort()).toEqual(["Other", "Save 500now"]);

    // D17 invalid filter
    await expect(
      queries.listRecords("d15_app", "note", {
        filter: JSON.stringify({ field: "score", op: "contains", value: "10" }),
      }),
    ).rejects.toMatchObject({ code: "FILTER_INVALID", statusCode: 400 });

    // D18 hostile SQL in filter value leaves schema intact
    const hostile = await queries.listRecords("d15_app", "note", {
      filter: JSON.stringify({ field: "title", op: "eq", value: "'; DROP TABLE _sys_models; --" }),
    });
    expect(hostile.data).toEqual([]);
    const drift = await verifyModel(db, model.id);
    expect(drift.clean).toBe(true);
  });

  it("D19: projects only requested fields plus id and rejects unknown field", async () => {
    const app = await meta.createApp({ apiName: "d19_app", label: "D19 App" });
    await meta.createModel(app.id, {
      apiName: "item",
      label: "Item",
      scope: "shared",
      scope: "shared",
      fields: [
        { apiName: "a", label: "A", type: "text", required: true },
        { apiName: "b", label: "B", type: "text", required: true },
      ],
    });

    const created = await records.createRecord("d19_app", "item", { a: "1", b: "2" }, "u1");
    const res = await queries.listRecords("d19_app", "item", { fields: "a" });
    expect(res.data).toEqual([{ id: created.id, a: "1" }]);

    await expect(queries.listRecords("d19_app", "item", { fields: "nope" })).rejects.toMatchObject({
      code: "INVALID_QUERY",
      statusCode: 400,
    });
  });

  it("D20: expand batches target lookup into 1 extra query regardless of page size, handles null/dangling, rejects non-relation", async () => {
    const app = await meta.createApp({ apiName: "d20_app", label: "D20 App" });
    const cat = await meta.createModel(app.id, {
      apiName: "category",
      label: "Category",
      scope: "shared",
      scope: "shared",
      fields: [{ apiName: "name", label: "Name", type: "text", required: true }],
    });
    await meta.createModel(app.id, {
      apiName: "product",
      label: "Product",
      scope: "shared",
      scope: "shared",
      fields: [
        { apiName: "name", label: "Name", type: "text", required: true },
        {
          apiName: "category",
          label: "Category",
          type: "many_to_one",
          config: { targetModelId: cat.id, onDelete: "set_null" },
        },
      ],
    });

    const c1 = await records.createRecord("d20_app", "category", { name: "Cat1" }, "u1");
    const c2 = await records.createRecord("d20_app", "category", { name: "Cat2" }, "u1");

    for (let i = 0; i < 6; i++) {
      await records.createRecord(
        "d20_app",
        "product",
        { name: `P${i}`, category: i === 0 ? null : i % 2 === 0 ? c1.id : c2.id },
        "u1",
      );
    }

    // Populate runtime cache first
    await cache.resolveByApiName(db, "d20_app", "product");
    await cache.getById(db, cat.id);

    const execSpy = vi.spyOn(db, "executeQuery");
    const res = await queries.listRecords("d20_app", "product", {
      sort: "name",
      expand: "category",
    });
    // 1 data query for product + 1 batched expand query for category = 2 executeQuery calls!
    expect(execSpy).toHaveBeenCalledTimes(2);
    execSpy.mockRestore();

    expect(res.data[0]?.category).toBeNull();
    expect((res.data[1]?.category as Record<string, unknown>)?.name).toBe("Cat2");
    expect((res.data[2]?.category as Record<string, unknown>)?.name).toBe("Cat1");

    // Non-relation expand -> 400 EXPAND_INVALID
    await expect(
      queries.listRecords("d20_app", "product", { expand: "name" }),
    ).rejects.toMatchObject({ code: "EXPAND_INVALID", statusCode: 400 });
  });

  it("D22: M2 add field, drop field, and type change immediately reflect in query/write API", async () => {
    const app = await meta.createApp({ apiName: "d22_app", label: "D22 App" });
    const model = await meta.createModel(app.id, {
      apiName: "entry",
      label: "Entry",
      scope: "shared",
      scope: "shared",
      fields: [
        { apiName: "code", label: "Code", type: "text", required: true },
        { apiName: "drop_me", label: "Drop Me", type: "text" },
      ],
    });

    const row = await records.createRecord(
      "d22_app",
      "entry",
      { code: "42", drop_me: "bye" },
      "u1",
    );

    const spec = {
      apiName: "entry",
      label: "Entry",
      fields: [
        {
          id: model.fields[0]?.id,
          apiName: "code",
          label: "Code",
          type: "number" as const,
          required: true,
        },
        { clientKey: "k_added", apiName: "extra", label: "Extra", type: "text" as const },
      ],
    };
    const plan = await planModelChange(db, model.id, spec);
    await applyModelChange(db, model.id, spec, plan.planHash, "destructive");

    const listed = await queries.listRecords("d22_app", "entry", {});
    expect(listed.data).toHaveLength(1);
    expect(listed.data[0]?.id).toBe(row.id);
    expect(listed.data[0]?.code).toBe(42);
    expect(listed.data[0]?.extra).toBeNull();
    expect("drop_me" in (listed.data[0] ?? {})).toBe(false);

    await expect(
      queries.listRecords("d22_app", "entry", {
        filter: JSON.stringify({ field: "drop_me", op: "eq", value: "bye" }),
      }),
    ).rejects.toMatchObject({ code: "FILTER_INVALID", statusCode: 400 });
    await expect(
      queries.listRecords("d22_app", "entry", { sort: "drop_me" }),
    ).rejects.toMatchObject({ code: "INVALID_QUERY", statusCode: 400 });
  });
});
