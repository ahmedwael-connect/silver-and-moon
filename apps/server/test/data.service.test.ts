import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { DataError } from "../src/data/errors.js";
import { ModelRuntimeCache } from "../src/data/runtime.js";
import { RecordService } from "../src/data/service.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { applyModelChange } from "../src/metadata/rebuild/executor.js";
import { planModelChange } from "../src/metadata/rebuild/planner.js";
import { MetadataService } from "../src/metadata/service.js";

describe("RecordService CRUD & error mapping (integration)", () => {
  let container: TestDatabaseHandle;
  let db: DbClient;
  let meta: MetadataService;
  let cache: ModelRuntimeCache;
  let records: RecordService;

  beforeAll(async () => {
    container = await createTestDatabase();
    db = createDb(container.getConnectionUri());
    await runMigrations(db);
    meta = new MetadataService(db);
    cache = new ModelRuntimeCache();
    records = new RecordService(db, cache);
  }, 60_000);

  afterAll(async () => {
    await db?.destroy();
    await container?.stop();
  });

  it("D01 & D02 & D36: creates and reads all 8 field types with TZ=Pacific/Auckland and audit columns", async () => {
    const app = await meta.createApp({ apiName: "d01_app", label: "D01 App" });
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
        { apiName: "title", label: "Title", type: "text", required: true },
        { apiName: "qty", label: "Qty", type: "number" },
        { apiName: "price", label: "Price", type: "decimal", config: { precision: 8, scale: 2 } },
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
            ],
          },
        },
        {
          apiName: "category",
          label: "Category",
          type: "many_to_one",
          config: { targetModelId: cat.id, onDelete: "restrict" },
        },
      ],
    });

    const catRow = await records.createRecord(
      "d01_app",
      "category",
      { name: "Tools" },
      "user-alice",
    );
    const created = await records.createRecord(
      "d01_app",
      "product",
      {
        title: "  Wrench  ",
        qty: 9007199254740991,
        price: "12345.67",
        active: true,
        release_date: "2026-11-19",
        published_at: "2026-11-19T23:00:00.123+13:00",
        status: "live",
        category: catRow.id,
      },
      "user-alice",
    );

    expect(created.title).toBe("  Wrench  ");
    expect(created.qty).toBe(9007199254740991);
    expect(created.price).toBe("12345.67");
    expect(created.active).toBe(true);
    expect(created.release_date).toBe("2026-11-19");
    expect(created.published_at).toBe("2026-11-19T10:00:00.123Z");
    expect(created.status).toBe("live");
    expect(created.category).toBe(catRow.id);
    expect(created.createdBy).toBe("user-alice");
    expect(created.updatedBy).toBe("user-alice");

    const fetched = await records.getRecord("d01_app", "product", created.id);
    expect(fetched).toEqual(created);
  });

  it("D08: unique violation on create and PATCH names the field apiName", async () => {
    const app = await meta.createApp({ apiName: "d08_app", label: "D08 App" });
    await meta.createModel(app.id, {
      apiName: "item",
      label: "Item",
      scope: "shared",
      scope: "shared",
      fields: [{ apiName: "sku", label: "SKU", type: "text", required: true, unique: true }],
    });

    const first = await records.createRecord("d08_app", "item", { sku: "SKU-1" }, "u1");
    const second = await records.createRecord("d08_app", "item", { sku: "SKU-2" }, "u1");

    await expect(
      records.createRecord("d08_app", "item", { sku: "SKU-1" }, "u1"),
    ).rejects.toMatchObject({
      code: "UNIQUE_VIOLATION",
      statusCode: 409,
      details: [{ field: "sku", code: "UNIQUE_VIOLATION" }],
    });

    await expect(
      records.updateRecord("d08_app", "item", second.id, { sku: first.sku }, "u1"),
    ).rejects.toMatchObject({
      code: "UNIQUE_VIOLATION",
      statusCode: 409,
      details: [{ field: "sku", code: "UNIQUE_VIOLATION" }],
    });
  });

  it("D09: many_to_one supports valid target, self-relation, null, and rejects nonexistent target with INVALID_REFERENCE", async () => {
    const app = await meta.createApp({ apiName: "d09_app", label: "D09 App" });
    const nodeModel = await meta.createModel(app.id, {
      apiName: "node",
      label: "Node",
      scope: "shared",
      scope: "shared",
      fields: [{ apiName: "name", label: "Name", type: "text", required: true }],
    });

    const plan = await planModelChange(db, nodeModel.id, {
      apiName: "node",
      label: "Node",
      fields: [
        {
          id: nodeModel.fields[0]?.id,
          apiName: "name",
          label: "Name",
          type: "text",
          required: true,
        },
        {
          clientKey: "k_parent",
          apiName: "parent",
          label: "Parent",
          type: "many_to_one",
          config: { targetModelId: nodeModel.id, onDelete: "set_null" },
        },
      ],
    });
    await applyModelChange(
      db,
      nodeModel.id,
      {
        apiName: "node",
        label: "Node",
        fields: [
          {
            id: nodeModel.fields[0]?.id,
            apiName: "name",
            label: "Name",
            type: "text",
            required: true,
          },
          {
            clientKey: "k_parent",
            apiName: "parent",
            label: "Parent",
            type: "many_to_one",
            config: { targetModelId: nodeModel.id, onDelete: "set_null" },
          },
        ],
      },
      plan.planHash,
      "safe",
    );

    const root = await records.createRecord(
      "d09_app",
      "node",
      { name: "Root", parent: null },
      "u1",
    );
    expect(root.parent).toBeNull();

    const child = await records.createRecord(
      "d09_app",
      "node",
      { name: "Child", parent: root.id },
      "u1",
    );
    expect(child.parent).toBe(root.id);

    await expect(
      records.createRecord(
        "d09_app",
        "node",
        { name: "Orphan", parent: "00000000-0000-4000-8000-000000000099" },
        "u1",
      ),
    ).rejects.toMatchObject({
      code: "INVALID_REFERENCE",
      statusCode: 400,
    });
  });

  it("D10: PATCH partial updates only given fields, advances updatedAt, sets updatedBy, clears optional with null, rejects null on required and empty body", async () => {
    const app = await meta.createApp({ apiName: "d10_app", label: "D10 App" });
    await meta.createModel(app.id, {
      apiName: "task",
      label: "Task",
      scope: "shared",
      scope: "shared",
      fields: [
        { apiName: "title", label: "Title", type: "text", required: true },
        { apiName: "notes", label: "Notes", type: "text", required: false },
      ],
    });

    const created = await records.createRecord(
      "d10_app",
      "task",
      { title: "Initial", notes: "Note 1" },
      "user-1",
    );

    await new Promise((r) => setTimeout(r, 10));
    const updated = await records.updateRecord(
      "d10_app",
      "task",
      created.id,
      { notes: null },
      "user-2",
    );

    expect(updated.title).toBe("Initial");
    expect(updated.notes).toBeNull();
    expect(updated.createdAt).toBe(created.createdAt);
    expect(updated.updatedAt > created.updatedAt).toBe(true);
    expect(updated.createdBy).toBe("user-1");
    expect(updated.updatedBy).toBe("user-2");

    await expect(
      records.updateRecord("d10_app", "task", created.id, { title: null }, "user-2"),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED", statusCode: 400 });

    await expect(
      records.updateRecord("d10_app", "task", created.id, {}, "user-2"),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED", statusCode: 400 });
  });

  it("D11: DELETE removes record, enforces restrict (409 RECORD_REFERENCED) and set_null", async () => {
    const app = await meta.createApp({ apiName: "d11_app", label: "D11 App" });
    const parentModel = await meta.createModel(app.id, {
      apiName: "dept",
      label: "Dept",
      scope: "shared",
      scope: "shared",
      fields: [{ apiName: "name", label: "Name", type: "text", required: true }],
    });
    await meta.createModel(app.id, {
      apiName: "emp_restrict",
      label: "Emp Restrict",
      scope: "shared",
      scope: "shared",
      fields: [
        { apiName: "name", label: "Name", type: "text", required: true },
        {
          apiName: "dept",
          label: "Dept",
          type: "many_to_one",
          config: { targetModelId: parentModel.id, onDelete: "restrict" },
        },
      ],
    });
    await meta.createModel(app.id, {
      apiName: "emp_set_null",
      label: "Emp Set Null",
      scope: "shared",
      scope: "shared",
      fields: [
        { apiName: "name", label: "Name", type: "text", required: true },
        {
          apiName: "dept",
          label: "Dept",
          type: "many_to_one",
          config: { targetModelId: parentModel.id, onDelete: "set_null" },
        },
      ],
    });

    const dept1 = await records.createRecord("d11_app", "dept", { name: "Eng" }, "u1");
    const empR = await records.createRecord(
      "d11_app",
      "emp_restrict",
      { name: "Bob", dept: dept1.id },
      "u1",
    );

    await expect(records.deleteRecord("d11_app", "dept", dept1.id)).rejects.toMatchObject({
      code: "RECORD_REFERENCED",
      statusCode: 409,
    });

    await records.deleteRecord("d11_app", "emp_restrict", empR.id);
    await expect(records.getRecord("d11_app", "emp_restrict", empR.id)).rejects.toMatchObject({
      code: "RECORD_NOT_FOUND",
      statusCode: 404,
    });

    const dept2 = await records.createRecord("d11_app", "dept", { name: "Sales" }, "u1");
    const empS = await records.createRecord(
      "d11_app",
      "emp_set_null",
      { name: "Sue", dept: dept2.id },
      "u1",
    );
    await records.deleteRecord("d11_app", "dept", dept2.id);
    const empSAfter = await records.getRecord("d11_app", "emp_set_null", empS.id);
    expect(empSAfter.dept).toBeNull();
  });

  it("D12: GET unknown id gives RECORD_NOT_FOUND and malformed id gives INVALID_QUERY", async () => {
    const app = await meta.createApp({ apiName: "d12_app", label: "D12 App" });
    await meta.createModel(app.id, {
      apiName: "item",
      label: "Item",
      scope: "shared",
      scope: "shared",
      fields: [{ apiName: "name", label: "Name", type: "text", required: true }],
    });

    await expect(
      records.getRecord("d12_app", "item", "00000000-0000-4000-8000-000000000001"),
    ).rejects.toMatchObject({ code: "RECORD_NOT_FOUND", statusCode: 404 });

    await expect(records.getRecord("d12_app", "item", "not-a-uuid")).rejects.toMatchObject({
      code: "INVALID_QUERY",
      statusCode: 400,
    });
  });

  it("D24: retries once on 42703/42P01 rebuild race and returns MODEL_CHANGED if retry still fails", async () => {
    const app = await meta.createApp({ apiName: "d24_app", label: "D24 App" });
    await meta.createModel(app.id, {
      apiName: "item",
      label: "Item",
      scope: "shared",
      scope: "shared",
      fields: [{ apiName: "name", label: "Name", type: "text", required: true }],
    });

    const created = await records.createRecord("d24_app", "item", { name: "Alpha" }, "u1");

    const origTx = db.transaction.bind(db);
    let calls = 0;
    const spy = vi.spyOn(db, "transaction").mockImplementation(() => {
      calls += 1;
      if (calls === 1) {
        return {
          execute: vi.fn().mockRejectedValue(
            Object.assign(new Error('column "col_missing" does not exist'), {
              code: "42703",
            }),
          ),
        } as unknown as ReturnType<typeof db.transaction>;
      }
      return origTx();
    });

    const fetched = await records.getRecord("d24_app", "item", created.id);
    expect(fetched.name).toBe("Alpha");
    expect(calls).toBe(2);
    spy.mockRestore();

    // Persistent 42703 -> 409 MODEL_CHANGED
    const spyAlways = vi.spyOn(db, "transaction").mockImplementation(() => {
      return {
        execute: vi
          .fn()
          .mockRejectedValue(
            Object.assign(new Error('column "col_missing" does not exist'), { code: "42703" }),
          ),
      } as unknown as ReturnType<typeof db.transaction>;
    });
    await expect(records.getRecord("d24_app", "item", created.id)).rejects.toMatchObject({
      code: "MODEL_CHANGED",
      statusCode: 409,
    });
    spyAlways.mockRestore();
  });

  it("D25: select option removed while rows hold it can still be read, writing it is 400", async () => {
    const app = await meta.createApp({ apiName: "d25_app", label: "D25 App" });
    const model = await meta.createModel(app.id, {
      apiName: "ticket",
      label: "Ticket",
      scope: "shared",
      scope: "shared",
      fields: [
        {
          apiName: "priority",
          label: "Priority",
          type: "select",
          config: {
            options: [
              { value: "low", label: "Low" },
              { value: "legacy", label: "Legacy" },
            ],
          },
        },
      ],
    });

    const row = await records.createRecord("d25_app", "ticket", { priority: "legacy" }, "u1");

    const spec = {
      apiName: "ticket",
      label: "Ticket",
      fields: [
        {
          id: model.fields[0]?.id,
          apiName: "priority",
          label: "Priority",
          type: "select" as const,
          config: { options: [{ value: "low", label: "Low" }] },
        },
      ],
    };
    const plan = await planModelChange(db, model.id, spec);
    await applyModelChange(db, model.id, spec, plan.planHash, "needs_confirmation");

    const fetched = await records.getRecord("d25_app", "ticket", row.id);
    expect(fetched.priority).toBe("legacy");

    await expect(
      records.createRecord("d25_app", "ticket", { priority: "legacy" }, "u1"),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED", statusCode: 400 });
  });

  it("D35: forced database error maps to generic 500 INTERNAL_ERROR with no SQL or Postgres text", async () => {
    const app = await meta.createApp({ apiName: "d35_app", label: "D35 App" });
    await meta.createModel(app.id, {
      apiName: "item",
      label: "Item",
      scope: "shared",
      scope: "shared",
      fields: [{ apiName: "name", label: "Name", type: "text", required: true }],
    });

    const spy = vi.spyOn(db, "transaction").mockImplementationOnce(
      () =>
        ({
          execute: async () => {
            throw new Error("syntax error at or near SELECT tbl_secret");
          },
        }) as never,
    );

    let caught: unknown;
    try {
      await records.createRecord("d35_app", "item", { name: "X" }, "u1");
    } catch (err) {
      caught = err;
    } finally {
      spy.mockRestore();
    }

    expect(caught).toBeInstanceOf(DataError);
    const dataErr = caught as DataError;
    expect(dataErr.code).toBe("INTERNAL_ERROR");
    expect(dataErr.statusCode).toBe(500);
    expect(dataErr.message).not.toContain("SELECT");
    expect(dataErr.message).not.toContain("tbl_secret");
    // Ensure real DB still works
    await sql`SELECT 1`.execute(db);
  });
});
