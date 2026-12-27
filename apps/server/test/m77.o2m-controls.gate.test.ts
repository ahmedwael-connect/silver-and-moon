import type {
  ModelWithFieldsDto,
  OneToManyWizardResult,
  RelationOptionsResponse,
} from "@erp/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const ADMIN_TOKEN = "test-only-dev-api-token-m77-admin-01";

interface IdResponse {
  id: string;
}

describe("M77 O2M Full Controls — Server Gate (D395–D396)", () => {
  let testDb: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;
  let appId = "";
  let parentModelId = "";
  let orphanChildModelId = "";
  let reassignChildModelId = "";
  const appApiName = "m77_o2m_app";

  const adminHeaders = (): Record<string, string> => ({
    authorization: `Bearer ${ADMIN_TOKEN}`,
  });

  beforeAll(async () => {
    testDb = await createTestDatabase();
    db = createDb(testDb.connectionUri);
    app = await buildApp({
      db,
      databaseUrl: testDb.connectionUri,
      logLevel: "silent",
      enableDevAuth: true,
      devApiToken: ADMIN_TOKEN,
      appsPaths: [],
    });
    await app.ready();

    const createAppRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: adminHeaders(),
      payload: {
        apiName: appApiName,
        label: "M77 O2M Controls App",
      },
    });
    expect(createAppRes.statusCode).toBe(201);
    appId = (createAppRes.json() as IdResponse).id;

    const createParentRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: adminHeaders(),
      payload: {
        apiName: "parent_item",
        label: "Parent Item",
        scope: "company",
        fields: [
          {
            apiName: "name",
            label: "Name",
            type: "text",
            required: true,
            unique: false,
            config: {},
          },
        ],
      },
    });
    expect(createParentRes.statusCode).toBe(201);
    parentModelId = (createParentRes.json() as ModelWithFieldsDto).id;

    const createOrphanChildRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: adminHeaders(),
      payload: {
        apiName: "child_orphan",
        label: "Child Orphan",
        scope: "company",
        fields: [
          {
            apiName: "name",
            label: "Name",
            type: "text",
            required: true,
            unique: false,
            config: {},
          },
        ],
      },
    });
    expect(createOrphanChildRes.statusCode).toBe(201);
    orphanChildModelId = (createOrphanChildRes.json() as ModelWithFieldsDto).id;

    const createReassignChildRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: adminHeaders(),
      payload: {
        apiName: "child_reassign",
        label: "Child Reassign",
        scope: "company",
        fields: [
          {
            apiName: "name",
            label: "Name",
            type: "text",
            required: true,
            unique: false,
            config: {},
          },
        ],
      },
    });
    expect(createReassignChildRes.statusCode).toBe(201);
    reassignChildModelId = (createReassignChildRes.json() as ModelWithFieldsDto).id;
  });

  afterAll(async () => {
    await app.close();
    await db.destroy();
    await testDb.stop();
  });

  it("D395: O2M Wizard persists allowLinkExisting, allowCreateNew, allowReassign, and inverseRequired on auto-created inverse M2O fields", async () => {
    // 1. Existing child model with explicit allowLinkExisting=true, allowCreateNew=false, allowReassign=false, inverseRequired=false
    const wizardOrphanRes = await app.inject({
      method: "POST",
      url: `/meta/models/${parentModelId}/one-to-many-wizard`,
      headers: adminHeaders(),
      payload: {
        mode: "existing_model",
        targetModelId: orphanChildModelId,
        autoInverse: {
          apiName: "parent_id",
          label: "Parent",
          onDelete: "set_null",
        },
        field: {
          apiName: "orphan_children",
          label: "Orphan Children",
        },
        allowLinkExisting: true,
        allowCreateNew: false,
        allowReassign: false,
        inverseRequired: false,
      },
    });
    expect(wizardOrphanRes.statusCode).toBe(201);
    const orphanResult = wizardOrphanRes.json() as OneToManyWizardResult;

    const orphanO2mField = orphanResult.parentModel.fields.find(
      (f) => f.apiName === "orphan_children",
    );
    expect(orphanO2mField?.config.allowLinkExisting).toBe(true);
    expect(orphanO2mField?.config.allowCreateNew).toBe(false);
    expect(orphanO2mField?.config.allowReassign).toBe(false);

    const orphanInvField = orphanResult.targetModel.fields.find((f) => f.apiName === "parent_id");
    expect(orphanInvField?.required).toBe(false);

    // 2. Existing child model with allowReassign=true and omitted allowLinkExisting/allowCreateNew/inverseRequired -> defaults apply
    const wizardReassignRes = await app.inject({
      method: "POST",
      url: `/meta/models/${parentModelId}/one-to-many-wizard`,
      headers: adminHeaders(),
      payload: {
        mode: "existing_model",
        targetModelId: reassignChildModelId,
        autoInverse: {
          apiName: "parent_id",
          label: "Parent",
          onDelete: "cascade",
        },
        field: {
          apiName: "reassign_children",
          label: "Reassign Children",
        },
        allowReassign: true,
      },
    });
    expect(wizardReassignRes.statusCode).toBe(201);
    const reassignResult = wizardReassignRes.json() as OneToManyWizardResult;

    const reassignO2mField = reassignResult.parentModel.fields.find(
      (f) => f.apiName === "reassign_children",
    );
    expect(reassignO2mField?.config.allowLinkExisting).toBe(true);
    expect(reassignO2mField?.config.allowCreateNew).toBe(true);
    expect(reassignO2mField?.config.allowReassign).toBe(true);

    const reassignInvField = reassignResult.targetModel.fields.find(
      (f) => f.apiName === "parent_id",
    );
    expect(reassignInvField?.required).toBe(true);

    // 3. Inline new child model mode with explicit flags & inverseRequired=false
    const wizardNewChildRes = await app.inject({
      method: "POST",
      url: `/meta/models/${parentModelId}/one-to-many-wizard`,
      headers: adminHeaders(),
      payload: {
        mode: "new_child_model",
        childModel: {
          apiName: "inline_child",
          label: "Inline Child",
          fields: [
            {
              apiName: "name",
              label: "Name",
              type: "text",
              required: true,
              unique: false,
              config: {},
            },
          ],
        },
        inverseField: {
          apiName: "parent_id",
          label: "Parent",
          onDelete: "set_null",
        },
        field: {
          apiName: "inline_children",
          label: "Inline Children",
        },
        allowLinkExisting: true,
        allowCreateNew: true,
        allowReassign: true,
        inverseRequired: false,
      },
    });
    expect(wizardNewChildRes.statusCode).toBe(201);
    const inlineResult = wizardNewChildRes.json() as OneToManyWizardResult;
    expect(inlineResult.createdChildModel).toBe(true);

    const inlineO2mField = inlineResult.parentModel.fields.find(
      (f) => f.apiName === "inline_children",
    );
    expect(inlineO2mField?.config.allowLinkExisting).toBe(true);
    expect(inlineO2mField?.config.allowCreateNew).toBe(true);
    expect(inlineO2mField?.config.allowReassign).toBe(true);

    const inlineInvField = inlineResult.targetModel.fields.find((f) => f.apiName === "parent_id");
    expect(inlineInvField?.required).toBe(false);
  });

  it("D396: Relation options endpoint returns orphan and reassignable records, and link/unlink mutations succeed", async () => {
    // Create two parent records
    const parentARes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/parent_item`,
      headers: adminHeaders(),
      payload: { name: "Parent A" },
    });
    expect(parentARes.statusCode).toBe(201);
    const parentAId = (parentARes.json() as { data: IdResponse }).data.id;

    const parentBRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/parent_item`,
      headers: adminHeaders(),
      payload: { name: "Parent B" },
    });
    expect(parentBRes.statusCode).toBe(201);
    const parentBId = (parentBRes.json() as { data: IdResponse }).data.id;

    // Create an orphan child record (parent_id null because inverseRequired=false)
    const orphanRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/child_orphan`,
      headers: adminHeaders(),
      payload: { name: "Orphan 1" },
    });
    expect(orphanRes.statusCode).toBe(201);
    const orphanId = (orphanRes.json() as { data: IdResponse }).data.id;

    // Create another child already assigned to Parent B
    const assignedOrphanRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/child_orphan`,
      headers: adminHeaders(),
      payload: { name: "Assigned To B", parent_id: parentBId },
    });
    expect(assignedOrphanRes.statusCode).toBe(201);
    const assignedOrphanId = (assignedOrphanRes.json() as { data: IdResponse }).data.id;

    // Relation options on orphan_children (allowReassign=false): returns ONLY the orphan record
    const orphanOptsRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/parent_item/relation-options/orphan_children`,
      headers: adminHeaders(),
      payload: { parentId: parentAId },
    });
    expect(orphanOptsRes.statusCode).toBe(200);
    const orphanOpts = orphanOptsRes.json() as RelationOptionsResponse;
    expect(orphanOpts.items.map((i) => i.id)).toEqual([orphanId]);

    // Link orphan to Parent A
    const linkOrphanRes = await app.inject({
      method: "PATCH",
      url: `/data/${appApiName}/parent_item/${parentAId}`,
      headers: adminHeaders(),
      payload: {
        orphan_children: { link: [orphanId] },
      },
    });
    expect(linkOrphanRes.statusCode).toBe(200);

    // Attempting to reassign assignedOrphanId when allowReassign=false fails
    const blockedReassignRes = await app.inject({
      method: "PATCH",
      url: `/data/${appApiName}/parent_item/${parentAId}`,
      headers: adminHeaders(),
      payload: {
        orphan_children: { link: [assignedOrphanId] },
      },
    });
    expect(blockedReassignRes.statusCode).toBe(400);

    // Unlink orphan from Parent A (sets parent_id = null)
    const unlinkOrphanRes = await app.inject({
      method: "PATCH",
      url: `/data/${appApiName}/parent_item/${parentAId}`,
      headers: adminHeaders(),
      payload: {
        orphan_children: { unlink: [orphanId] },
      },
    });
    expect(unlinkOrphanRes.statusCode).toBe(200);

    const checkOrphanAfterUnlink = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/child_orphan/${orphanId}`,
      headers: adminHeaders(),
    });
    expect(checkOrphanAfterUnlink.statusCode).toBe(200);
    expect(
      (checkOrphanAfterUnlink.json() as { data: { parent_id: string | null } }).data.parent_id,
    ).toBeNull();

    // Reassignable children (inverseRequired=true, allowReassign=true)
    const childARes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/child_reassign`,
      headers: adminHeaders(),
      payload: { name: "Child Owned By A", parent_id: parentAId },
    });
    expect(childARes.statusCode).toBe(201);
    const childAId = (childARes.json() as { data: IdResponse }).data.id;

    const childBRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/child_reassign`,
      headers: adminHeaders(),
      payload: { name: "Child Owned By B", parent_id: parentBId },
    });
    expect(childBRes.statusCode).toBe(201);
    const childBId = (childBRes.json() as { data: IdResponse }).data.id;

    // Relation options for Parent A returns Child Owned By B (and excludes Child Owned By A)
    const reassignOptsRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/parent_item/relation-options/reassign_children`,
      headers: adminHeaders(),
      payload: { parentId: parentAId },
    });
    expect(reassignOptsRes.statusCode).toBe(200);
    const reassignOpts = reassignOptsRes.json() as RelationOptionsResponse;
    expect(reassignOpts.items.map((i) => i.id)).toEqual([childBId]);
    expect(reassignOpts.items.map((i) => i.id)).not.toContain(childAId);

    // Link (reassign) Child Owned By B -> Parent A succeeds
    const linkReassignRes = await app.inject({
      method: "PATCH",
      url: `/data/${appApiName}/parent_item/${parentAId}`,
      headers: adminHeaders(),
      payload: {
        reassign_children: { link: [childBId] },
      },
    });
    expect(linkReassignRes.statusCode).toBe(200);

    const checkChildBAfterReassign = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/child_reassign/${childBId}`,
      headers: adminHeaders(),
    });
    expect(checkChildBAfterReassign.statusCode).toBe(200);
    expect(
      (checkChildBAfterReassign.json() as { data: { parent_id: string | null } }).data.parent_id,
    ).toBe(parentAId);
  });
});
