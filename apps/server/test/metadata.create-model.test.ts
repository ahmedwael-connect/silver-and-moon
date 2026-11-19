import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import {
  fkConstraintName,
  ixIndexName,
  physicalColumnName,
  uqConstraintName,
} from "../src/metadata/ids.js";
import { MetadataService } from "../src/metadata/service.js";

describe("MetadataService.createModel (integration)", () => {
  let container: StartedPostgreSqlContainer;
  let db: DbClient;
  let service: MetadataService;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17-alpine").start();
    db = createDb(container.getConnectionUri());
    await runMigrations(db);
    service = new MetadataService(db);
  }, 60_000);

  afterAll(async () => {
    await db?.destroy();
    await container?.stop();
  });

  it("creates a model with all 8 field types, system columns, constraints, and FK indexes", async () => {
    const coreApp = await service.createApp({ apiName: "core", label: "Core" });
    const invApp = await service.createApp({ apiName: "inventory", label: "Inventory" });

    const category = await service.createModel(coreApp.id, {
      apiName: "category",
      label: "Category",
      scope: "shared",
      scope: "shared",
      fields: [{ apiName: "name", label: "Name", type: "text", required: true, unique: true }],
    });

    const product = await service.createModel(invApp.id, {
      apiName: "product",
      label: "Product",
      scope: "shared",
      scope: "shared",
      fields: [
        { apiName: "sku", label: "SKU", type: "text", required: true, unique: true },
        { apiName: "qty", label: "Qty", type: "number" },
        {
          apiName: "price",
          label: "Price",
          type: "decimal",
          required: true,
          config: { precision: 12, scale: 2 },
        },
        { apiName: "active", label: "Active", type: "boolean" },
        { apiName: "release_date", label: "Release Date", type: "date" },
        { apiName: "published_at", label: "Published At", type: "datetime" },
        {
          apiName: "kind",
          label: "Kind",
          type: "select",
          config: { options: [{ value: "stockable", label: "Stockable" }] },
        },
        // Cross-app many_to_one
        {
          apiName: "category_id",
          label: "Category",
          type: "many_to_one",
          config: { targetModelId: category.id, onDelete: "set_null" },
        },
        // Self-relation many_to_one
        {
          apiName: "parent_id",
          label: "Parent",
          type: "many_to_one",
          config: { targetModelId: "self", onDelete: "restrict" },
        },
      ],
    });

    expect(product.fields).toHaveLength(9);

    const colsResult = await sql<{ column_name: string; data_type: string; is_nullable: string }>`
      SELECT column_name, data_type, is_nullable
      FROM information_schema.columns
      WHERE table_schema = ${product.physicalSchema}
        AND table_name = ${product.physicalTable}
      ORDER BY ordinal_position
    `.execute(db);

    const colMap = new Map(colsResult.rows.map((r) => [r.column_name, r]));
    expect(colMap.get("id")?.data_type).toBe("uuid");
    expect(colMap.get("created_at")?.is_nullable).toBe("NO");
    expect(colMap.get("updated_at")?.is_nullable).toBe("NO");
    expect(colMap.get("created_by")?.data_type).toBe("text");
    expect(colMap.get("updated_by")?.data_type).toBe("text");

    const requireField = (apiName: string): (typeof product.fields)[number] => {
      const found = product.fields.find((f) => f.apiName === apiName);
      if (!found) {
        throw new Error(`Expected field "${apiName}" to exist`);
      }
      return found;
    };

    const skuField = requireField("sku");
    const qtyField = requireField("qty");
    const priceField = requireField("price");
    const catField = requireField("category_id");
    const parentField = requireField("parent_id");

    expect(colMap.get(physicalColumnName(skuField.id))).toMatchObject({
      data_type: "text",
      is_nullable: "NO",
    });
    expect(colMap.get(physicalColumnName(qtyField.id))).toMatchObject({
      data_type: "bigint",
      is_nullable: "YES",
    });
    expect(colMap.get(physicalColumnName(priceField.id))).toMatchObject({
      data_type: "numeric",
      is_nullable: "NO",
    });

    // Check constraints in pg_constraint
    const constraintsResult = await sql<{ conname: string; contype: string; confdeltype: string }>`
      SELECT c.conname, c.contype, c.confdeltype::text
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
      WHERE n.nspname = ${product.physicalSchema}
        AND t.relname = ${product.physicalTable}
    `.execute(db);

    const byConName = new Map(constraintsResult.rows.map((r) => [r.conname, r]));
    expect(byConName.get(uqConstraintName(skuField.id))?.contype).toBe("u");
    expect(byConName.get(fkConstraintName(catField.id))).toMatchObject({
      contype: "f",
      confdeltype: "n", // SET NULL
    });
    expect(byConName.get(fkConstraintName(parentField.id))).toMatchObject({
      contype: "f",
      confdeltype: "r", // RESTRICT
    });

    // Check FK indexes in pg_indexes
    const indexesResult = await sql<{ indexname: string }>`
      SELECT indexname
      FROM pg_indexes
      WHERE schemaname = ${product.physicalSchema}
        AND tablename = ${product.physicalTable}
    `.execute(db);
    const indexNames = new Set(indexesResult.rows.map((r) => r.indexname));
    expect(indexNames.has(ixIndexName(catField.id))).toBe(true);
    expect(indexNames.has(ixIndexName(parentField.id))).toBe(true);
  });

  it("rejects nonexistent relation target, duplicate model name, and duplicate field name", async () => {
    const app = await service.createApp({ apiName: "errors_app", label: "Errors App" });

    await expect(
      service.createModel(app.id, {
        apiName: "bad_rel",
        label: "Bad Rel",
        scope: "shared",
        scope: "shared",
        fields: [
          {
            apiName: "missing_id",
            label: "Missing",
            type: "many_to_one",
            config: { targetModelId: "0000000000000000" },
          },
        ],
      }),
    ).rejects.toMatchObject({ code: "RELATION_TARGET_NOT_FOUND" });

    expect(await service.listModels(app.id)).toHaveLength(0);

    await service.createModel(app.id, {
      apiName: "dup_model",
      label: "Dup Model",
      scope: "shared",
      scope: "shared",
      fields: [],
    });

    await expect(
      service.createModel(app.id, {
        apiName: "dup_model",
        label: "Dup Model 2",
        scope: "shared",
        scope: "shared",
        fields: [],
      }),
    ).rejects.toMatchObject({ code: "MODEL_NAME_TAKEN" });

    await expect(
      service.createModel(app.id, {
        apiName: "dup_fields",
        label: "Dup Fields",
        scope: "shared",
        scope: "shared",
        fields: [
          { apiName: "title", label: "Title 1", type: "text" },
          { apiName: "title", label: "Title 2", type: "text" },
        ],
      }),
    ).rejects.toMatchObject({ code: "FIELD_NAME_TAKEN" });
  });

  it("rolls back table and all catalog rows on forced mid-DDL failure", async () => {
    const app = await service.createApp({ apiName: "rollback_models", label: "Rollback Models" });

    await expect(
      service.createModel(
        app.id,
        {
          apiName: "broken_model",
          label: "Broken",
          scope: "shared",
          scope: "shared",
          fields: [
            {
              apiName: "self_id",
              label: "Self",
              type: "many_to_one",
              config: { targetModelId: "self" },
            },
          ],
        },
        {
          onBeforeDdlStatement: async (_stmt, index) => {
            if (index === 1) {
              throw new Error("Simulated mid-DDL failure on index");
            }
          },
        },
      ),
    ).rejects.toThrow("Simulated mid-DDL failure on index");

    expect(await service.listModels(app.id)).toHaveLength(0);
    const tables = await sql<{ table_name: string }>`
      SELECT table_name FROM information_schema.tables WHERE table_schema = ${app.physicalSchema}
    `.execute(db);
    expect(tables.rows).toHaveLength(0);
  });

  it("handles two concurrent createModel calls in the same app without deadlock", async () => {
    const app = await service.createApp({ apiName: "concurrent_app", label: "Concurrent" });

    const [m1, m2] = await Promise.all([
      service.createModel(app.id, {
        apiName: "model_a",
        label: "Model A",
        scope: "shared",
        scope: "shared",
        fields: [{ apiName: "name", label: "Name", type: "text" }],
      }),
      service.createModel(app.id, {
        apiName: "model_b",
        label: "Model B",
        scope: "shared",
        scope: "shared",
        fields: [{ apiName: "count", label: "Count", type: "number" }],
      }),
    ]);

    expect(m1.apiName).toBe("model_a");
    expect(m2.apiName).toBe("model_b");
    expect(await service.listModels(app.id)).toHaveLength(2);
  });

  it("stores hostile labels safely as data with no effect on schema", async () => {
    const app = await service.createApp({ apiName: "hostile_app", label: "App ' \" ; DROP TABLE" });
    const hostileLabel = `Product '; DROP TABLE _sys_apps; -- 🚀`;
    const model = await service.createModel(app.id, {
      apiName: "safe_model",
      label: hostileLabel,
      scope: "shared",
      fields: [{ apiName: "note", label: hostileLabel, type: "text" }],
    });

    expect(model.label).toBe(hostileLabel);
    expect(model.fields[0]?.label).toBe(hostileLabel);

    // Confirm _sys_apps is intact.
    const apps = await service.listApps();
    expect(apps.some((a) => a.id === app.id)).toBe(true);
  });
});
