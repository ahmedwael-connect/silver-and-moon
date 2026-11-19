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
import { verifyAll, verifyModel } from "../src/metadata/verify.js";

describe("M1 Gate: metadata catalog -> physical Postgres tables", () => {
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

  it("creates inventory app, product (all 8 types) and stock_move, verifies drift-free, and inspects physical schema", async () => {
    // 1. Create app "inventory"
    const inventory = await service.createApp({
      apiName: "inventory",
      label: "Inventory",
    });
    expect(inventory.physicalSchema).toBe(`a_${inventory.id}`);

    // 2. Create "product" with all 8 field types (including self-relation)
    const product = await service.createModel(inventory.id, {
      apiName: "product",
      label: "Product",
      scope: "shared",
      scope: "shared",
      fields: [
        { apiName: "sku", label: "SKU", type: "text", required: true, unique: true },
        { apiName: "reorder_qty", label: "Reorder Qty", type: "number" },
        {
          apiName: "unit_price",
          label: "Unit Price",
          type: "decimal",
          required: true,
          config: { precision: 12, scale: 4 },
        },
        { apiName: "is_active", label: "Active", type: "boolean", required: true },
        { apiName: "launch_date", label: "Launch Date", type: "date" },
        { apiName: "discontinued_at", label: "Discontinued At", type: "datetime" },
        {
          apiName: "product_type",
          label: "Product Type",
          type: "select",
          required: true,
          config: {
            options: [
              { value: "storable", label: "Storable" },
              { value: "consumable", label: "Consumable" },
              { value: "service", label: "Service" },
            ],
          },
        },
        {
          apiName: "parent_product_id",
          label: "Parent Product",
          type: "many_to_one",
          config: { targetModelId: "self", onDelete: "set_null" },
        },
      ],
    });

    // 3. Create "stock_move" referencing "product"
    const stockMove = await service.createModel(inventory.id, {
      apiName: "stock_move",
      label: "Stock Move",
      scope: "shared",
      scope: "shared",
      fields: [
        {
          apiName: "product_id",
          label: "Product",
          type: "many_to_one",
          required: true,
          config: { targetModelId: product.id, onDelete: "restrict" },
        },
        {
          apiName: "quantity",
          label: "Quantity",
          type: "decimal",
          required: true,
          config: { precision: 14, scale: 3 },
        },
      ],
    });

    // 4. Verify with drift verifier
    expect((await verifyModel(db, product.id)).clean).toBe(true);
    expect((await verifyModel(db, stockMove.id)).clean).toBe(true);
    const allReports = await verifyAll(db);
    expect(allReports).toHaveLength(2);
    expect(allReports.every((r) => r.clean)).toBe(true);

    // 5. Inspect physical Postgres schema directly
    const schemaCheck = await sql<{ schema_name: string }>`
      SELECT schema_name FROM information_schema.schemata WHERE schema_name = ${inventory.physicalSchema}
    `.execute(db);
    expect(schemaCheck.rows).toHaveLength(1);

    const productCols = await sql<{ column_name: string; data_type: string }>`
      SELECT column_name, data_type
      FROM information_schema.columns
      WHERE table_schema = ${product.physicalSchema} AND table_name = ${product.physicalTable}
    `.execute(db);
    // 5 system columns + 8 user fields = 13 columns
    expect(productCols.rows).toHaveLength(13);

    const skuField = product.fields.find((f) => f.apiName === "sku");
    const moveProductField = stockMove.fields.find((f) => f.apiName === "product_id");
    expect(skuField).toBeDefined();
    expect(moveProductField).toBeDefined();

    if (skuField && moveProductField) {
      expect(productCols.rows.some((c) => c.column_name === physicalColumnName(skuField.id))).toBe(
        true,
      );

      const moveConstraints = await sql<{ conname: string; contype: string }>`
        SELECT c.conname, c.contype::text
        FROM pg_constraint c
        JOIN pg_class t ON t.oid = c.conrelid
        JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = ${stockMove.physicalSchema} AND t.relname = ${stockMove.physicalTable}
      `.execute(db);
      expect(
        moveConstraints.rows.some(
          (c) => c.conname === fkConstraintName(moveProductField.id) && c.contype === "f",
        ),
      ).toBe(true);

      const productConstraints = await sql<{ conname: string; contype: string }>`
        SELECT c.conname, c.contype::text
        FROM pg_constraint c
        JOIN pg_class t ON t.oid = c.conrelid
        JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = ${product.physicalSchema} AND t.relname = ${product.physicalTable}
      `.execute(db);
      expect(
        productConstraints.rows.some(
          (c) => c.conname === uqConstraintName(skuField.id) && c.contype === "u",
        ),
      ).toBe(true);

      const moveIndexes = await sql<{ indexname: string }>`
        SELECT indexname FROM pg_indexes
        WHERE schemaname = ${stockMove.physicalSchema} AND tablename = ${stockMove.physicalTable}
      `.execute(db);
      expect(moveIndexes.rows.some((i) => i.indexname === ixIndexName(moveProductField.id))).toBe(
        true,
      );
    }
  });
});
