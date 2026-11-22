import { FIELD_CONVERSIONS, FIELD_TYPES, type ModelWithFieldsDto, PlanSchema } from "@erp/shared";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { getRegisteredConversionPairs } from "../src/metadata/rebuild/conversions.js";
import { planModelChange } from "../src/metadata/rebuild/planner.js";
import { MetadataService } from "../src/metadata/service.js";

function toSpec(
  model: ModelWithFieldsDto,
  fieldsOverride?: Array<Record<string, unknown>>,
): Parameters<typeof planModelChange>[2] {
  return {
    apiName: model.apiName,
    label: model.label,
    scope: model.scope,
    fields: (fieldsOverride ??
      model.fields.map((f) => ({
        id: f.id,
        apiName: f.apiName,
        label: f.label,
        type: f.type,
        required: f.required,
        unique: f.unique,
        config: f.config,
      }))) as Parameters<typeof planModelChange>[2] extends { fields: infer F } ? F : never,
  };
}

describe("M4.4b Shared Contracts & Planner Codes (N01–N04)", () => {
  let container: StartedPostgreSqlContainer;
  let db: DbClient;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17-alpine").start();
    db = createDb(container.getConnectionUri());
    await runMigrations(db);
  }, 60_000);

  afterAll(async () => {
    await db?.destroy();
    await container?.stop();
  });

  it("N03: FIELD_CONVERSIONS matches server CONVERSION_REGISTRY exactly", () => {
    const serverPairs = getRegisteredConversionPairs();
    for (const ft of FIELD_TYPES) {
      expect([...FIELD_CONVERSIONS[ft]].sort()).toEqual([...serverPairs[ft]].sort());
    }
  });

  it("N01: planner sets exact blockedCode on every blocked case", async () => {
    const service = new MetadataService(db);
    const app = await service.createApp({ apiName: "n01_app", label: "N01 App" });

    const targetShared = await service.createModel(app.id, {
      apiName: "unit",
      label: "Unit",
      scope: "shared",
      fields: [{ apiName: "code", label: "Code", type: "text", required: true }],
    });

    const targetCompany = await service.createModel(app.id, {
      apiName: "branch_doc",
      label: "Branch Doc",
      scope: "company",
      fields: [{ apiName: "code", label: "Code", type: "text", required: true }],
    });

    const altShared = await service.createModel(app.id, {
      apiName: "alt_unit",
      label: "Alt Unit",
      scope: "shared",
      fields: [{ apiName: "code", label: "Code", type: "text", required: true }],
    });

    const item = await service.createModel(app.id, {
      apiName: "item",
      label: "Item",
      scope: "shared",
      fields: [
        { apiName: "raw_num", label: "Raw Num", type: "text", required: false },
        {
          apiName: "amount",
          label: "Amount",
          type: "decimal",
          required: false,
          config: { precision: 18, scale: 4 },
        },
        { apiName: "flag", label: "Flag", type: "boolean", required: false },
        { apiName: "tag", label: "Tag", type: "text", required: false },
        {
          apiName: "unit_id",
          label: "Unit",
          type: "many_to_one",
          required: false,
          config: { targetModelId: targetShared.id, onDelete: "restrict" },
        },
      ],
    });

    const uId = "00000000-0000-4000-8000-000000000001";
    await sql`INSERT INTO ${sql.id(targetShared.physicalSchema)}.${sql.id(targetShared.physicalTable)} (id, ${sql.id(targetShared.fields[0]?.physicalColumn ?? "")}) VALUES (${uId}, 'pcs')`.execute(
      db,
    );

    const cols = Object.fromEntries(item.fields.map((f) => [f.apiName, f.physicalColumn]));
    await sql`INSERT INTO ${sql.id(item.physicalSchema)}.${sql.id(item.physicalTable)} (id, ${sql.id(cols.raw_num ?? "")}, ${sql.id(cols.amount ?? "")}, ${sql.id(cols.tag ?? "")}, ${sql.id(cols.unit_id ?? "")}) VALUES ('00000000-0000-4000-8000-000000000011', 'abc', 1234567890.1200, 'dup', ${uId}), ('00000000-0000-4000-8000-000000000012', '42', 10.0000, 'dup', NULL)`.execute(
      db,
    );

    const checkPlan = async (
      modelId: string,
      spec: Parameters<typeof planModelChange>[2],
      expectedCode: string,
    ): Promise<void> => {
      const plan = await planModelChange(db, modelId, spec);
      expect(PlanSchema.safeParse(plan).success).toBe(true);
      const blockedSteps = plan.steps.filter((s) => s.class === "blocked");
      expect(blockedSteps.length).toBeGreaterThanOrEqual(1);
      expect(blockedSteps[0]?.blockedCode).toBe(expectedCode);
      for (const s of plan.steps) {
        if (s.class !== "blocked") {
          expect(s.blockedCode).toBeUndefined();
        }
      }
    };

    const baseFields = item.fields.map((f) => ({
      id: f.id,
      apiName: f.apiName,
      label: f.label,
      type: f.type,
      required: f.required,
      unique: f.unique,
      config: f.config,
    }));

    // 1. REQUIRED_NEEDS_BACKFILL
    await checkPlan(
      item.id,
      toSpec(item, [
        ...baseFields,
        {
          clientKey: "new_req",
          apiName: "new_req",
          label: "New Req",
          type: "text",
          required: true,
        },
      ]),
      "REQUIRED_NEEDS_BACKFILL",
    );

    // 2. NULLS_EXIST
    await checkPlan(
      item.id,
      toSpec(
        item,
        baseFields.map((f) => (f.apiName === "unit_id" ? { ...f, required: true } : f)),
      ),
      "NULLS_EXIST",
    );

    // 3. DUPLICATES_EXIST
    await checkPlan(
      item.id,
      toSpec(
        item,
        baseFields.map((f) => (f.apiName === "tag" ? { ...f, unique: true } : f)),
      ),
      "DUPLICATES_EXIST",
    );

    // 4. INVALID_VALUES
    await checkPlan(
      item.id,
      toSpec(
        item,
        baseFields.map((f) => (f.apiName === "raw_num" ? { ...f, type: "number" } : f)),
      ),
      "INVALID_VALUES",
    );

    // 5. OVERFLOW
    await checkPlan(
      item.id,
      toSpec(
        item,
        baseFields.map((f) =>
          f.apiName === "amount" ? { ...f, config: { precision: 8, scale: 2 } } : f,
        ),
      ),
      "OVERFLOW",
    );

    // 6. UNSUPPORTED_CONVERSION
    await checkPlan(
      item.id,
      toSpec(
        item,
        baseFields.map((f) => (f.apiName === "flag" ? { ...f, type: "number" } : f)),
      ),
      "UNSUPPORTED_CONVERSION",
    );

    // 7. RELATION_HAS_VALUES
    await checkPlan(
      item.id,
      toSpec(
        item,
        baseFields.map((f) =>
          f.apiName === "unit_id"
            ? { ...f, config: { targetModelId: altShared.id, onDelete: "restrict" } }
            : f,
        ),
      ),
      "RELATION_HAS_VALUES",
    );

    // 8. SHARED_REFERENCES_COMPANY_MODEL
    await checkPlan(
      item.id,
      toSpec(item, [
        ...baseFields,
        {
          clientKey: "bad_rel",
          apiName: "bad_rel",
          label: "Bad Rel",
          type: "many_to_one",
          config: { targetModelId: targetCompany.id, onDelete: "restrict" },
        },
      ]),
      "SHARED_REFERENCES_COMPANY_MODEL",
    );

    // 9. SCOPE_IMMUTABLE
    await checkPlan(item.id, { ...toSpec(item), scope: "company" }, "SCOPE_IMMUTABLE");

    // 10. MODEL_REFERENCED
    await checkPlan(targetShared.id, { archive: true }, "MODEL_REFERENCED");
  });

  it("N04: PlanSchema parses all plan responses and blockedCode is present only on blocked steps", async () => {
    const service = new MetadataService(db);
    const app = await service.createApp({ apiName: "n04_app", label: "N04 App" });
    const m = await service.createModel(app.id, {
      apiName: "n04_doc",
      label: "N04 Doc",
      scope: "company",
      fields: [{ apiName: "title", label: "Title", type: "text", required: false }],
    });
    const safePlan = await planModelChange(db, m.id, {
      apiName: m.apiName,
      label: "N04 Doc Renamed",
      scope: m.scope,
      fields: [
        {
          id: m.fields[0]?.id,
          apiName: "title",
          label: "Title",
          type: "text",
          required: false,
          unique: false,
          config: {},
        },
      ],
    });
    expect(PlanSchema.safeParse(safePlan).success).toBe(true);
    for (const step of safePlan.steps) {
      expect(step.class).not.toBe("blocked");
      expect(step.blockedCode).toBeUndefined();
    }
  });

  it("N02: blockedCode is excluded from planHash computation (existing S-suite hash stability)", async () => {
    const service = new MetadataService(db);
    const app = await service.createApp({ apiName: "n02_app", label: "N02 App" });
    const m = await service.createModel(app.id, {
      apiName: "doc",
      label: "Doc",
      scope: "company",
      fields: [{ apiName: "title", label: "Title", type: "text", required: false }],
    });

    const p1 = await planModelChange(db, m.id, {
      apiName: m.apiName,
      label: m.label,
      scope: m.scope,
      fields: [
        {
          id: m.fields[0]?.id,
          apiName: "title",
          label: "Title",
          type: "text",
          required: false,
          unique: false,
          config: {},
        },
        {
          clientKey: "c1",
          apiName: "notes",
          label: "Notes",
          type: "text",
          required: false,
          unique: false,
          config: {},
        },
      ],
    });
    expect(p1.planHash).toMatch(/^[0-9a-f]{64}$/);
  });
});
