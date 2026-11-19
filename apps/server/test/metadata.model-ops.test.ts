import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { applyModelChange } from "../src/metadata/rebuild/executor.js";
import {
  applyArchiveModel,
  planArchiveModel,
  renameApp,
} from "../src/metadata/rebuild/modelOps.js";
import { archiveTableName, planModelChange } from "../src/metadata/rebuild/planner.js";
import { MetadataService } from "../src/metadata/service.js";
import { verifyModel } from "../src/metadata/verify.js";
import { seedRows } from "./helpers/seed.js";

describe("modelOps: archiveModel and renameApp (integration)", () => {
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

  it("S22: blocks archiving a referenced model and archives an unreferenced model with data intact", async () => {
    const app = await service.createApp({ apiName: "ops_app", label: "Ops App" });
    const parent = await service.createModel(app.id, {
      apiName: "parent",
      label: "Parent",
      scope: "shared",
      scope: "shared",
      fields: [{ apiName: "name", label: "Name", type: "text", required: true }],
    });
    const child = await service.createModel(app.id, {
      apiName: "child",
      label: "Child",
      scope: "shared",
      scope: "shared",
      fields: [
        {
          apiName: "parent_id",
          label: "Parent",
          type: "many_to_one",
          config: { targetModelId: parent.id, onDelete: "restrict" },
        },
      ],
    });

    await seedRows(db, parent, [{ name: "Keep My Data" }]);

    // Referenced model cannot be archived.
    const blockedPlan = await planArchiveModel(db, parent.id);
    expect(blockedPlan.highestClass).toBe("blocked");
    expect(blockedPlan.steps[0]?.blockedReason).toContain("child.parent_id");

    await expect(
      applyArchiveModel(db, parent.id, blockedPlan.planHash, "destructive"),
    ).rejects.toMatchObject({ code: "MODEL_REFERENCED" });

    // Archive child first (unreferenced), then parent becomes unreferenced.
    const childPlan = await planArchiveModel(db, child.id);
    expect(childPlan.highestClass).toBe("destructive");
    await applyArchiveModel(db, child.id, childPlan.planHash, "destructive");

    const parentPlan = await planArchiveModel(db, parent.id);
    expect(parentPlan.highestClass).toBe("destructive");
    const archivedParent = await applyArchiveModel(
      db,
      parent.id,
      parentPlan.planHash,
      "destructive",
    );

    expect(archivedParent.model.status).toBe("archived");
    const zmTable = archiveTableName(parent.id, archivedParent.model.revision);
    const preserved = await sql<Record<string, unknown>>`
      SELECT * FROM ${sql.id(parent.physicalSchema)}.${sql.id(zmTable)}
    `.execute(db);
    expect(preserved.rows).toHaveLength(1);
    expect(preserved.rows[0]?.[parent.fields[0]?.physicalColumn ?? ""]).toBe("Keep My Data");
    expect((await verifyModel(db, parent.id)).clean).toBe(true);
  });

  it("S23 & app rename: renames model and app metadata-only without altering physical schema/table names", async () => {
    const app1 = await service.createApp({ apiName: "alpha_app", label: "Alpha" });
    await service.createApp({ apiName: "beta_app", label: "Beta" });

    const model = await service.createModel(app1.id, {
      apiName: "old_model",
      label: "Old Model",
      scope: "shared",
      scope: "shared",
      fields: [{ apiName: "title", label: "Title", type: "text" }],
    });

    // Model rename
    const renameSpec = {
      apiName: "new_model",
      label: "New Model",
      fields: [
        { id: model.fields[0]?.id, apiName: "title", label: "Title", type: "text" as const },
      ],
    };
    const modelPlan = await planModelChange(db, model.id, renameSpec);
    expect(modelPlan.highestClass).toBe("metadata_only");
    const renamedModel = await applyModelChange(db, model.id, renameSpec, modelPlan.planHash);
    expect(renamedModel.model.apiName).toBe("new_model");
    expect(renamedModel.model.physicalTable).toBe(model.physicalTable);

    // App rename collision -> APP_NAME_TAKEN
    await expect(renameApp(db, app1.id, { apiName: "beta_app" })).rejects.toMatchObject({
      code: "APP_NAME_TAKEN",
    });

    // App rename success -> schema name unchanged
    const renamedApp = await renameApp(db, app1.id, {
      apiName: "alpha_renamed",
      label: "Alpha Renamed",
    });
    expect(renamedApp.apiName).toBe("alpha_renamed");
    expect(renamedApp.label).toBe("Alpha Renamed");
    expect(renamedApp.physicalSchema).toBe(app1.physicalSchema);
  });
});
