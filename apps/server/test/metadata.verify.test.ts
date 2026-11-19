import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { physicalColumnName } from "../src/metadata/ids.js";
import { MetadataService } from "../src/metadata/service.js";
import { verifyAll, verifyModel } from "../src/metadata/verify.js";

describe("drift verifier (integration)", () => {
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

  it("reports clean on healthy state and executes strictly read-only", async () => {
    const app = await service.createApp({ apiName: "verify_app", label: "Verify App" });
    const model = await service.createModel(app.id, {
      apiName: "item",
      label: "Item",
      scope: "shared",
      scope: "shared",
      fields: [
        { apiName: "code", label: "Code", type: "text", required: true, unique: true },
        {
          apiName: "amount",
          label: "Amount",
          type: "decimal",
          config: { precision: 10, scale: 2 },
        },
        {
          apiName: "parent_id",
          label: "Parent",
          type: "many_to_one",
          config: { targetModelId: "self", onDelete: "restrict" },
        },
      ],
    });

    const report = await db.transaction().execute(async (trx) => {
      await sql`SET TRANSACTION READ ONLY`.execute(trx);
      return verifyModel(trx, model.id);
    });

    expect(report.clean).toBe(true);
    expect(report.discrepancies).toEqual([]);

    const allReports = await verifyAll(db);
    expect(allReports.every((r) => r.clean)).toBe(true);
  });

  it("detects dropped column, altered type, and dropped table", async () => {
    const app = await service.createApp({ apiName: "tamper_app", label: "Tamper App" });
    const model = await service.createModel(app.id, {
      apiName: "widget",
      label: "Widget",
      scope: "shared",
      scope: "shared",
      fields: [
        { apiName: "name", label: "Name", type: "text", required: true },
        { apiName: "count", label: "Count", type: "number" },
      ],
    });

    const [nameField, countField] = model.fields;
    if (!nameField || !countField) {
      throw new Error("Expected 2 fields on widget model");
    }
    const nameCol = physicalColumnName(nameField.id);
    const countCol = physicalColumnName(countField.id);
    const qualifiedTable = sql`${sql.id(model.physicalSchema)}.${sql.id(model.physicalTable)}`;

    // Alter count column type from bigint -> text, and drop name column.
    await sql`ALTER TABLE ${qualifiedTable} ALTER COLUMN ${sql.id(countCol)} TYPE text`.execute(db);
    await sql`ALTER TABLE ${qualifiedTable} DROP COLUMN ${sql.id(nameCol)}`.execute(db);

    const afterColTamper = await verifyModel(db, model.id);
    expect(afterColTamper.clean).toBe(false);
    expect(afterColTamper.discrepancies).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "missing_column", actual: "missing" }),
        expect.objectContaining({ kind: "type_mismatch", expected: "bigint", actual: "text" }),
      ]),
    );

    // Drop the whole table.
    await sql`DROP TABLE ${qualifiedTable}`.execute(db);
    const afterTableDrop = await verifyModel(db, model.id);
    expect(afterTableDrop.clean).toBe(false);
    expect(afterTableDrop.discrepancies).toEqual([
      {
        kind: "missing_table",
        target: `${model.physicalSchema}.${model.physicalTable}`,
        expected: "exists",
        actual: "missing",
      },
    ]);
  });
});
