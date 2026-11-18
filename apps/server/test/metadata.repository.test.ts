import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { generateId } from "../src/metadata/ids.js";
import {
  findAppByApiName,
  findModelByApiName,
  getModelWithFields,
  insertApp,
  insertFields,
  insertModel,
  insertRelations,
} from "../src/metadata/repository.js";

describe("metadata repository (integration)", () => {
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

  it("round-trips app, model, fields ordered by position, and relations inside a transaction", async () => {
    const appId = generateId();
    const targetModelId = generateId();
    const sourceModelId = generateId();
    const field1Id = generateId();
    const field2Id = generateId();

    await db.transaction().execute(async (trx) => {
      await insertApp(trx, { id: appId, apiName: "sales", label: "Sales" });
      await insertModel(trx, { id: targetModelId, appId, apiName: "customer", label: "Customer" });
      await insertModel(trx, { id: sourceModelId, appId, apiName: "order", label: "Order" });

      // Insert position 1 before position 0 to verify ordering by position.
      await insertFields(trx, [
        {
          id: field2Id,
          modelId: sourceModelId,
          apiName: "customer_id",
          label: "Customer",
          type: "many_to_one",
          required: true,
          isUnique: false,
          config: { targetModelId, onDelete: "restrict" },
          position: 1,
        },
        {
          id: field1Id,
          modelId: sourceModelId,
          apiName: "order_number",
          label: "Order Number",
          type: "text",
          required: true,
          isUnique: true,
          config: {},
          position: 0,
        },
      ]);

      await insertRelations(trx, [
        {
          fieldId: field2Id,
          targetModelId,
          onDelete: "restrict",
        },
      ]);
    });

    const app = await findAppByApiName(db, "sales");
    expect(app?.id).toBe(appId);

    const foundOrder = await findModelByApiName(db, "sales", "order");
    expect(foundOrder?.id).toBe(sourceModelId);

    const missing = await findModelByApiName(db, "sales", "nonexistent");
    expect(missing).toBeNull();

    const withFields = await getModelWithFields(db, sourceModelId);
    expect(withFields?.fields.map((f) => f.apiName)).toEqual(["order_number", "customer_id"]);
    expect(withFields?.fields[1]?.relation).toEqual({
      fieldId: field2Id,
      targetModelId,
      onDelete: "restrict",
    });
  });
});
