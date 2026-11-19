import type { DesiredFieldSpec } from "@erp/shared";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { applyModelChange } from "../src/metadata/rebuild/executor.js";
import { applyArchiveModel, planArchiveModel } from "../src/metadata/rebuild/modelOps.js";
import {
  archiveColumnName,
  archiveTableName,
  planModelChange,
} from "../src/metadata/rebuild/planner.js";
import { MetadataService } from "../src/metadata/service.js";
import { verifyAll, verifyModel } from "../src/metadata/verify.js";
import { countRows, fetchAllRows, seedRows } from "./helpers/seed.js";

function toDesiredFields(
  fields: Awaited<ReturnType<MetadataService["getModel"]>>["fields"],
): DesiredFieldSpec[] {
  return fields.map((f) => ({
    id: f.id,
    apiName: f.apiName,
    label: f.label,
    type: f.type,
    required: f.required,
    unique: f.unique,
    config: f.config,
  }));
}

describe("M2 Gate: end-to-end model evolution on seeded data", () => {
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

  it("evolves inventory.product safely across 5 plan/apply cycles and archives an unused model", async () => {
    const inventory = await service.createApp({ apiName: "inventory", label: "Inventory" });

    let product = await service.createModel(inventory.id, {
      apiName: "product",
      label: "Product",
      scope: "shared",
      scope: "shared",
      fields: [
        { apiName: "sku", label: "SKU", type: "text", required: true, unique: true },
        { apiName: "qty_text", label: "Qty Text", type: "text" },
        { apiName: "legacy_code", label: "Legacy Code", type: "text" },
      ],
    });

    const unusedModel = await service.createModel(inventory.id, {
      apiName: "legacy_note",
      label: "Legacy Note",
      scope: "shared",
      scope: "shared",
      fields: [{ apiName: "body", label: "Body", type: "text" }],
    });

    await seedRows(db, product, [
      { sku: "SKU-1", qty_text: "10", legacy_code: "L-1" },
      { sku: "SKU-2", qty_text: "25", legacy_code: "L-2" },
    ]);
    await seedRows(db, unusedModel, [{ body: "Keep this note archived" }]);

    // Cycle 1: Add required field with backfillValue
    const spec1 = {
      apiName: "product",
      label: "Product",
      fields: [
        ...toDesiredFields(product.fields),
        {
          clientKey: "ck_active",
          apiName: "active",
          label: "Active",
          type: "boolean" as const,
          required: true,
          backfillValue: true,
        },
      ],
    };
    const plan1 = await planModelChange(db, product.id, spec1);
    expect(plan1.highestClass).toBe("safe");
    product = (await applyModelChange(db, product.id, spec1, plan1.planHash)).model;
    expect(await countRows(db, product)).toBe(2);
    expect((await verifyModel(db, product.id)).clean).toBe(true);

    // Cycle 2: Convert qty_text (text) -> number
    const qtyField = product.fields.find((f) => f.apiName === "qty_text");
    if (!qtyField) {
      throw new Error("Expected qty_text");
    }
    const spec2 = {
      apiName: "product",
      label: "Product",
      fields: toDesiredFields(product.fields).map((f) =>
        f.id === qtyField.id ? { ...f, type: "number" as const } : f,
      ),
    };
    const plan2 = await planModelChange(db, product.id, spec2);
    expect(plan2.highestClass).toBe("needs_confirmation");
    product = (await applyModelChange(db, product.id, spec2, plan2.planHash, "needs_confirmation"))
      .model;
    const rows2 = await fetchAllRows(db, product);
    expect(Number(rows2[0]?.[qtyField.physicalColumn])).toBe(10);
    expect((await verifyModel(db, product.id)).clean).toBe(true);

    // Cycle 3: Rename qty_text -> stock_qty (metadata_only)
    const spec3 = {
      apiName: "product",
      label: "Product",
      fields: toDesiredFields(product.fields).map((f) =>
        f.id === qtyField.id ? { ...f, apiName: "stock_qty", label: "Stock Qty" } : f,
      ),
    };
    const plan3 = await planModelChange(db, product.id, spec3);
    expect(plan3.highestClass).toBe("metadata_only");
    product = (await applyModelChange(db, product.id, spec3, plan3.planHash)).model;
    expect(product.fields.some((f) => f.apiName === "stock_qty")).toBe(true);
    expect((await verifyModel(db, product.id)).clean).toBe(true);

    // Cycle 4: Drop obsolete legacy_code (destructive -> archived to z_)
    const legacyField = product.fields.find((f) => f.apiName === "legacy_code");
    if (!legacyField) {
      throw new Error("Expected legacy_code");
    }
    const spec4 = {
      apiName: "product",
      label: "Product",
      fields: toDesiredFields(product.fields).filter((f) => f.id !== legacyField.id),
    };
    const plan4 = await planModelChange(db, product.id, spec4);
    expect(plan4.highestClass).toBe("destructive");
    product = (await applyModelChange(db, product.id, spec4, plan4.planHash, "destructive")).model;
    expect(product.fields.some((f) => f.apiName === "legacy_code")).toBe(false);
    const rows4 = await fetchAllRows(db, product);
    expect(rows4[0]?.[archiveColumnName(legacyField.id, product.revision)]).toBe("L-1");
    expect((await verifyModel(db, product.id)).clean).toBe(true);

    // Cycle 5: Archive unused model
    const archivePlan = await planArchiveModel(db, unusedModel.id);
    expect(archivePlan.highestClass).toBe("destructive");
    const archivedResult = await applyArchiveModel(
      db,
      unusedModel.id,
      archivePlan.planHash,
      "destructive",
    );
    expect(archivedResult.model.status).toBe("archived");

    const zmTable = archiveTableName(unusedModel.id, archivedResult.model.revision);
    const archivedRows = await sql<Record<string, unknown>>`
      SELECT * FROM ${sql.id(unusedModel.physicalSchema)}.${sql.id(zmTable)}
    `.execute(db);
    expect(archivedRows.rows).toHaveLength(1);

    const allReports = await verifyAll(db);
    expect(allReports.every((r) => r.clean)).toBe(true);
  });
});
