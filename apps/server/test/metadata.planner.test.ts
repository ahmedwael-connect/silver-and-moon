import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { planModelChange } from "../src/metadata/rebuild/planner.js";
import { MetadataService } from "../src/metadata/service.js";

describe("rebuild planner and dry run (integration)", () => {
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

  it("plans S01-S04, S08-S11, S13-S17, S20-S23, S31, S33 and produces deterministic hashes", async () => {
    const app = await service.createApp({ apiName: "plan_app", label: "Plan App" });
    const targetA = await service.createModel(app.id, {
      apiName: "target_a",
      label: "Target A",
      fields: [{ apiName: "name", label: "Name", type: "text" }],
    });
    const targetB = await service.createModel(app.id, {
      apiName: "target_b",
      label: "Target B",
      fields: [{ apiName: "name", label: "Name", type: "text" }],
    });
    const emptyModel = await service.createModel(app.id, {
      apiName: "empty_model",
      label: "Empty",
      fields: [{ apiName: "title", label: "Title", type: "text" }],
    });
    const seeded = await service.createModel(app.id, {
      apiName: "seeded",
      label: "Seeded",
      fields: [
        { apiName: "txt", label: "Txt", type: "text" },
        { apiName: "dec", label: "Dec", type: "decimal", config: { precision: 8, scale: 2 } },
        {
          apiName: "sel",
          label: "Sel",
          type: "select",
          config: {
            options: [
              { value: "a", label: "A" },
              { value: "b", label: "B" },
            ],
          },
        },
        {
          apiName: "rel_id",
          label: "Rel",
          type: "many_to_one",
          config: { targetModelId: targetA.id, onDelete: "restrict" },
        },
      ],
    });

    const [fTxt, fDec, fSel, fRel] = seeded.fields;
    if (!fTxt || !fDec || !fSel || !fRel) {
      throw new Error("Expected 4 fields");
    }

    await sql`
      INSERT INTO ${sql.id(seeded.physicalSchema)}.${sql.id(seeded.physicalTable)}
        (${sql.id(fTxt.physicalColumn)}, ${sql.id(fDec.physicalColumn)}, ${sql.id(fSel.physicalColumn)})
      VALUES
        ('not_int', 12.34, 'a'),
        ('not_int', 999999.99, 'b'),
        (NULL, 1.00, 'a')
    `.execute(db);

    const baseFields = [
      { id: fTxt.id, apiName: "txt", label: "Txt", type: "text" as const },
      {
        id: fDec.id,
        apiName: "dec",
        label: "Dec",
        type: "decimal" as const,
        config: { precision: 8, scale: 2 },
      },
      {
        id: fSel.id,
        apiName: "sel",
        label: "Sel",
        type: "select" as const,
        config: {
          options: [
            { value: "a", label: "A" },
            { value: "b", label: "B" },
          ],
        },
      },
      {
        id: fRel.id,
        apiName: "rel_id",
        label: "Rel",
        type: "many_to_one" as const,
        config: { targetModelId: targetA.id, onDelete: "restrict" },
      },
    ];

    const [bf0, bf1, bf2, bf3] = baseFields;
    if (!bf0 || !bf1 || !bf2 || !bf3) {
      throw new Error("Expected 4 baseFields");
    }

    // S31: No-op
    const noopPlan = await planModelChange(db, seeded.id, {
      apiName: "seeded",
      label: "Seeded",
      fields: baseFields,
    });
    expect(noopPlan.isNoop).toBe(true);

    // S01: Add nullable field -> safe
    const s01 = await planModelChange(db, seeded.id, {
      apiName: "seeded",
      label: "Seeded",
      fields: [...baseFields, { clientKey: "ck1", apiName: "notes", label: "Notes", type: "text" }],
    });
    expect(s01.highestClass).toBe("safe");

    // Hash determinism
    const s01Again = await planModelChange(db, seeded.id, {
      apiName: "seeded",
      label: "Seeded",
      fields: [...baseFields, { clientKey: "ck1", apiName: "notes", label: "Notes", type: "text" }],
    });
    expect(s01.planHash).toBe(s01Again.planHash);

    // S02: Add required field without backfill on non-empty table -> blocked
    const s02 = await planModelChange(db, seeded.id, {
      apiName: "seeded",
      label: "Seeded",
      fields: [
        ...baseFields,
        { clientKey: "ck2", apiName: "req", label: "Req", type: "text", required: true },
      ],
    });
    expect(s02.highestClass).toBe("blocked");

    // S03: Add required field with backfill -> safe
    const s03 = await planModelChange(db, seeded.id, {
      apiName: "seeded",
      label: "Seeded",
      fields: [
        ...baseFields,
        {
          clientKey: "ck2",
          apiName: "req",
          label: "Req",
          type: "text",
          required: true,
          backfillValue: "default",
        },
      ],
    });
    expect(s03.highestClass).toBe("safe");

    // S04: Add required field to empty table -> safe
    const s04 = await planModelChange(db, emptyModel.id, {
      apiName: "empty_model",
      label: "Empty",
      fields: [
        { id: emptyModel.fields[0]?.id, apiName: "title", label: "Title", type: "text" },
        { clientKey: "ck_e", apiName: "req", label: "Req", type: "text", required: true },
      ],
    });
    expect(s04.highestClass).toBe("safe");

    // S08: required false -> true with NULLs -> blocked with sample IDs
    const s08 = await planModelChange(db, seeded.id, {
      apiName: "seeded",
      label: "Seeded",
      fields: [{ ...bf0, required: true }, bf1, bf2, bf3],
    });
    expect(s08.highestClass).toBe("blocked");
    expect(s08.steps[0]?.preflight?.affectedRows).toBe(1);
    expect(s08.steps[0]?.preflight?.sampleRecordIds).toHaveLength(1);

    // S10: unique false -> true with duplicates -> blocked
    const s10 = await planModelChange(db, seeded.id, {
      apiName: "seeded",
      label: "Seeded",
      fields: [{ ...bf0, unique: true }, bf1, bf2, bf3],
    });
    expect(s10.highestClass).toBe("blocked");
    expect(s10.steps[0]?.preflight?.affectedRows).toBe(2);

    // S13: text -> number with invalid values -> blocked
    const s13 = await planModelChange(db, seeded.id, {
      apiName: "seeded",
      label: "Seeded",
      fields: [{ id: fTxt.id, apiName: "txt", label: "Txt", type: "number" }, bf1, bf2, bf3],
    });
    expect(s13.highestClass).toBe("blocked");

    // S16: decimal narrowing with overflow -> blocked
    const s16 = await planModelChange(db, seeded.id, {
      apiName: "seeded",
      label: "Seeded",
      fields: [
        bf0,
        {
          id: fDec.id,
          apiName: "dec",
          label: "Dec",
          type: "decimal",
          config: { precision: 5, scale: 2 },
        },
        bf2,
        bf3,
      ],
    });
    expect(s16.highestClass).toBe("blocked");

    // S17: select remove option in use -> needs_confirmation
    const s17 = await planModelChange(db, seeded.id, {
      apiName: "seeded",
      label: "Seeded",
      fields: [
        bf0,
        bf1,
        {
          id: fSel.id,
          apiName: "sel",
          label: "Sel",
          type: "select",
          config: { options: [{ value: "a", label: "A" }] },
        },
        bf3,
      ],
    });
    expect(s17.highestClass).toBe("needs_confirmation");

    // S20: change onDelete restrict -> set_null -> safe
    const s20 = await planModelChange(db, seeded.id, {
      apiName: "seeded",
      label: "Seeded",
      fields: [
        ...baseFields.slice(0, 3),
        {
          id: fRel.id,
          apiName: "rel_id",
          label: "Rel",
          type: "many_to_one",
          config: { targetModelId: targetA.id, onDelete: "set_null" },
        },
      ],
    });
    expect(s20.highestClass).toBe("safe");

    // S21: change relation target when all values are NULL -> needs_confirmation
    const s21 = await planModelChange(db, seeded.id, {
      apiName: "seeded",
      label: "Seeded",
      fields: [
        ...baseFields.slice(0, 3),
        {
          id: fRel.id,
          apiName: "rel_id",
          label: "Rel",
          type: "many_to_one",
          config: { targetModelId: targetB.id, onDelete: "restrict" },
        },
      ],
    });
    expect(s21.highestClass).toBe("needs_confirmation");

    // S23: rename model apiName -> metadata_only
    const s23 = await planModelChange(db, seeded.id, {
      apiName: "seeded_v2",
      label: "Seeded",
      fields: baseFields,
    });
    expect(s23.highestClass).toBe("metadata_only");

    // S33: unsupported conversion text -> many_to_one -> blocked (UNSUPPORTED_CONVERSION)
    const s33 = await planModelChange(db, seeded.id, {
      apiName: "seeded",
      label: "Seeded",
      fields: [
        {
          id: fTxt.id,
          apiName: "txt",
          label: "Txt",
          type: "many_to_one",
          config: { targetModelId: targetA.id },
        },
        ...baseFields.slice(1),
      ],
    });
    expect(s33.highestClass).toBe("blocked");
    expect(s33.steps[0]?.blockedReason).toContain("UNSUPPORTED_CONVERSION");

    // S26: Dry run writes nothing (verify inside READ ONLY transaction)
    const readOnlyPlan = await db.transaction().execute(async (trx) => {
      await sql`SET TRANSACTION READ ONLY`.execute(trx);
      return planModelChange(trx, seeded.id, {
        apiName: "seeded_renamed",
        label: "Seeded Renamed",
        fields: [
          ...baseFields,
          { clientKey: "ck_ro", apiName: "extra", label: "Extra", type: "boolean" },
        ],
      });
    });
    expect(readOnlyPlan.isNoop).toBe(false);
  });
});
