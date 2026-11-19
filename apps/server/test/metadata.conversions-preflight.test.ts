import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { MetadataError } from "../src/metadata/errors.js";
import { findConversion, getConversionOrThrow } from "../src/metadata/rebuild/conversions.js";
import { checkDuplicateValues, checkNullRows } from "../src/metadata/rebuild/preflight.js";
import { MetadataService } from "../src/metadata/service.js";

describe("conversion registry and preflight queries", () => {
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

  it("returns registry entries for allowed pairs and UNSUPPORTED_CONVERSION for disallowed pairs", () => {
    expect(findConversion("text", "number")).not.toBeNull();
    expect(findConversion("decimal", "decimal")).not.toBeNull();
    expect(findConversion("datetime", "date")).not.toBeNull();

    expect(() => getConversionOrThrow("text", "many_to_one")).toThrowError(MetadataError);
    expect(() => getConversionOrThrow("many_to_one", "text")).toThrowError(MetadataError);
    expect(() => getConversionOrThrow("boolean", "number")).toThrowError(MetadataError);
  });

  it("runs read-only preflight checks against seeded good and bad rows", async () => {
    const app = await service.createApp({ apiName: "preflight_app", label: "Preflight" });
    const model = await service.createModel(app.id, {
      apiName: "sample",
      label: "Sample",
      scope: "shared",
      scope: "shared",
      fields: [
        { apiName: "txt_num", label: "TxtNum", type: "text" },
        {
          apiName: "dec_val",
          label: "DecVal",
          type: "decimal",
          config: { precision: 8, scale: 2 },
        },
        { apiName: "dt_val", label: "DtVal", type: "datetime" },
      ],
    });

    const [fTxt, fDec, fDt] = model.fields;
    if (!fTxt || !fDec || !fDt) {
      throw new Error("Expected 3 fields");
    }
    const tableRef = { schema: model.physicalSchema, table: model.physicalTable };

    await sql`
      INSERT INTO ${sql.id(model.physicalSchema)}.${sql.id(model.physicalTable)}
        (${sql.id(fTxt.physicalColumn)}, ${sql.id(fDec.physicalColumn)}, ${sql.id(fDt.physicalColumn)})
      VALUES
        ('42', 12.50, '2026-11-19T00:00:00Z'),
        ('not-a-number', 100.00, '2026-11-19T14:30:00Z'),
        ('42', 999999.99, NULL)
    `.execute(db);

    const results = await db.transaction().execute(async (trx) => {
      await sql`SET TRANSACTION READ ONLY`.execute(trx);

      const textToNum = await findConversion("text", "number")?.runPreflight?.(
        trx,
        tableRef,
        fTxt.physicalColumn,
        { fromConfig: {}, toConfig: {} },
      );

      const decToNum = await findConversion("decimal", "number")?.runPreflight?.(
        trx,
        tableRef,
        fDec.physicalColumn,
        { fromConfig: { precision: 8, scale: 2 }, toConfig: {} },
      );

      const decNarrow = await findConversion("decimal", "decimal")?.runPreflight?.(
        trx,
        tableRef,
        fDec.physicalColumn,
        { fromConfig: { precision: 8, scale: 2 }, toConfig: { precision: 5, scale: 2 } },
      );

      const dtToDate = await findConversion("datetime", "date")?.runPreflight?.(
        trx,
        tableRef,
        fDt.physicalColumn,
        { fromConfig: {}, toConfig: {} },
      );

      const nullCheck = await checkNullRows(trx, tableRef, fDt.physicalColumn);
      const dupCheck = await checkDuplicateValues(trx, tableRef, fTxt.physicalColumn);

      return { textToNum, decToNum, decNarrow, dtToDate, nullCheck, dupCheck };
    });

    expect(results.textToNum).toMatchObject({ passed: false, affectedRows: 1 });
    expect(results.textToNum?.sampleRecordIds).toHaveLength(1);

    expect(results.decToNum).toMatchObject({ passed: true, affectedRows: 2 }); // 12.50 and 999999.99 have fractions
    expect(results.decNarrow).toMatchObject({ passed: false, affectedRows: 1 }); // 999999.99 overflows numeric(5,2)
    expect(results.dtToDate).toMatchObject({ passed: true, affectedRows: 1 }); // 14:30:00Z truncated
    expect(results.nullCheck).toMatchObject({ passed: false, affectedRows: 1 });
    expect(results.dupCheck).toMatchObject({ passed: false, affectedRows: 2 }); // two '42' rows
  });
});
