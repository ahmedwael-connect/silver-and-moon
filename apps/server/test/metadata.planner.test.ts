import type { DesiredFieldSpec, ModelWithFieldsDto } from "@erp/shared";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { planArchiveModel } from "../src/metadata/rebuild/modelOps.js";
import { planModelChange } from "../src/metadata/rebuild/planner.js";
import { MetadataService } from "../src/metadata/service.js";
import { seedRows } from "./helpers/seed.js";

function toDesiredFields(model: ModelWithFieldsDto): DesiredFieldSpec[] {
  return model.fields.map((f) => ({
    id: f.id,
    apiName: f.apiName,
    label: f.label,
    type: f.type,
    required: f.required,
    unique: f.unique,
    config: f.config,
  }));
}

function requireField(
  model: ModelWithFieldsDto,
  apiName: string,
): ModelWithFieldsDto["fields"][number] {
  const f = model.fields.find((x) => x.apiName === apiName);
  if (!f) {
    throw new Error(`Expected field "${apiName}" on "${model.apiName}"`);
  }
  return f;
}

describe("rebuild planner and dry run (one test per scenario)", () => {
  let container: StartedPostgreSqlContainer;
  let db: DbClient;
  let service: MetadataService;
  let appId: string;
  let targetA: ModelWithFieldsDto;
  let targetB: ModelWithFieldsDto;
  let emptyModel: ModelWithFieldsDto;
  let seeded: ModelWithFieldsDto;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17-alpine").start();
    db = createDb(container.getConnectionUri());
    await runMigrations(db);
    service = new MetadataService(db);

    const app = await service.createApp({ apiName: "plan_app", label: "Plan App" });
    appId = app.id;
    targetA = await service.createModel(appId, {
      apiName: "target_a",
      label: "Target A",
      scope: "shared",
      scope: "shared",
      fields: [{ apiName: "name", label: "Name", type: "text" }],
    });
    targetB = await service.createModel(appId, {
      apiName: "target_b",
      label: "Target B",
      scope: "shared",
      scope: "shared",
      fields: [{ apiName: "name", label: "Name", type: "text" }],
    });
    emptyModel = await service.createModel(appId, {
      apiName: "empty_model",
      label: "Empty",
      scope: "shared",
      scope: "shared",
      fields: [{ apiName: "title", label: "Title", type: "text" }],
    });
    seeded = await service.createModel(appId, {
      apiName: "seeded",
      label: "Seeded",
      scope: "shared",
      scope: "shared",
      fields: [
        { apiName: "txt", label: "Txt", type: "text" },
        { apiName: "valid_num_txt", label: "Valid Num Txt", type: "text" },
        { apiName: "req_uniq", label: "Req Uniq", type: "text", required: true, unique: true },
        { apiName: "num_col", label: "Num Col", type: "number" },
        { apiName: "dec", label: "Dec", type: "decimal", config: { precision: 8, scale: 2 } },
        { apiName: "dt_col", label: "Dt Col", type: "datetime" },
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

    await seedRows(db, seeded, [
      {
        txt: "not_int",
        valid_num_txt: "10",
        req_uniq: "U1",
        num_col: 5,
        dec: "12.34",
        dt_col: "2026-11-19T14:30:00Z",
        sel: "a",
      },
      {
        txt: "not_int",
        valid_num_txt: "20",
        req_uniq: "U2",
        num_col: 6,
        dec: "999999.99",
        dt_col: "2026-11-20T00:00:00Z",
        sel: "b",
      },
      {
        txt: null,
        valid_num_txt: "30",
        req_uniq: "U3",
        num_col: 7,
        dec: "1.00",
        dt_col: null,
        sel: "a",
      },
    ]);
  }, 60_000);

  afterAll(async () => {
    await db?.destroy();
    await container?.stop();
  });

  it("S01: add nullable field on non-empty table plans safe", async () => {
    const plan = await planModelChange(db, seeded.id, {
      apiName: seeded.apiName,
      label: seeded.label,
      fields: [
        ...toDesiredFields(seeded),
        { clientKey: "ck1", apiName: "notes", label: "Notes", type: "text" },
      ],
    });
    expect(plan.highestClass).toBe("safe");
  });

  it("S02: add required field without backfill on non-empty table plans blocked", async () => {
    const plan = await planModelChange(db, seeded.id, {
      apiName: seeded.apiName,
      label: seeded.label,
      fields: [
        ...toDesiredFields(seeded),
        { clientKey: "ck2", apiName: "req", label: "Req", type: "text", required: true },
      ],
    });
    expect(plan.highestClass).toBe("blocked");
  });

  it("S03: add required field with backfillValue plans safe", async () => {
    const plan = await planModelChange(db, seeded.id, {
      apiName: seeded.apiName,
      label: seeded.label,
      fields: [
        ...toDesiredFields(seeded),
        {
          clientKey: "ck3",
          apiName: "req",
          label: "Req",
          type: "text",
          required: true,
          backfillValue: "default",
        },
      ],
    });
    expect(plan.highestClass).toBe("safe");
  });

  it("S04: add required field on empty table plans safe without backfill", async () => {
    const plan = await planModelChange(db, emptyModel.id, {
      apiName: emptyModel.apiName,
      label: emptyModel.label,
      fields: [
        ...toDesiredFields(emptyModel),
        { clientKey: "ck4", apiName: "req", label: "Req", type: "text", required: true },
      ],
    });
    expect(plan.highestClass).toBe("safe");
  });

  it("S05: rename field label plans metadata_only with zero SQL", async () => {
    const f = requireField(seeded, "txt");
    const plan = await planModelChange(db, seeded.id, {
      apiName: seeded.apiName,
      label: seeded.label,
      fields: toDesiredFields(seeded).map((x) =>
        x.id === f.id ? { ...x, label: "New Label" } : x,
      ),
    });
    expect(plan.highestClass).toBe("metadata_only");
    expect(plan.steps[0]?.sql).toEqual([]);
  });

  it("S06: rename field apiName plans metadata_only and colliding name throws FIELD_NAME_TAKEN", async () => {
    const f = requireField(seeded, "txt");
    const plan = await planModelChange(db, seeded.id, {
      apiName: seeded.apiName,
      label: seeded.label,
      fields: toDesiredFields(seeded).map((x) => (x.id === f.id ? { ...x, apiName: "txt_v2" } : x)),
    });
    expect(plan.highestClass).toBe("metadata_only");

    await expect(
      planModelChange(db, seeded.id, {
        apiName: seeded.apiName,
        label: seeded.label,
        fields: toDesiredFields(seeded).map((x) => (x.id === f.id ? { ...x, apiName: "dec" } : x)),
      }),
    ).rejects.toMatchObject({ code: "FIELD_NAME_TAKEN" });
  });

  it("S07: reorder fields plans metadata_only", async () => {
    const fields = toDesiredFields(seeded);
    const reversed = [...fields].reverse();
    const plan = await planModelChange(db, seeded.id, {
      apiName: seeded.apiName,
      label: seeded.label,
      fields: reversed,
    });
    expect(plan.highestClass).toBe("metadata_only");
  });

  it("S08: required false to true plans blocked with sample IDs when NULLs exist and safe when zero NULLs", async () => {
    const fTxt = requireField(seeded, "txt");
    const fNum = requireField(seeded, "num_col");

    const blockedPlan = await planModelChange(db, seeded.id, {
      apiName: seeded.apiName,
      label: seeded.label,
      fields: toDesiredFields(seeded).map((x) => (x.id === fTxt.id ? { ...x, required: true } : x)),
    });
    expect(blockedPlan.highestClass).toBe("blocked");
    expect(blockedPlan.steps[0]?.preflight?.affectedRows).toBe(1);
    expect(blockedPlan.steps[0]?.preflight?.sampleRecordIds).toHaveLength(1);

    const safePlan = await planModelChange(db, seeded.id, {
      apiName: seeded.apiName,
      label: seeded.label,
      fields: toDesiredFields(seeded).map((x) => (x.id === fNum.id ? { ...x, required: true } : x)),
    });
    expect(safePlan.highestClass).toBe("safe");
  });

  it("S09: required true to false plans safe", async () => {
    const fReq = requireField(seeded, "req_uniq");
    const plan = await planModelChange(db, seeded.id, {
      apiName: seeded.apiName,
      label: seeded.label,
      fields: toDesiredFields(seeded).map((x) =>
        x.id === fReq.id ? { ...x, required: false } : x,
      ),
    });
    expect(plan.highestClass).toBe("safe");
  });

  it("S10: unique false to true plans blocked with duplicate count and safe when values are unique", async () => {
    const fTxt = requireField(seeded, "txt");
    const fNum = requireField(seeded, "num_col");

    const blockedPlan = await planModelChange(db, seeded.id, {
      apiName: seeded.apiName,
      label: seeded.label,
      fields: toDesiredFields(seeded).map((x) => (x.id === fTxt.id ? { ...x, unique: true } : x)),
    });
    expect(blockedPlan.highestClass).toBe("blocked");
    expect(blockedPlan.steps[0]?.preflight?.affectedRows).toBe(2);

    const safePlan = await planModelChange(db, seeded.id, {
      apiName: seeded.apiName,
      label: seeded.label,
      fields: toDesiredFields(seeded).map((x) => (x.id === fNum.id ? { ...x, unique: true } : x)),
    });
    expect(safePlan.highestClass).toBe("safe");
  });

  it("S11: unique true to false plans safe", async () => {
    const fReq = requireField(seeded, "req_uniq");
    const plan = await planModelChange(db, seeded.id, {
      apiName: seeded.apiName,
      label: seeded.label,
      fields: toDesiredFields(seeded).map((x) => (x.id === fReq.id ? { ...x, unique: false } : x)),
    });
    expect(plan.highestClass).toBe("safe");
  });

  it("S12: text to number with valid values plans needs_confirmation", async () => {
    const f = requireField(seeded, "valid_num_txt");
    const plan = await planModelChange(db, seeded.id, {
      apiName: seeded.apiName,
      label: seeded.label,
      fields: toDesiredFields(seeded).map((x) => (x.id === f.id ? { ...x, type: "number" } : x)),
    });
    expect(plan.highestClass).toBe("needs_confirmation");
  });

  it("S13: text to number with invalid values plans blocked", async () => {
    const f = requireField(seeded, "txt");
    const plan = await planModelChange(db, seeded.id, {
      apiName: seeded.apiName,
      label: seeded.label,
      fields: toDesiredFields(seeded).map((x) => (x.id === f.id ? { ...x, type: "number" } : x)),
    });
    expect(plan.highestClass).toBe("blocked");
  });

  it("S14: number to decimal and decimal to number plan needs_confirmation with rounded count", async () => {
    const fNum = requireField(seeded, "num_col");
    const fDec = requireField(seeded, "dec");

    const p1 = await planModelChange(db, seeded.id, {
      apiName: seeded.apiName,
      label: seeded.label,
      fields: toDesiredFields(seeded).map((x) =>
        x.id === fNum.id ? { ...x, type: "decimal", config: { precision: 10, scale: 2 } } : x,
      ),
    });
    expect(p1.highestClass).toBe("needs_confirmation");

    const p2 = await planModelChange(db, seeded.id, {
      apiName: seeded.apiName,
      label: seeded.label,
      fields: toDesiredFields(seeded).map((x) =>
        x.id === fDec.id ? { ...x, type: "number", config: {} } : x,
      ),
    });
    expect(p2.highestClass).toBe("needs_confirmation");
    expect(p2.steps[0]?.preflight?.affectedRows).toBe(2);
  });

  it("S15: datetime to date plans needs_confirmation and reports truncated rows", async () => {
    const fDt = requireField(seeded, "dt_col");
    const plan = await planModelChange(db, seeded.id, {
      apiName: seeded.apiName,
      label: seeded.label,
      fields: toDesiredFields(seeded).map((x) => (x.id === fDt.id ? { ...x, type: "date" } : x)),
    });
    expect(plan.highestClass).toBe("needs_confirmation");
    expect(plan.steps[0]?.preflight?.affectedRows).toBe(1);
  });

  it("S16: decimal narrowing plans blocked on overflow and needs_confirmation without overflow", async () => {
    const fDec = requireField(seeded, "dec");
    const blocked = await planModelChange(db, seeded.id, {
      apiName: seeded.apiName,
      label: seeded.label,
      fields: toDesiredFields(seeded).map((x) =>
        x.id === fDec.id ? { ...x, config: { precision: 5, scale: 2 } } : x,
      ),
    });
    expect(blocked.highestClass).toBe("blocked");

    const allowed = await planModelChange(db, seeded.id, {
      apiName: seeded.apiName,
      label: seeded.label,
      fields: toDesiredFields(seeded).map((x) =>
        x.id === fDec.id ? { ...x, config: { precision: 8, scale: 1 } } : x,
      ),
    });
    expect(allowed.highestClass).toBe("needs_confirmation");
  });

  it("S17: select add option plans metadata_only and remove in-use option plans needs_confirmation", async () => {
    const fSel = requireField(seeded, "sel");
    const addOpt = await planModelChange(db, seeded.id, {
      apiName: seeded.apiName,
      label: seeded.label,
      fields: toDesiredFields(seeded).map((x) =>
        x.id === fSel.id
          ? {
              ...x,
              config: {
                options: [
                  { value: "a", label: "A" },
                  { value: "b", label: "B" },
                  { value: "c", label: "C" },
                ],
              },
            }
          : x,
      ),
    });
    expect(addOpt.highestClass).toBe("metadata_only");

    const removeOpt = await planModelChange(db, seeded.id, {
      apiName: seeded.apiName,
      label: seeded.label,
      fields: toDesiredFields(seeded).map((x) =>
        x.id === fSel.id ? { ...x, config: { options: [{ value: "a", label: "A" }] } } : x,
      ),
    });
    expect(removeOpt.highestClass).toBe("needs_confirmation");
  });

  it("S18: drop field plans destructive", async () => {
    const fTxt = requireField(seeded, "txt");
    const plan = await planModelChange(db, seeded.id, {
      apiName: seeded.apiName,
      label: seeded.label,
      fields: toDesiredFields(seeded).filter((x) => x.id !== fTxt.id),
    });
    expect(plan.highestClass).toBe("destructive");
  });

  it("S19: drop many_to_one field plans destructive", async () => {
    const fRel = requireField(seeded, "rel_id");
    const plan = await planModelChange(db, seeded.id, {
      apiName: seeded.apiName,
      label: seeded.label,
      fields: toDesiredFields(seeded).filter((x) => x.id !== fRel.id),
    });
    expect(plan.highestClass).toBe("destructive");
  });

  it("S20: change relation onDelete restrict to set_null plans safe", async () => {
    const fRel = requireField(seeded, "rel_id");
    const plan = await planModelChange(db, seeded.id, {
      apiName: seeded.apiName,
      label: seeded.label,
      fields: toDesiredFields(seeded).map((x) =>
        x.id === fRel.id
          ? { ...x, config: { targetModelId: targetA.id, onDelete: "set_null" } }
          : x,
      ),
    });
    expect(plan.highestClass).toBe("safe");
  });

  it("S21: change relation target plans needs_confirmation when all null and blocked when non-null refs exist", async () => {
    const fRel = requireField(seeded, "rel_id");
    const needsConfirm = await planModelChange(db, seeded.id, {
      apiName: seeded.apiName,
      label: seeded.label,
      fields: toDesiredFields(seeded).map((x) =>
        x.id === fRel.id
          ? { ...x, config: { targetModelId: targetB.id, onDelete: "restrict" } }
          : x,
      ),
    });
    expect(needsConfirm.highestClass).toBe("needs_confirmation");

    const refRow = await seedRows(db, targetA, [{ name: "T1" }]);
    const refModel = await service.createModel(appId, {
      apiName: "ref_model",
      label: "Ref",
      scope: "shared",
      scope: "shared",
      fields: [
        {
          apiName: "t_id",
          label: "T",
          type: "many_to_one",
          config: { targetModelId: targetA.id, onDelete: "restrict" },
        },
      ],
    });
    await seedRows(db, refModel, [{ t_id: refRow[0] }]);
    const blocked = await planModelChange(db, refModel.id, {
      apiName: refModel.apiName,
      label: refModel.label,
      fields: [
        {
          id: refModel.fields[0]?.id,
          apiName: "t_id",
          label: "T",
          type: "many_to_one",
          config: { targetModelId: targetB.id, onDelete: "restrict" },
        },
      ],
    });
    expect(blocked.highestClass).toBe("blocked");
  });

  it("S22: archive referenced model plans blocked and unreferenced model plans destructive", async () => {
    const blocked = await planArchiveModel(db, targetA.id);
    expect(blocked.highestClass).toBe("blocked");

    const allowed = await planArchiveModel(db, emptyModel.id);
    expect(allowed.highestClass).toBe("destructive");
  });

  it("S23: rename model apiName plans metadata_only", async () => {
    const plan = await planModelChange(db, seeded.id, {
      apiName: "seeded_v2",
      label: seeded.label,
      fields: toDesiredFields(seeded),
    });
    expect(plan.highestClass).toBe("metadata_only");
  });

  it("S26: dry run writes nothing (runs inside SET TRANSACTION READ ONLY)", async () => {
    const plan = await db.transaction().execute(async (trx) => {
      await sql`SET TRANSACTION READ ONLY`.execute(trx);
      return planModelChange(trx, seeded.id, {
        apiName: "seeded_ro",
        label: "Seeded RO",
        fields: [
          ...toDesiredFields(seeded),
          { clientKey: "ck_ro", apiName: "extra", label: "Extra", type: "boolean" },
        ],
      });
    });
    expect(plan.isNoop).toBe(false);
  });

  it("S30: multi-op change set takes highest class", async () => {
    const fTxt = requireField(seeded, "txt");
    const fValid = requireField(seeded, "valid_num_txt");
    const plan = await planModelChange(db, seeded.id, {
      apiName: seeded.apiName,
      label: "Seeded Multi",
      fields: [
        ...toDesiredFields(seeded)
          .filter((x) => x.id !== fTxt.id)
          .map((x) => (x.id === fValid.id ? { ...x, type: "number" as const } : x)),
        { clientKey: "ck_m", apiName: "added", label: "Added", type: "boolean" },
      ],
    });
    expect(plan.highestClass).toBe("destructive");
  });

  it("S31: no-op desired state sets isNoop", async () => {
    const plan = await planModelChange(db, seeded.id, {
      apiName: seeded.apiName,
      label: seeded.label,
      fields: toDesiredFields(seeded),
    });
    expect(plan.isNoop).toBe(true);
    expect(plan.steps).toEqual([]);
  });

  it("S33: unsupported conversion text to many_to_one plans blocked with UNSUPPORTED_CONVERSION", async () => {
    const fTxt = requireField(seeded, "txt");
    const plan = await planModelChange(db, seeded.id, {
      apiName: seeded.apiName,
      label: seeded.label,
      fields: toDesiredFields(seeded).map((x) =>
        x.id === fTxt.id ? { ...x, type: "many_to_one", config: { targetModelId: targetA.id } } : x,
      ),
    });
    expect(plan.highestClass).toBe("blocked");
    expect(plan.steps[0]?.blockedReason).toContain("UNSUPPORTED_CONVERSION");
  });

  it("Hash determinism: same inputs produce identical planHash", async () => {
    const spec = {
      apiName: seeded.apiName,
      label: seeded.label,
      fields: [
        ...toDesiredFields(seeded),
        { clientKey: "ck_h", apiName: "h", label: "H", type: "text" as const },
      ],
    };
    const p1 = await planModelChange(db, seeded.id, spec);
    const p2 = await planModelChange(db, seeded.id, spec);
    expect(p1.planHash).toBe(p2.planHash);
  });
});
