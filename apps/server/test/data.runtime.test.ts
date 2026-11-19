import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ModelRuntimeCache } from "../src/data/runtime.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { physicalColumnName, physicalSchemaName, physicalTableName } from "../src/metadata/ids.js";
import { applyModelChange } from "../src/metadata/rebuild/executor.js";
import { applyArchiveModel, planArchiveModel } from "../src/metadata/rebuild/modelOps.js";
import { planModelChange } from "../src/metadata/rebuild/planner.js";
import { MetadataService } from "../src/metadata/service.js";

describe("ModelRuntimeCache (integration)", () => {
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

  it("resolves (appApiName, modelApiName) with active fields, physical names, and relation targets", async () => {
    const app = await service.createApp({ apiName: "shop", label: "Shop" });
    const category = await service.createModel(app.id, {
      apiName: "category",
      label: "Category",
      scope: "shared",
      scope: "shared",
      fields: [{ apiName: "name", label: "Name", type: "text", required: true }],
    });
    const product = await service.createModel(app.id, {
      apiName: "product",
      label: "Product",
      scope: "shared",
      scope: "shared",
      fields: [
        { apiName: "title", label: "Title", type: "text", required: true },
        {
          apiName: "category",
          label: "Category",
          type: "many_to_one",
          config: { targetModelId: category.id, onDelete: "restrict" },
        },
      ],
    });

    const cache = new ModelRuntimeCache();
    const runtime = await cache.resolveByApiName(db, "shop", "product");

    expect(runtime).not.toBeNull();
    expect(runtime?.modelId).toBe(product.id);
    expect(runtime?.appId).toBe(app.id);
    expect(runtime?.appApiName).toBe("shop");
    expect(runtime?.modelApiName).toBe("product");
    expect(runtime?.revision).toBe(1);
    expect(runtime?.physicalSchema).toBe(physicalSchemaName(app.id));
    expect(runtime?.physicalTable).toBe(physicalTableName(product.id));
    expect(runtime?.fields.map((f) => f.apiName)).toEqual(["title", "category"]);

    const catField = runtime?.fieldsByApiName.get("category");
    expect(catField?.physicalColumn).toBe(physicalColumnName(catField?.id ?? ""));
    expect(catField?.relation).toEqual({
      fieldId: catField?.id,
      targetModelId: category.id,
      onDelete: "restrict",
    });

    expect(await cache.resolveByApiName(db, "unknown", "product")).toBeNull();
    expect(await cache.resolveByApiName(db, "shop", "unknown")).toBeNull();
  });

  it("serves repeated requests from cache with 1 revision query and invalidates immediately on M2 apply", async () => {
    const app = await service.createApp({ apiName: "inv", label: "Inventory" });
    const item = await service.createModel(app.id, {
      apiName: "item",
      label: "Item",
      scope: "shared",
      scope: "shared",
      fields: [
        { apiName: "sku", label: "SKU", type: "text", required: true },
        { apiName: "legacy", label: "Legacy", type: "text" },
      ],
    });

    const cache = new ModelRuntimeCache();

    // First load populates cache
    const first = await cache.resolveByApiName(db, "inv", "item");
    expect(first?.revision).toBe(1);
    expect(first?.fields.map((f) => f.apiName)).toEqual(["sku", "legacy"]);

    // Second load hits cache: only 1 selectFrom("_sys_models as m") query, no _sys_fields query
    const selectSpy = vi.spyOn(db, "selectFrom");
    const second = await cache.resolveByApiName(db, "inv", "item");
    expect(second).toBe(first);
    expect(selectSpy).toHaveBeenCalledTimes(1);
    expect(selectSpy).toHaveBeenCalledWith("_sys_models as m");
    selectSpy.mockRestore();

    // M2 apply: rename sku -> code, archive legacy, add qty
    const skuField = first?.fieldsByApiName.get("sku");
    const legacyField = first?.fieldsByApiName.get("legacy");
    expect(skuField).toBeDefined();
    expect(legacyField).toBeDefined();

    const changeInput = {
      apiName: "item",
      label: "Item",
      fields: [
        { id: skuField?.id, apiName: "code", label: "Code", type: "text" as const, required: true },
        { clientKey: "k_qty", apiName: "qty", label: "Qty", type: "number" as const },
      ],
    };
    const plan = await planModelChange(db, item.id, changeInput);
    await applyModelChange(db, item.id, changeInput, plan.planHash, "destructive");

    // Next load sees bumped revision and returns new active fields (archived field excluded)
    const afterApply = await cache.resolveByApiName(db, "inv", "item");
    expect(afterApply).not.toBeNull();
    expect(afterApply?.revision).toBe(2);
    expect(afterApply?.fields.map((f) => f.apiName)).toEqual(["code", "qty"]);
    expect(afterApply?.fieldsByApiName.has("legacy")).toBe(false);
    expect(afterApply?.fieldsByApiName.has("sku")).toBe(false);

    // Archive model -> no longer resolvable
    const archivePlan = await planArchiveModel(db, item.id);
    await applyArchiveModel(db, item.id, archivePlan.planHash, "destructive");
    expect(await cache.resolveByApiName(db, "inv", "item")).toBeNull();
    expect(await cache.getById(db, item.id)).toBeNull();
  });
});
