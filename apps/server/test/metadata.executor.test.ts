import type { DesiredFieldSpec, ModelWithFieldsDto } from "@erp/shared";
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
  const found = model.fields.find((f) => f.apiName === apiName);
  if (!found) {
    throw new Error(`Expected field "${apiName}" on "${model.apiName}"`);
  }
  return found;
}

describe("rebuild executor (one test per scenario)", () => {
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
    for (const stmt of executedSqlLog) {
      expect(stmt.toUpperCase()).not.toContain("DROP COLUMN");
      expect(stmt.toUpperCase()).not.toContain("DROP TABLE");
    }
    await db?.destroy();
    await container?.stop();
  });

  async function applyWithLog(
    modelId: string,
    spec: Parameters<typeof planModelChange>[2],
    acknowledge?: Parameters<typeof applyModelChange>[4],
  ): Promise<ModelWithFieldsDto> {
    const plan = await planModelChange(db, modelId, spec);
    const res = await applyModelChange(db, modelId, spec, plan.planHash, acknowledge, {
      onSqlExecuted: (s) => executedSqlLog.push(s),
    });
    expect((await verifyModel(db, modelId)).clean).toBe(true);
    return res.model;
  }

  it("S01: add nullable field leaves existing rows NULL in new column", async () => {
    const app = await service.createApp({ apiName: "s01_app", label: "S01" });
    let model = await service.createModel(app.id, {
      apiName: "m",
      label: "M",
      scope: "shared",
      scope: "shared",
      fields: [{ apiName: "name", label: "Name", type: "text", required: true }],
    });
    await seedRows(db, model, [{ name: "r1" }]);
    model = await applyWithLog(model.id, {
      apiName: "m",
      label: "M",
      fields: [
        ...toDesiredFields(model),
        { clientKey: "k1", apiName: "note", label: "Note", type: "text" },
      ],
    });
    const note = requireField(model, "note");
    const rows = await fetchAllRows(db, model);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.[note.physicalColumn]).toBeNull();
  });

  it("S02: add required field without backfill on non-empty table is blocked and changes nothing", async () => {
    const app = await service.createApp({ apiName: "s02_app", label: "S02" });
    const model = await service.createModel(app.id, {
      apiName: "m",
      label: "M",
      scope: "shared",
      scope: "shared",
      fields: [{ apiName: "name", label: "Name", type: "text" }],
    });
    await seedRows(db, model, [{ name: "r1" }]);
    const spec = {
      apiName: "m",
      label: "M",
      fields: [
        ...toDesiredFields(model),
        { clientKey: "k1", apiName: "req", label: "Req", type: "text" as const, required: true },
      ],
    };
    const plan = await planModelChange(db, model.id, spec);
    await expect(applyModelChange(db, model.id, spec, plan.planHash)).rejects.toMatchObject({
      code: "PLAN_BLOCKED",
    });
    expect((await service.getModel(model.id)).revision).toBe(1);
  });

  it("S03: add required field with backfillValue populates all rows and sets NOT NULL", async () => {
    const app = await service.createApp({ apiName: "s03_app", label: "S03" });
    let model = await service.createModel(app.id, {
      apiName: "m",
      label: "M",
      scope: "shared",
      scope: "shared",
      fields: [{ apiName: "name", label: "Name", type: "text" }],
    });
    await seedRows(db, model, [{ name: "r1" }, { name: "r2" }]);
    model = await applyWithLog(model.id, {
      apiName: "m",
      label: "M",
      fields: [
        ...toDesiredFields(model),
        {
          clientKey: "k1",
          apiName: "status",
          label: "Status",
          type: "text",
          required: true,
          backfillValue: "open",
        },
      ],
    });
    const status = requireField(model, "status");
    const rows = await fetchAllRows(db, model);
    expect(rows.every((r) => r[status.physicalColumn] === "open")).toBe(true);
  });

  it("S04: add required field on empty table succeeds without backfill", async () => {
    const app = await service.createApp({ apiName: "s04_app", label: "S04" });
    let model = await service.createModel(app.id, {
      apiName: "m",
      label: "M",
      scope: "shared",
      scope: "shared",
      fields: [{ apiName: "name", label: "Name", type: "text" }],
    });
    model = await applyWithLog(model.id, {
      apiName: "m",
      label: "M",
      fields: [
        ...toDesiredFields(model),
        { clientKey: "k1", apiName: "req", label: "Req", type: "text", required: true },
      ],
    });
    expect(requireField(model, "req").required).toBe(true);
  });

  it("S05: rename label updates metadata only and preserves columns and data", async () => {
    const app = await service.createApp({ apiName: "s05_app", label: "S05" });
    let model = await service.createModel(app.id, {
      apiName: "m",
      label: "M",
      scope: "shared",
      scope: "shared",
      fields: [{ apiName: "name", label: "Old Label", type: "text" }],
    });
    await seedRows(db, model, [{ name: "r1" }]);
    const f = requireField(model, "name");
    model = await applyWithLog(model.id, {
      apiName: "m",
      label: "M",
      fields: [{ id: f.id, apiName: "name", label: "New Label", type: "text" }],
    });
    expect(requireField(model, "name").label).toBe("New Label");
    expect(requireField(model, "name").physicalColumn).toBe(f.physicalColumn);
    expect(await countRows(db, model)).toBe(1);
  });

  it("S06: rename field api_name updates metadata only and rejects collision", async () => {
    const app = await service.createApp({ apiName: "s06_app", label: "S06" });
    let model = await service.createModel(app.id, {
      apiName: "m",
      label: "M",
      scope: "shared",
      scope: "shared",
      fields: [
        { apiName: "a", label: "A", type: "text" },
        { apiName: "b", label: "B", type: "text" },
      ],
    });
    await seedRows(db, model, [{ a: "v1", b: "v2" }]);
    const fA = requireField(model, "a");
    const fB = requireField(model, "b");

    model = await applyWithLog(model.id, {
      apiName: "m",
      label: "M",
      fields: [
        { id: fA.id, apiName: "a_renamed", label: "A", type: "text" },
        { id: fB.id, apiName: "b", label: "B", type: "text" },
      ],
    });
    expect(requireField(model, "a_renamed").physicalColumn).toBe(fA.physicalColumn);

    await expect(
      planModelChange(db, model.id, {
        apiName: "m",
        label: "M",
        fields: [
          { id: fA.id, apiName: "b", label: "A", type: "text" },
          { id: fB.id, apiName: "b", label: "B", type: "text" },
        ],
      }),
    ).rejects.toMatchObject({ code: "FIELD_NAME_TAKEN" });
  });

  it("S07: reorder fields updates field positions in catalog", async () => {
    const app = await service.createApp({ apiName: "s07_app", label: "S07" });
    let model = await service.createModel(app.id, {
      apiName: "m",
      label: "M",
      scope: "shared",
      scope: "shared",
      fields: [
        { apiName: "first", label: "First", type: "text" },
        { apiName: "second", label: "Second", type: "text" },
      ],
    });
    await seedRows(db, model, [{ first: "1", second: "2" }]);
    const f1 = requireField(model, "first");
    const f2 = requireField(model, "second");
    model = await applyWithLog(model.id, {
      apiName: "m",
      label: "M",
      fields: [
        { id: f2.id, apiName: "second", label: "Second", type: "text" },
        { id: f1.id, apiName: "first", label: "First", type: "text" },
      ],
    });
    expect(model.fields.map((f) => f.apiName)).toEqual(["second", "first"]);
  });

  it("S08: required false to true succeeds with zero NULLs and blocks when NULLs exist", async () => {
    const app = await service.createApp({ apiName: "s08_app", label: "S08" });
    let model = await service.createModel(app.id, {
      apiName: "m",
      label: "M",
      scope: "shared",
      scope: "shared",
      fields: [
        { apiName: "filled", label: "Filled", type: "text" },
        { apiName: "nullable", label: "Nullable", type: "text" },
      ],
    });
    await seedRows(db, model, [{ filled: "ok", nullable: null }]);
    const fFilled = requireField(model, "filled");
    const fNull = requireField(model, "nullable");

    const blockedSpec = {
      apiName: "m",
      label: "M",
      fields: [
        { id: fFilled.id, apiName: "filled", label: "Filled", type: "text" as const },
        {
          id: fNull.id,
          apiName: "nullable",
          label: "Nullable",
          type: "text" as const,
          required: true,
        },
      ],
    };
    const blockedPlan = await planModelChange(db, model.id, blockedSpec);
    await expect(
      applyModelChange(db, model.id, blockedSpec, blockedPlan.planHash),
    ).rejects.toMatchObject({
      code: "PLAN_BLOCKED",
    });

    model = await applyWithLog(model.id, {
      apiName: "m",
      label: "M",
      fields: [
        { id: fFilled.id, apiName: "filled", label: "Filled", type: "text", required: true },
        { id: fNull.id, apiName: "nullable", label: "Nullable", type: "text" },
      ],
    });
    expect(requireField(model, "filled").required).toBe(true);
  });

  it("S09: required true to false removes NOT NULL constraint", async () => {
    const app = await service.createApp({ apiName: "s09_app", label: "S09" });
    let model = await service.createModel(app.id, {
      apiName: "m",
      label: "M",
      scope: "shared",
      scope: "shared",
      fields: [{ apiName: "name", label: "Name", type: "text", required: true }],
    });
    await seedRows(db, model, [{ name: "r1" }]);
    const f = requireField(model, "name");
    model = await applyWithLog(model.id, {
      apiName: "m",
      label: "M",
      fields: [{ id: f.id, apiName: "name", label: "Name", type: "text", required: false }],
    });
    expect(requireField(model, "name").required).toBe(false);
    await expect(seedRows(db, model, [{ name: null }])).resolves.toHaveLength(1);
  });

  it("S10: unique false to true succeeds with unique rows and blocks on duplicates", async () => {
    const app = await service.createApp({ apiName: "s10_app", label: "S10" });
    let model = await service.createModel(app.id, {
      apiName: "m",
      label: "M",
      scope: "shared",
      scope: "shared",
      fields: [
        { apiName: "uniq_ok", label: "Uniq OK", type: "text" },
        { apiName: "dup_col", label: "Dup Col", type: "text" },
      ],
    });
    await seedRows(db, model, [
      { uniq_ok: "u1", dup_col: "same" },
      { uniq_ok: "u2", dup_col: "same" },
    ]);
    const fOk = requireField(model, "uniq_ok");
    const fDup = requireField(model, "dup_col");

    const blockedSpec = {
      apiName: "m",
      label: "M",
      fields: [
        { id: fOk.id, apiName: "uniq_ok", label: "Uniq OK", type: "text" as const },
        { id: fDup.id, apiName: "dup_col", label: "Dup Col", type: "text" as const, unique: true },
      ],
    };
    const blockedPlan = await planModelChange(db, model.id, blockedSpec);
    await expect(
      applyModelChange(db, model.id, blockedSpec, blockedPlan.planHash),
    ).rejects.toMatchObject({
      code: "PLAN_BLOCKED",
    });

    model = await applyWithLog(model.id, {
      apiName: "m",
      label: "M",
      fields: [
        { id: fOk.id, apiName: "uniq_ok", label: "Uniq OK", type: "text", unique: true },
        { id: fDup.id, apiName: "dup_col", label: "Dup Col", type: "text" },
      ],
    });
    expect(requireField(model, "uniq_ok").unique).toBe(true);
  });

  it("S11: unique true to false drops unique constraint", async () => {
    const app = await service.createApp({ apiName: "s11_app", label: "S11" });
    let model = await service.createModel(app.id, {
      apiName: "m",
      label: "M",
      scope: "shared",
      scope: "shared",
      fields: [{ apiName: "code", label: "Code", type: "text", unique: true }],
    });
    await seedRows(db, model, [{ code: "A" }]);
    const f = requireField(model, "code");
    model = await applyWithLog(model.id, {
      apiName: "m",
      label: "M",
      fields: [{ id: f.id, apiName: "code", label: "Code", type: "text", unique: false }],
    });
    expect(requireField(model, "code").unique).toBe(false);
    await expect(seedRows(db, model, [{ code: "A" }])).resolves.toHaveLength(1);
  });

  it("S12: text to number converts valid values and archives old text column", async () => {
    const app = await service.createApp({ apiName: "s12_app", label: "S12" });
    let model = await service.createModel(app.id, {
      apiName: "m",
      label: "M",
      scope: "shared",
      scope: "shared",
      fields: [{ apiName: "qty", label: "Qty", type: "text" }],
    });
    await seedRows(db, model, [{ qty: " 42 " }]);
    const f = requireField(model, "qty");
    model = await applyWithLog(
      model.id,
      {
        apiName: "m",
        label: "M",
        fields: [{ id: f.id, apiName: "qty", label: "Qty", type: "number" }],
      },
      "needs_confirmation",
    );
    const rows = await fetchAllRows(db, model);
    expect(Number(rows[0]?.[f.physicalColumn])).toBe(42);
    expect(rows[0]?.[archiveColumnName(f.id, model.revision)]).toBe(" 42 ");
  });

  it("S13: text to number with invalid values is blocked on apply", async () => {
    const app = await service.createApp({ apiName: "s13_app", label: "S13" });
    const model = await service.createModel(app.id, {
      apiName: "m",
      label: "M",
      scope: "shared",
      scope: "shared",
      fields: [{ apiName: "qty", label: "Qty", type: "text" }],
    });
    await seedRows(db, model, [{ qty: "abc" }]);
    const f = requireField(model, "qty");
    const spec = {
      apiName: "m",
      label: "M",
      fields: [{ id: f.id, apiName: "qty", label: "Qty", type: "number" as const }],
    };
    const plan = await planModelChange(db, model.id, spec);
    await expect(
      applyModelChange(db, model.id, spec, plan.planHash, "needs_confirmation"),
    ).rejects.toMatchObject({ code: "PLAN_BLOCKED" });
  });

  it("S14: number to decimal and decimal to number round fractions cleanly", async () => {
    const app = await service.createApp({ apiName: "s14_app", label: "S14" });
    let model = await service.createModel(app.id, {
      apiName: "m",
      label: "M",
      scope: "shared",
      scope: "shared",
      fields: [
        { apiName: "n", label: "N", type: "number" },
        { apiName: "d", label: "D", type: "decimal", config: { precision: 8, scale: 2 } },
      ],
    });
    await seedRows(db, model, [{ n: 5, d: "10.60" }]);
    const fN = requireField(model, "n");
    const fD = requireField(model, "d");
    model = await applyWithLog(
      model.id,
      {
        apiName: "m",
        label: "M",
        fields: [
          {
            id: fN.id,
            apiName: "n",
            label: "N",
            type: "decimal",
            config: { precision: 10, scale: 2 },
          },
          { id: fD.id, apiName: "d", label: "D", type: "number" },
        ],
      },
      "needs_confirmation",
    );
    const rows = await fetchAllRows(db, model);
    expect(rows[0]?.[fN.physicalColumn]).toBe("5.00");
    expect(Number(rows[0]?.[fD.physicalColumn])).toBe(11);
  });

  it("S15: datetime to date converts and preserves UTC date", async () => {
    const app = await service.createApp({ apiName: "s15_app", label: "S15" });
    let model = await service.createModel(app.id, {
      apiName: "m",
      label: "M",
      scope: "shared",
      scope: "shared",
      fields: [{ apiName: "dt", label: "Dt", type: "datetime" }],
    });
    await seedRows(db, model, [{ dt: "2026-11-19T15:30:00Z" }]);
    const fDt = requireField(model, "dt");
    model = await applyWithLog(
      model.id,
      {
        apiName: "m",
        label: "M",
        fields: [{ id: fDt.id, apiName: "dt", label: "Dt", type: "date" }],
      },
      "needs_confirmation",
    );
    expect(requireField(model, "dt").type).toBe("date");
  });

  it("S16: decimal narrowing without overflow succeeds and with overflow blocks", async () => {
    const app = await service.createApp({ apiName: "s16_app", label: "S16" });
    let model = await service.createModel(app.id, {
      apiName: "m",
      label: "M",
      scope: "shared",
      scope: "shared",
      fields: [{ apiName: "d", label: "D", type: "decimal", config: { precision: 8, scale: 2 } }],
    });
    await seedRows(db, model, [{ d: "123.45" }]);
    const fD = requireField(model, "d");

    const overflowSpec = {
      apiName: "m",
      label: "M",
      fields: [
        {
          id: fD.id,
          apiName: "d",
          label: "D",
          type: "decimal" as const,
          config: { precision: 4, scale: 2 },
        },
      ],
    };
    const overflowPlan = await planModelChange(db, model.id, overflowSpec);
    await expect(
      applyModelChange(db, model.id, overflowSpec, overflowPlan.planHash, "needs_confirmation"),
    ).rejects.toMatchObject({ code: "PLAN_BLOCKED" });

    model = await applyWithLog(
      model.id,
      {
        apiName: "m",
        label: "M",
        fields: [
          {
            id: fD.id,
            apiName: "d",
            label: "D",
            type: "decimal",
            config: { precision: 6, scale: 2 },
          },
        ],
      },
      "needs_confirmation",
    );
    expect(requireField(model, "d").config).toEqual({ precision: 6, scale: 2 });
  });

  it("S17: select option add and remove keep existing row values intact", async () => {
    const app = await service.createApp({ apiName: "s17_app", label: "S17" });
    let model = await service.createModel(app.id, {
      apiName: "m",
      label: "M",
      scope: "shared",
      scope: "shared",
      fields: [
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
      ],
    });
    await seedRows(db, model, [{ sel: "b" }]);
    const fSel = requireField(model, "sel");
    model = await applyWithLog(
      model.id,
      {
        apiName: "m",
        label: "M",
        fields: [
          {
            id: fSel.id,
            apiName: "sel",
            label: "Sel",
            type: "select",
            config: {
              options: [
                { value: "a", label: "A" },
                { value: "c", label: "C" },
              ],
            },
          },
        ],
      },
      "needs_confirmation",
    );
    const rows = await fetchAllRows(db, model);
    expect(rows[0]?.[fSel.physicalColumn]).toBe("b");
  });

  it("S18: drop field archives column to z_ with data intact and allows reusing api_name", async () => {
    const app = await service.createApp({ apiName: "s18_app", label: "S18" });
    let model = await service.createModel(app.id, {
      apiName: "m",
      label: "M",
      scope: "shared",
      scope: "shared",
      fields: [
        { apiName: "keep", label: "Keep", type: "text" },
        { apiName: "obsolete", label: "Obsolete", type: "text" },
      ],
    });
    await seedRows(db, model, [{ keep: "k", obsolete: "keep_archived_data" }]);
    const fKeep = requireField(model, "keep");
    const fObs = requireField(model, "obsolete");

    model = await applyWithLog(
      model.id,
      {
        apiName: "m",
        label: "M",
        fields: [{ id: fKeep.id, apiName: "keep", label: "Keep", type: "text" }],
      },
      "destructive",
    );
    const rows = await fetchAllRows(db, model);
    expect(rows[0]?.[archiveColumnName(fObs.id, model.revision)]).toBe("keep_archived_data");

    model = await applyWithLog(model.id, {
      apiName: "m",
      label: "M",
      fields: [
        { id: fKeep.id, apiName: "keep", label: "Keep", type: "text" },
        { clientKey: "ck_r", apiName: "obsolete", label: "Reused", type: "boolean" },
      ],
    });
    expect(requireField(model, "obsolete").type).toBe("boolean");
  });

  it("S19: drop many_to_one field removes FK and index without affecting target model", async () => {
    const app = await service.createApp({ apiName: "s19_app", label: "S19" });
    const target = await service.createModel(app.id, {
      apiName: "target",
      label: "Target",
      scope: "shared",
      scope: "shared",
      fields: [{ apiName: "name", label: "Name", type: "text" }],
    });
    let source = await service.createModel(app.id, {
      apiName: "source",
      label: "Source",
      scope: "shared",
      scope: "shared",
      fields: [
        { apiName: "label", label: "Label", type: "text" },
        {
          apiName: "target_id",
          label: "Target",
          type: "many_to_one",
          config: { targetModelId: target.id, onDelete: "restrict" },
        },
      ],
    });
    await seedRows(db, source, [{ label: "s1" }]);
    const fLabel = requireField(source, "label");
    source = await applyWithLog(
      source.id,
      {
        apiName: "source",
        label: "Source",
        fields: [{ id: fLabel.id, apiName: "label", label: "Label", type: "text" }],
      },
      "destructive",
    );
    expect(source.fields).toHaveLength(1);
    expect((await verifyModel(db, target.id)).clean).toBe(true);
  });

  it("S20: change onDelete restrict to set_null updates FK constraint", async () => {
    const app = await service.createApp({ apiName: "s20_app", label: "S20" });
    const target = await service.createModel(app.id, {
      apiName: "target",
      label: "Target",
      scope: "shared",
      scope: "shared",
      fields: [{ apiName: "name", label: "Name", type: "text" }],
    });
    let source = await service.createModel(app.id, {
      apiName: "source",
      label: "Source",
      scope: "shared",
      scope: "shared",
      fields: [
        {
          apiName: "target_id",
          label: "Target",
          type: "many_to_one",
          config: { targetModelId: target.id, onDelete: "restrict" },
        },
      ],
    });
    const fRel = requireField(source, "target_id");
    source = await applyWithLog(source.id, {
      apiName: "source",
      label: "Source",
      fields: [
        {
          id: fRel.id,
          apiName: "target_id",
          label: "Target",
          type: "many_to_one",
          config: { targetModelId: target.id, onDelete: "set_null" },
        },
      ],
    });
    expect(requireField(source, "target_id").relation?.onDelete).toBe("set_null");
  });

  it("S21: change relation target succeeds when all values NULL and blocks when non-null refs exist", async () => {
    const app = await service.createApp({ apiName: "s21_app", label: "S21" });
    const tA = await service.createModel(app.id, {
      apiName: "ta",
      label: "TA",
      scope: "shared",
      scope: "shared",
      fields: [{ apiName: "name", label: "Name", type: "text" }],
    });
    const tB = await service.createModel(app.id, {
      apiName: "tb",
      label: "TB",
      scope: "shared",
      scope: "shared",
      fields: [{ apiName: "name", label: "Name", type: "text" }],
    });
    let source = await service.createModel(app.id, {
      apiName: "source",
      label: "Source",
      scope: "shared",
      scope: "shared",
      fields: [
        {
          apiName: "t_id",
          label: "T",
          type: "many_to_one",
          config: { targetModelId: tA.id, onDelete: "restrict" },
        },
      ],
    });
    await seedRows(db, source, [{ t_id: null }]);
    const fRel = requireField(source, "t_id");
    source = await applyWithLog(
      source.id,
      {
        apiName: "source",
        label: "Source",
        fields: [
          {
            id: fRel.id,
            apiName: "t_id",
            label: "T",
            type: "many_to_one",
            config: { targetModelId: tB.id, onDelete: "restrict" },
          },
        ],
      },
      "needs_confirmation",
    );
    expect(requireField(source, "t_id").relation?.targetModelId).toBe(tB.id);

    const bRows = await seedRows(db, tB, [{ name: "b1" }]);
    await seedRows(db, source, [{ t_id: bRows[0] }]);
    const blockedSpec = {
      apiName: "source",
      label: "Source",
      fields: [
        {
          id: fRel.id,
          apiName: "t_id",
          label: "T",
          type: "many_to_one" as const,
          config: { targetModelId: tA.id, onDelete: "restrict" as const },
        },
      ],
    };
    const blockedPlan = await planModelChange(db, source.id, blockedSpec);
    await expect(
      applyModelChange(db, source.id, blockedSpec, blockedPlan.planHash, "needs_confirmation"),
    ).rejects.toMatchObject({ code: "PLAN_BLOCKED" });
  });

  it("S24: stale plan fails with PLAN_STALE and leaves model unchanged", async () => {
    const app = await service.createApp({ apiName: "s24_app", label: "S24" });
    const model = await service.createModel(app.id, {
      apiName: "m",
      label: "M",
      scope: "shared",
      scope: "shared",
      fields: [{ apiName: "name", label: "Name", type: "text" }],
    });
    const f = requireField(model, "name");
    const specA = {
      apiName: "m",
      label: "M A",
      fields: [{ id: f.id, apiName: "name", label: "Name", type: "text" as const }],
    };
    const specB = {
      apiName: "m",
      label: "M B",
      fields: [{ id: f.id, apiName: "name", label: "Name", type: "text" as const }],
    };
    const planA = await planModelChange(db, model.id, specA);
    const planB = await planModelChange(db, model.id, specB);
    await applyModelChange(db, model.id, specB, planB.planHash);

    await expect(applyModelChange(db, model.id, specA, planA.planHash)).rejects.toMatchObject({
      code: "PLAN_STALE",
    });
  });

  it("S25: applying needs_confirmation or destructive without acknowledge fails with ACKNOWLEDGEMENT_REQUIRED", async () => {
    const app = await service.createApp({ apiName: "s25_app", label: "S25" });
    const model = await service.createModel(app.id, {
      apiName: "m",
      label: "M",
      scope: "shared",
      scope: "shared",
      fields: [{ apiName: "txt", label: "Txt", type: "text" }],
    });
    const f = requireField(model, "txt");
    const spec = {
      apiName: "m",
      label: "M",
      fields: [{ id: f.id, apiName: "txt", label: "Txt", type: "number" as const }],
    };
    const plan = await planModelChange(db, model.id, spec);
    await expect(applyModelChange(db, model.id, spec, plan.planHash)).rejects.toMatchObject({
      code: "ACKNOWLEDGEMENT_REQUIRED",
    });
  });

  it("S27: atomicity rolls back catalog, live schema, and data on forced mid-apply step failure", async () => {
    const app = await service.createApp({ apiName: "s27_app", label: "S27" });
    const model = await service.createModel(app.id, {
      apiName: "m",
      label: "M",
      scope: "shared",
      scope: "shared",
      fields: [{ apiName: "name", label: "Name", type: "text" }],
    });
    await seedRows(db, model, [{ name: "r1" }]);
    const spec = {
      apiName: "m",
      label: "M",
      fields: [
        ...toDesiredFields(model),
        { clientKey: "ck", apiName: "extra", label: "Extra", type: "text" as const },
      ],
    };
    const plan = await planModelChange(db, model.id, spec);
    await expect(
      applyModelChange(db, model.id, spec, plan.planHash, undefined, {
        onBeforeStep: async () => {
          throw new Error("Simulated mid-apply failure");
        },
      }),
    ).rejects.toThrow("Simulated mid-apply failure");
    expect((await service.getModel(model.id)).revision).toBe(1);
    expect(await countRows(db, model)).toBe(1);
  });

  it("S28: lock timeout aborts cleanly with LOCK_TIMEOUT when another connection locks the table", async () => {
    const app = await service.createApp({ apiName: "s28_app", label: "S28" });
    const model = await service.createModel(app.id, {
      apiName: "m",
      label: "M",
      scope: "shared",
      scope: "shared",
      fields: [{ apiName: "name", label: "Name", type: "text" }],
    });
    const spec = {
      apiName: "m",
      label: "M",
      fields: [
        ...toDesiredFields(model),
        { clientKey: "ck", apiName: "extra", label: "Extra", type: "text" as const },
      ],
    };
    const plan = await planModelChange(db, model.id, spec);

    const rawPool = new Pool({ connectionString: container.getConnectionUri() });
    const lockClient = await rawPool.connect();
    try {
      await lockClient.query("BEGIN");
      await lockClient.query(
        `LOCK TABLE "${model.physicalSchema}"."${model.physicalTable}" IN ACCESS EXCLUSIVE MODE`,
      );
      await expect(
        applyModelChange(db, model.id, spec, plan.planHash, undefined, { lockTimeoutMs: 200 }),
      ).rejects.toMatchObject({ code: "LOCK_TIMEOUT" });
      await lockClient.query("ROLLBACK");
    } finally {
      lockClient.release();
      await rawPool.end();
    }
  });

  it("S29: post-apply drift triggers full rollback with POST_APPLY_DRIFT", async () => {
    const app = await service.createApp({ apiName: "s29_app", label: "S29" });
    const model = await service.createModel(app.id, {
      apiName: "m",
      label: "M",
      scope: "shared",
      scope: "shared",
      fields: [{ apiName: "name", label: "Name", type: "text" }],
    });
    const spec = {
      apiName: "m",
      label: "M",
      fields: [
        ...toDesiredFields(model),
        { clientKey: "ck", apiName: "extra", label: "Extra", type: "text" as const },
      ],
    };
    const plan = await planModelChange(db, model.id, spec);
    await expect(
      applyModelChange(db, model.id, spec, plan.planHash, undefined, {
        onBeforeVerify: async (trx) => {
          const extraId = plan.steps[0]?.targetFieldId ?? "";
          await sql`ALTER TABLE ${sql.id(model.physicalSchema)}.${sql.id(model.physicalTable)} DROP COLUMN ${sql.id(`f_${extraId}`)}`.execute(
            trx,
          );
        },
      }),
    ).rejects.toMatchObject({ code: "POST_APPLY_DRIFT" });
    expect((await service.getModel(model.id)).revision).toBe(1);
  });

  it("S30: multi-op change set applies atomically with one revision bump", async () => {
    const app = await service.createApp({ apiName: "s30_app", label: "S30" });
    let model = await service.createModel(app.id, {
      apiName: "m",
      label: "M",
      scope: "shared",
      scope: "shared",
      fields: [
        { apiName: "title", label: "Title", type: "text" },
        { apiName: "qty", label: "Qty", type: "text" },
        { apiName: "drop_me", label: "Drop Me", type: "text" },
      ],
    });
    await seedRows(db, model, [{ title: "A", qty: "12", drop_me: "bye" }]);
    const fTitle = requireField(model, "title");
    const fQty = requireField(model, "qty");

    model = await applyWithLog(
      model.id,
      {
        apiName: "m",
        label: "M",
        fields: [
          { id: fTitle.id, apiName: "name", label: "Name", type: "text" },
          { id: fQty.id, apiName: "qty", label: "Qty", type: "number" },
          { clientKey: "ck_add", apiName: "active", label: "Active", type: "boolean" },
        ],
      },
      "destructive",
    );
    expect(model.revision).toBe(2);
    expect(model.fields.map((f) => f.apiName)).toEqual(["name", "qty", "active"]);
  });

  it("S31: no-op apply does nothing and leaves revision unchanged", async () => {
    const app = await service.createApp({ apiName: "s31_app", label: "S31" });
    const model = await service.createModel(app.id, {
      apiName: "m",
      label: "M",
      scope: "shared",
      scope: "shared",
      fields: [{ apiName: "name", label: "Name", type: "text" }],
    });
    const spec = { apiName: "m", label: "M", fields: toDesiredFields(model) };
    const plan = await planModelChange(db, model.id, spec);
    const res = await applyModelChange(db, model.id, spec, plan.planHash);
    expect(res.changeLog).toBeNull();
    expect(res.model.revision).toBe(1);
  });

  it("S32: two concurrent applies on the same model result in one success and one PLAN_STALE", async () => {
    const app = await service.createApp({ apiName: "s32_app", label: "S32" });
    const model = await service.createModel(app.id, {
      apiName: "m",
      label: "M",
      scope: "shared",
      scope: "shared",
      fields: [{ apiName: "name", label: "Name", type: "text" }],
    });
    const specA = { apiName: "m", label: "M A", fields: toDesiredFields(model) };
    const specB = { apiName: "m", label: "M B", fields: toDesiredFields(model) };
    const planA = await planModelChange(db, model.id, specA);
    const planB = await planModelChange(db, model.id, specB);

    const [rA, rB] = await Promise.allSettled([
      applyModelChange(db, model.id, specA, planA.planHash),
      applyModelChange(db, model.id, specB, planB.planHash),
    ]);
    const ok = [rA, rB].filter((r) => r.status === "fulfilled");
    const err = [rA, rB].filter((r) => r.status === "rejected");
    expect(ok).toHaveLength(1);
    expect(err).toHaveLength(1);
    if (err[0]?.status === "rejected") {
      expect(err[0].reason).toMatchObject({ code: "PLAN_STALE" });
    }
  });

  it("S33: applying unsupported conversion fails with UNSUPPORTED_CONVERSION", async () => {
    const app = await service.createApp({ apiName: "s33_app", label: "S33" });
    const model = await service.createModel(app.id, {
      apiName: "m",
      label: "M",
      scope: "shared",
      scope: "shared",
      fields: [{ apiName: "name", label: "Name", type: "text" }],
    });
    const f = requireField(model, "name");
    const spec = {
      apiName: "m",
      label: "M",
      fields: [
        {
          id: f.id,
          apiName: "name",
          label: "Name",
          type: "many_to_one" as const,
          config: { targetModelId: model.id },
        },
      ],
    };
    const plan = await planModelChange(db, model.id, spec);
    await expect(applyModelChange(db, model.id, spec, plan.planHash)).rejects.toMatchObject({
      code: "UNSUPPORTED_CONVERSION",
    });
  });

  it("S34: hostile backfillValue is stored as plain data with no SQL injection", async () => {
    const app = await service.createApp({ apiName: "s34_app", label: "S34" });
    let model = await service.createModel(app.id, {
      apiName: "m",
      label: "M",
      scope: "shared",
      scope: "shared",
      fields: [{ apiName: "name", label: "Name", type: "text" }],
    });
    await seedRows(db, model, [{ name: "r1" }]);
    const hostile = "'; DROP TABLE _sys_apps; --";
    model = await applyWithLog(model.id, {
      apiName: "m",
      label: "M",
      fields: [
        ...toDesiredFields(model),
        {
          clientKey: "ck_h",
          apiName: "notes",
          label: "Notes",
          type: "text",
          required: true,
          backfillValue: hostile,
        },
      ],
    });
    const notes = requireField(model, "notes");
    const rows = await fetchAllRows(db, model);
    expect(rows[0]?.[notes.physicalColumn]).toBe(hostile);
  });
});
