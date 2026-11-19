import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { generateId } from "../src/metadata/ids.js";
import { MetadataService } from "../src/metadata/service.js";
import { verifyModel } from "../src/metadata/verify.js";

describe("003_rebuild_support migration and verifier refactor (integration)", () => {
  let container: StartedPostgreSqlContainer;
  let db: DbClient;
  let service: MetadataService;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17-alpine").start();
    db = createDb(container.getConnectionUri());
    await runMigrations(db);
    // Verify idempotency.
    await runMigrations(db);
    service = new MetadataService(db);
  }, 60_000);

  afterAll(async () => {
    await db?.destroy();
    await container?.stop();
  });

  it("creates _sys_archives, _sys_change_log, and _sys_models.revision", async () => {
    const tables = await sql<{ table_name: string }>`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name IN ('_sys_archives', '_sys_change_log')
      ORDER BY table_name
    `.execute(db);

    expect(tables.rows.map((r) => r.table_name)).toEqual(["_sys_archives", "_sys_change_log"]);

    const revCol = await sql<{ column_name: string }>`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = '_sys_models'
        AND column_name = 'revision'
    `.execute(db);

    expect(revCol.rows).toHaveLength(1);
  });

  it("allows reusing api_name when the previous field is archived, but rejects two active fields", async () => {
    const app = await service.createApp({ apiName: "reuse_app", label: "Reuse App" });
    const model = await service.createModel(app.id, {
      apiName: "item",
      label: "Item",
      scope: "shared",
      scope: "shared",
      fields: [{ apiName: "code", label: "Code", type: "text" }],
    });

    const oldField = model.fields[0];
    if (!oldField) {
      throw new Error("Expected initial field");
    }

    // Mark the first field archived.
    await db
      .updateTable("_sys_fields")
      .set({ status: "archived" })
      .where("id", "=", oldField.id)
      .execute();

    // Inserting a new active field with the same api_name must succeed.
    const newFieldId = generateId();
    await expect(
      db
        .insertInto("_sys_fields")
        .values({
          id: newFieldId,
          model_id: model.id,
          api_name: "code",
          label: "Code v2",
          type: "number",
          position: 1,
          status: "active",
        })
        .execute(),
    ).resolves.toBeDefined();

    // Inserting a second active field with the same api_name must be rejected.
    await expect(
      db
        .insertInto("_sys_fields")
        .values({
          id: generateId(),
          model_id: model.id,
          api_name: "code",
          label: "Code dup",
          type: "text",
          position: 2,
          status: "active",
        })
        .execute(),
    ).rejects.toThrow();
  });

  it("verifier ignores archived fields and archived models inside a read-only transaction", async () => {
    const app = await service.createApp({ apiName: "arch_verify", label: "Arch Verify" });
    const model = await service.createModel(app.id, {
      apiName: "entry",
      label: "Entry",
      scope: "shared",
      scope: "shared",
      fields: [
        { apiName: "keep_me", label: "Keep", type: "text" },
        { apiName: "archive_me", label: "Archive", type: "text" },
      ],
    });

    const archivedField = model.fields.find((f) => f.apiName === "archive_me");
    if (!archivedField) {
      throw new Error("Expected archive_me field");
    }

    await db
      .updateTable("_sys_fields")
      .set({ status: "archived" })
      .where("id", "=", archivedField.id)
      .execute();

    // Even if the live column was renamed to z_..., verifier ignores archived fields and reports clean.
    await sql`ALTER TABLE ${sql.id(model.physicalSchema)}.${sql.id(model.physicalTable)} RENAME COLUMN ${sql.id(archivedField.physicalColumn)} TO ${sql.id(`z_${archivedField.id}_2`)}`.execute(
      db,
    );

    const report = await db.transaction().execute(async (trx) => {
      await sql`SET TRANSACTION READ ONLY`.execute(trx);
      return verifyModel(trx, model.id);
    });
    expect(report.clean).toBe(true);

    // Mark model archived; verifier skips it cleanly even after table rename to zm_...
    await db
      .updateTable("_sys_models")
      .set({ status: "archived" })
      .where("id", "=", model.id)
      .execute();

    const archivedReport = await verifyModel(db, model.id);
    expect(archivedReport.clean).toBe(true);
  });
});
