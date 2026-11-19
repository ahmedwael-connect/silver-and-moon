import type { DesiredFieldSpec } from "@erp/shared";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { sql } from "kysely";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { applyModelChange } from "../src/metadata/rebuild/executor.js";
import { archiveColumnName, planModelChange } from "../src/metadata/rebuild/planner.js";
import { MetadataService } from "../src/metadata/service.js";
import { verifyModel } from "../src/metadata/verify.js";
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

describe("rebuild executor (integration)", () => {
  let container: StartedPostgreSqlContainer;
  let db: DbClient;
  let service: MetadataService;
  const executedSqlLog: string[] = [];

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17-alpine").start();
    db = createDb(container.getConnectionUri());
    await runMigrations(db);
    service = new MetadataService(db);
  }, 60_000);

  afterAll(async () => {
    // Assert no executed DDL ever ran DROP COLUMN or DROP TABLE.
    for (const stmt of executedSqlLog) {
      expect(stmt.toUpperCase()).not.toContain("DROP COLUMN");
      expect(stmt.toUpperCase()).not.toContain("DROP TABLE");
    }
    await db?.destroy();
    await container?.stop();
  });

  it("applies S03 backfill (including hostile string), S12 text->number, S14 decimal->number, S15 datetime->date, S18/S19 drop/archive, and S30 multi-op", async () => {
    const app = await service.createApp({ apiName: "exec_app", label: "Exec App" });
    const category = await service.createModel(app.id, {
      apiName: "category",
      label: "Category",
      fields: [{ apiName: "name", label: "Name", type: "text", required: true }],
    });
    const catIds = await seedRows(db, category, [{ name: "Hardware" }]);
    const catId = catIds[0];
    if (!catId) {
      throw new Error("Expected category row");
    }

    let model = await service.createModel(app.id, {
      apiName: "item",
      label: "Item",
      fields: [
        { apiName: "title", label: "Title", type: "text", required: true },
        { apiName: "qty_txt", label: "Qty Txt", type: "text" },
        {
          apiName: "amount",
          label: "Amount",
          type: "decimal",
          config: { precision: 10, scale: 2 },
        },
        { apiName: "logged_at", label: "Logged", type: "datetime" },
        {
          apiName: "cat_id",
          label: "Category",
          type: "many_to_one",
          config: { targetModelId: category.id, onDelete: "restrict" },
        },
        { apiName: "obsolete", label: "Obsolete", type: "text" },
      ],
    });

    await seedRows(db, model, [
      {
        title: "Bolt",
        qty_txt: " 42 ",
        amount: "10.60",
        logged_at: "2026-11-19T15:30:00Z",
        cat_id: catId,
        obsolete: "keep_archived_data",
      },
      {
        title: "Nut",
        qty_txt: "7",
        amount: "3.00",
        logged_at: "2026-11-20T00:00:00Z",
        cat_id: catId,
        obsolete: "second_archived",
      },
    ]);

    const initialCount = await countRows(db, model);
    expect(initialCount).toBe(2);

    // S03 + S34: Add required field with hostile backfillValue -> stored safely as data
    const hostileBackfill = "'; DROP TABLE _sys_apps; --";
    const addBackfillSpec = {
      apiName: model.apiName,
      label: model.label,
      fields: [
        ...toDesiredFields(model.fields),
        {
          clientKey: "ck_notes",
          apiName: "notes",
          label: "Notes",
          type: "text" as const,
          required: true,
          backfillValue: hostileBackfill,
        },
      ],
    };
    const p1 = await planModelChange(db, model.id, addBackfillSpec);
    expect(p1.highestClass).toBe("safe");
    const r1 = await applyModelChange(db, model.id, addBackfillSpec, p1.planHash, undefined, {
      onSqlExecuted: (s) => executedSqlLog.push(s),
    });
    model = r1.model;
    const notesField = model.fields.find((f) => f.apiName === "notes");
    if (!notesField) {
      throw new Error("Expected notes field");
    }
    const rowsAfterBackfill = await fetchAllRows(db, model);
    expect(rowsAfterBackfill[0]?.[notesField.physicalColumn]).toBe(hostileBackfill);
    expect(await countRows(db, model)).toBe(initialCount);
    expect((await verifyModel(db, model.id)).clean).toBe(true);

    const requireField = (apiName: string): NonNullable<typeof notesField> => {
      const found = model.fields.find((f) => f.apiName === apiName);
      if (!found) {
        throw new Error(`Expected field "${apiName}"`);
      }
      return found;
    };

    // S30: Multi-op (S12 text->number + S14 decimal->number + S15 datetime->date + S18/S19 drop cat_id & obsolete + rename title->name)
    const fTitle = requireField("title");
    const fQty = requireField("qty_txt");
    const fAmt = requireField("amount");
    const fDt = requireField("logged_at");
    const fObs = requireField("obsolete");

    const multiSpec = {
      apiName: "item",
      label: "Item",
      fields: [
        { id: fTitle.id, apiName: "name", label: "Name", type: "text" as const, required: true },
        { id: fQty.id, apiName: "qty", label: "Qty", type: "number" as const },
        { id: fAmt.id, apiName: "amount", label: "Amount", type: "number" as const },
        { id: fDt.id, apiName: "logged_on", label: "Logged On", type: "date" as const },
        {
          id: notesField.id,
          apiName: "notes",
          label: "Notes",
          type: "text" as const,
          required: true,
        },
      ],
    };

    const p2 = await planModelChange(db, model.id, multiSpec);
    expect(p2.highestClass).toBe("destructive");

    // S25: Applying destructive without acknowledge fails with ACKNOWLEDGEMENT_REQUIRED
    await expect(applyModelChange(db, model.id, multiSpec, p2.planHash)).rejects.toMatchObject({
      code: "ACKNOWLEDGEMENT_REQUIRED",
    });

    const r2 = await applyModelChange(db, model.id, multiSpec, p2.planHash, "destructive", {
      onSqlExecuted: (s) => executedSqlLog.push(s),
    });
    model = r2.model;

    expect(await countRows(db, model)).toBe(initialCount);
    expect((await verifyModel(db, model.id)).clean).toBe(true);

    const rowsAfterMulti = await fetchAllRows(db, model);
    expect(Number(rowsAfterMulti[0]?.[fQty.physicalColumn])).toBe(42);
    expect(Number(rowsAfterMulti[0]?.[fAmt.physicalColumn])).toBe(11); // 10.60 rounded -> 11
    // Archived obsolete data preserved in z_<id>_<rev>
    const archObsCol = archiveColumnName(fObs.id, model.revision);
    expect(rowsAfterMulti[0]?.[archObsCol]).toBe("keep_archived_data");

    // Reuse dropped field name "obsolete"
    const reuseSpec = {
      apiName: "item",
      label: "Item",
      fields: [
        ...toDesiredFields(model.fields),
        {
          clientKey: "ck_reuse",
          apiName: "obsolete",
          label: "Obsolete Reused",
          type: "boolean" as const,
        },
      ],
    };
    const p3 = await planModelChange(db, model.id, reuseSpec);
    const r3 = await applyModelChange(db, model.id, reuseSpec, p3.planHash, undefined, {
      onSqlExecuted: (s) => executedSqlLog.push(s),
    });
    expect(r3.model.fields.some((f) => f.apiName === "obsolete" && f.type === "boolean")).toBe(
      true,
    );
    expect((await verifyModel(db, model.id)).clean).toBe(true);
  });

  it("enforces S24 stale plan, S27 atomicity, S28 lock timeout, S29 post-apply drift, and S32 concurrency", async () => {
    const app = await service.createApp({ apiName: "safety_app", label: "Safety App" });
    const model = await service.createModel(app.id, {
      apiName: "widget",
      label: "Widget",
      fields: [{ apiName: "name", label: "Name", type: "text", required: true }],
    });
    await seedRows(db, model, [{ name: "w1" }]);
    const fName = model.fields[0];
    if (!fName) {
      throw new Error("Expected name field");
    }

    const specA = {
      apiName: "widget",
      label: "Widget A",
      fields: [
        { id: fName.id, apiName: "name", label: "Name", type: "text" as const, required: true },
      ],
    };
    const specB = {
      apiName: "widget",
      label: "Widget B",
      fields: [
        { id: fName.id, apiName: "name", label: "Name", type: "text" as const, required: true },
        { clientKey: "ck_extra", apiName: "extra", label: "Extra", type: "text" as const },
      ],
    };

    const planA = await planModelChange(db, model.id, specA);
    const planB = await planModelChange(db, model.id, specB);

    // S27: Atomicity on forced step failure
    await expect(
      applyModelChange(db, model.id, specB, planB.planHash, undefined, {
        onBeforeStep: async () => {
          throw new Error("Simulated mid-apply failure");
        },
      }),
    ).rejects.toThrow("Simulated mid-apply failure");
    expect((await service.getModel(model.id)).revision).toBe(1);
    expect((await service.getModel(model.id)).fields).toHaveLength(1);

    // S29: Post-apply drift rollback
    await expect(
      applyModelChange(db, model.id, specB, planB.planHash, undefined, {
        onBeforeVerify: async (trx) => {
          // Simulate an executor bug by dropping the newly added column before verifyModel.
          const extraId = planB.steps[0]?.targetFieldId ?? "";
          await sql`ALTER TABLE ${sql.id(model.physicalSchema)}.${sql.id(model.physicalTable)} DROP COLUMN ${sql.id(`f_${extraId}`)}`.execute(
            trx,
          );
        },
      }),
    ).rejects.toMatchObject({ code: "POST_APPLY_DRIFT" });
    expect((await service.getModel(model.id)).revision).toBe(1);

    // S28: Lock timeout when another connection holds ACCESS EXCLUSIVE lock
    const rawPool = new Pool({ connectionString: container.getConnectionUri() });
    const lockClient = await rawPool.connect();
    try {
      await lockClient.query("BEGIN");
      await lockClient.query(
        `LOCK TABLE "${model.physicalSchema}"."${model.physicalTable}" IN ACCESS EXCLUSIVE MODE`,
      );

      await expect(
        applyModelChange(db, model.id, specB, planB.planHash, undefined, {
          lockTimeoutMs: 200,
        }),
      ).rejects.toMatchObject({ code: "LOCK_TIMEOUT" });

      await lockClient.query("ROLLBACK");
    } finally {
      lockClient.release();
      await rawPool.end();
    }

    // S32: Concurrent applies -> one succeeds, one gets PLAN_STALE
    const [resA, resB] = await Promise.allSettled([
      applyModelChange(db, model.id, specA, planA.planHash),
      applyModelChange(db, model.id, specB, planB.planHash),
    ]);
    const fulfilled = [resA, resB].filter((r) => r.status === "fulfilled");
    const rejected = [resA, resB].filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    if (rejected[0]?.status === "rejected") {
      expect(rejected[0].reason).toMatchObject({ code: "PLAN_STALE" });
    }

    // S24: Applying stale planA again fails with PLAN_STALE
    await expect(applyModelChange(db, model.id, specA, planA.planHash)).rejects.toMatchObject({
      code: "PLAN_STALE",
    });
  });
});
