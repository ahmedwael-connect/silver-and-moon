import type {
  CatalogResponse,
  ExportPackageResponse,
  ModelExtensionDto,
  ModelWithFieldsDto,
} from "@erp/shared";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { physicalSchemaName, physicalTableName } from "../src/metadata/ids.js";
import { applyAppPackage } from "../src/packages/applier.js";
import { exportAppPackage } from "../src/packages/exporter.js";
import { applyFormLayoutPatchesIdempotent } from "../src/packages/model-extensions.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const ADMIN_TOKEN = "test-only-dev-api-token-m81-admin-01";

interface IdResponse {
  id: string;
}

describe("M81 Model Extensions, Hidden Fields & Polish — Server Gate (D405–D410)", () => {
  let testDb: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;

  let baseAppId = "";
  let extAppId = "";
  let targetModelId = "";
  let baseFieldNameId = "";
  let baseFieldNotesId = "";
  let createdExtId = "";

  const baseAppApiName = "m81_base";
  const extAppApiName = "m81_ext";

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

    // Base app (we will lock it to verify locked-target additive extensions!)
    const baseAppRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: adminHeaders(),
      payload: { apiName: baseAppApiName, label: "M81 Base" },
    });
    expect(baseAppRes.statusCode).toBe(201);
    baseAppId = (baseAppRes.json() as IdResponse).id;

    const createModelRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${baseAppId}/models`,
      headers: adminHeaders(),
      payload: {
        apiName: "item",
        label: "Item",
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
          {
            apiName: "notes",
            label: "Notes",
            type: "text",
            required: false,
            unique: false,
            config: {},
          },
        ],
      },
    });
    expect(createModelRes.statusCode).toBe(201);
    const createdModel = createModelRes.json() as ModelWithFieldsDto;
    targetModelId = createdModel.id;
    baseFieldNameId = createdModel.fields.find((f) => f.apiName === "name")?.id ?? "";
    baseFieldNotesId = createdModel.fields.find((f) => f.apiName === "notes")?.id ?? "";

    // Mark base app as locked (simulating a signed/locked vendor app)
    await db
      .updateTable("_sys_apps")
      .set({ is_locked: true })
      .where("id", "=", baseAppId)
      .execute();

    // Extending app (unlocked)
    const extAppRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: adminHeaders(),
      payload: { apiName: extAppApiName, label: "M81 Extension" },
    });
    expect(extAppRes.statusCode).toBe(201);
    extAppId = (extAppRes.json() as IdResponse).id;
  });

  afterAll(async () => {
    await app.close();
    await db.destroy();
    await testDb.stop();
  });

  it("D405: POST/GET/PATCH /meta/apps/:appId/extensions adds fields, layout, smart button, script & action onto locked target and rejects same-app", async () => {
    // Reject same-app extension
    const sameAppRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${extAppId}/models`,
      headers: adminHeaders(),
      payload: {
        apiName: "local_doc",
        label: "Local Doc",
        scope: "company",
        fields: [
          {
            apiName: "title",
            label: "Title",
            type: "text",
            required: false,
            unique: false,
            config: {},
          },
        ],
      },
    });
    expect(sameAppRes.statusCode).toBe(201);
    const localDocId = (sameAppRes.json() as ModelWithFieldsDto).id;

    const rejectSameRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${extAppId}/extensions`,
      headers: adminHeaders(),
      payload: {
        targetModelId: localDocId,
        fields: [{ apiName: "x_extra", label: "Extra", type: "text" }],
      },
    });
    expect(rejectSameRes.statusCode).toBe(400);

    // Create cross-app extension onto LOCKED target model
    const createExtRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${extAppId}/extensions`,
      headers: adminHeaders(),
      payload: {
        targetModelId,
        fields: [
          {
            apiName: "x_sku",
            label: "SKU",
            type: "text",
            required: false,
            unique: false,
            config: {},
          },
        ],
        formLayoutPatches: [
          {
            op: "add_tab",
            tab: { id: "ext_tab_sku", title: "Extension Tab", fields: ["x_sku"] },
          },
        ],
        statButtons: [
          {
            appApiName: extAppApiName,
            modelApiName: "local_doc",
            filterFieldApiName: "title",
            label: "Local Docs",
            position: 10,
          },
        ],
        scripts: [
          {
            name: "ext_ping_script",
            label: "Ext Ping",
            trigger: "action",
            source: "return { ok: true, id: ctx.record?.id };",
          },
        ],
        actions: [
          {
            name: "ext_ping_action",
            label: "Ping",
            scriptName: "ext_ping_script",
            placement: "form",
            formLocation: "bar",
            variant: "default",
          },
        ],
      },
    });
    expect(createExtRes.statusCode).toBe(201);
    const created = createExtRes.json() as ModelExtensionDto;
    createdExtId = created.id;
    expect(created.targetAppLocked).toBe(true);
    expect(created.targetAppApiName).toBe(baseAppApiName);
    expect(created.ownedFieldIds.length).toBe(1);
    expect(created.fields.map((f) => f.apiName)).toEqual(["x_sku"]);
    expect(created.scripts.map((s) => s.name)).toEqual(["ext_ping_script"]);
    expect(created.actions.map((a) => a.name)).toEqual(["ext_ping_action"]);

    // Verify field is NOT package_managed (customer-owned additive column)
    const extFieldRow = await db
      .selectFrom("_sys_fields")
      .select(["id", "package_managed"])
      .where("model_id", "=", targetModelId)
      .where("api_name", "=", "x_sku")
      .executeTakeFirstOrThrow();
    expect(extFieldRow.package_managed).toBe(false);

    // Verify script & action IDs use ext_<app>__<16hex> prefix
    const scriptRow = await db
      .selectFrom("_sys_scripts")
      .select("id")
      .where("app_id", "=", baseAppId)
      .where("name", "=", "ext_ping_script")
      .executeTakeFirstOrThrow();
    expect(scriptRow.id).toMatch(/^ext_m81_ext__[0-9a-f]{16}$/);

    // GET lists the extension
    const listRes = await app.inject({
      method: "GET",
      url: `/meta/apps/${extAppId}/extensions`,
      headers: adminHeaders(),
    });
    expect(listRes.statusCode).toBe(200);
    const listBody = listRes.json() as { extensions: ModelExtensionDto[] };
    expect(listBody.extensions.length).toBe(1);
    expect(listBody.extensions[0]?.id).toBe(createdExtId);

    // Verify catalog marks extensionSourceApp
    const catalogRes = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: adminHeaders(),
    });
    expect(catalogRes.statusCode).toBe(200);
    const cat = catalogRes.json() as CatalogResponse;
    const itemModel = cat.apps
      .find((a) => a.apiName === baseAppApiName)
      ?.models.find((m) => m.apiName === "item");
    const skuField = itemModel?.fields.find((f) => f.apiName === "x_sku");
    expect(skuField?.extensionSourceApp).toBe(extAppApiName);

    // PATCH adds a second field and updates tab
    const patchRes = await app.inject({
      method: "PATCH",
      url: `/meta/apps/${extAppId}/extensions/${createdExtId}`,
      headers: adminHeaders(),
      payload: {
        fields: [
          {
            apiName: "x_sku",
            label: "SKU Code",
            type: "text",
            required: false,
            unique: false,
            config: {},
          },
          {
            apiName: "x_note",
            label: "Ext Note",
            type: "text",
            required: false,
            unique: false,
            config: {},
          },
        ],
        formLayoutPatches: [
          {
            op: "add_tab",
            tab: { id: "ext_tab_sku", title: "Updated Extension Tab", fields: ["x_sku", "x_note"] },
          },
        ],
      },
    });
    expect(patchRes.statusCode).toBe(200);
    const patched = patchRes.json() as ModelExtensionDto;
    expect(patched.ownedFieldIds.length).toBe(2);
    expect(patched.fields.map((f) => f.apiName).sort()).toEqual(["x_note", "x_sku"]);
  });

  it("D406: DELETE /meta/apps/:appId/extensions/:id removes patches/buttons/scripts/actions and archives owned columns preserving data", async () => {
    // Insert a record via data API with x_sku populated so we verify data preservation
    const createRecRes = await app.inject({
      method: "POST",
      url: `/data/${baseAppApiName}/item`,
      headers: adminHeaders(),
      payload: { name: "Widget Alpha", x_sku: "SKU-999" },
    });
    expect(createRecRes.statusCode).toBe(201);
    const recId = (createRecRes.json() as { data: { id: string } }).data.id;

    const skuFieldRow = await db
      .selectFrom("_sys_fields")
      .select(["id"])
      .where("model_id", "=", targetModelId)
      .where("api_name", "=", "x_sku")
      .executeTakeFirstOrThrow();

    const delRes = await app.inject({
      method: "DELETE",
      url: `/meta/apps/${extAppId}/extensions/${createdExtId}`,
      headers: adminHeaders(),
    });
    expect(delRes.statusCode).toBe(200);
    const delBody = delRes.json() as { deleted: boolean; archivedFieldIds: string[] };
    expect(delBody.deleted).toBe(true);
    expect(delBody.archivedFieldIds).toContain(skuFieldRow.id);

    // Extension row, script, and action removed
    const extCount = await db
      .selectFrom("_sys_model_extensions")
      .select("id")
      .where("id", "=", createdExtId)
      .execute();
    expect(extCount.length).toBe(0);

    const scriptLeft = await db
      .selectFrom("_sys_scripts")
      .select("id")
      .where("app_id", "=", baseAppId)
      .where("name", "=", "ext_ping_script")
      .execute();
    expect(scriptLeft.length).toBe(0);

    const actionLeft = await db
      .selectFrom("_sys_actions")
      .select("id")
      .where("model_id", "=", targetModelId)
      .where("name", "=", "ext_ping_action")
      .execute();
    expect(actionLeft.length).toBe(0);

    // Field is archived (NOT hard-dropped) and physical data preserved in z_*
    const archivedField = await db
      .selectFrom("_sys_fields")
      .select("status")
      .where("id", "=", skuFieldRow.id)
      .executeTakeFirstOrThrow();
    expect(archivedField.status).toBe("archived");

    const archiveRow = await db
      .selectFrom("_sys_archives")
      .select("physical_name")
      .where("kind", "=", "field")
      .where("field_id", "=", skuFieldRow.id)
      .executeTakeFirstOrThrow();
    expect(archiveRow.physical_name).toMatch(/^z_/);

    const rawCheck = await sql<{ val: string }>`
      SELECT ${sql.ref(archiveRow.physical_name)} AS val
      FROM ${sql.table(`${physicalSchemaName(baseAppId)}.${physicalTableName(targetModelId)}`)}
      WHERE id = ${recId}::uuid
    `.execute(db);
    expect(rawCheck.rows[0]?.val).toBe("SKU-999");

    // Layout tab and stat button removed from target model settings
    const modelAfter = await db
      .selectFrom("_sys_models")
      .select("settings")
      .where("id", "=", targetModelId)
      .executeTakeFirstOrThrow();
    const settingsAfter = (modelAfter.settings ?? {}) as {
      formLayout?: { tabs?: Array<{ id: string }> };
      statButtons?: Array<{ appApiName: string }>;
    };
    expect(settingsAfter.formLayout?.tabs?.some((t) => t.id === "ext_tab_sku") ?? false).toBe(
      false,
    );
    expect(settingsAfter.statButtons?.some((b) => b.appApiName === extAppApiName) ?? false).toBe(
      false,
    );
  });

  it("D407: exportAppPackage emits modelExtensions[] from _sys_model_extensions and re-importing restores it idempotently", async () => {
    // Unlock base app for standard package applier test
    await db
      .updateTable("_sys_apps")
      .set({ is_locked: false })
      .where("id", "=", baseAppId)
      .execute();

    const createRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${extAppId}/extensions`,
      headers: adminHeaders(),
      payload: {
        targetModelId,
        fields: [{ apiName: "x_exported_tag", label: "Exported Tag", type: "text" }],
        formLayoutPatches: [
          {
            op: "append_section",
            section: { id: "sec_exp", title: "Exported Section", fields: ["x_exported_tag"] },
          },
        ],
      },
    });
    expect(createRes.statusCode).toBe(201);

    const exported: ExportPackageResponse = await exportAppPackage(db, extAppId, {
      version: "1.0.0",
    });
    expect(exported.package.modelExtensions?.length).toBe(1);
    const extPkg = exported.package.modelExtensions?.[0];
    expect(extPkg?.targetAppApiName).toBe(baseAppApiName);
    expect(extPkg?.targetModelApiName).toBe("item");
    expect(extPkg?.fields?.map((f) => f.apiName)).toEqual(["x_exported_tag"]);
    expect(extPkg?.formLayoutPatches?.length).toBe(1);

    // Re-import exported package idempotently
    await applyAppPackage(
      db,
      {
        package: exported.package,
        allowDowngrade: false,
        confirmWarnings: true,
        applyPermissions: false,
      },
      { actorId: null },
    );

    const extRowsAfter = await db
      .selectFrom("_sys_model_extensions")
      .select("id")
      .where("extending_app_id", "=", extAppId)
      .where("target_model_id", "=", targetModelId)
      .execute();
    expect(extRowsAfter.length).toBe(1);
  });

  it("D408: formLayout.hiddenFieldIds persists, maps to catalog.hiddenFields, and hide_field patch writes hiddenFieldIds", async () => {
    // Unit-check applyFormLayoutPatchesIdempotent directly for hide_field
    const patched = applyFormLayoutPatchesIdempotent(
      {
        headerFieldIds: ["f_name", "f_ok"],
        sections: [{ id: "s1", title: "Main", fieldIds: ["f_a"] }],
      },
      [{ op: "hide_field", field: "purchase_ok" }],
      new Map([
        ["name", "f_name"],
        ["purchase_ok", "f_ok"],
        ["a", "f_a"],
      ]),
    );
    expect(patched.headerFieldIds).toEqual(["f_name"]);
    expect(patched.hiddenFieldIds).toEqual(["f_ok"]);

    // Persist hiddenFieldIds via PATCH /meta/models/:id/settings
    const modelRow = await db
      .selectFrom("_sys_models")
      .select("revision")
      .where("id", "=", targetModelId)
      .executeTakeFirstOrThrow();

    const settingsRes = await app.inject({
      method: "PUT",
      url: `/meta/models/${targetModelId}/settings`,
      headers: adminHeaders(),
      payload: {
        baseRevision: modelRow.revision,
        formLayout: {
          headerFieldIds: [baseFieldNameId],
          hiddenFieldIds: [baseFieldNotesId],
        },
      },
    });
    expect(settingsRes.statusCode).toBe(200);

    // Check catalog maps hiddenFieldIds -> hiddenFields
    const catRes = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: adminHeaders(),
    });
    expect(catRes.statusCode).toBe(200);
    const cat = catRes.json() as CatalogResponse;
    const itemModel = cat.apps
      .find((a) => a.apiName === baseAppApiName)
      ?.models.find((m) => m.apiName === "item");
    expect(itemModel?.formLayout?.hiddenFields).toEqual(["notes"]);
  });

  it("D409: attachChildRelationLabels resolves name fallback on O2M child M2O columns when display field is empty", async () => {
    // Create target model with displayFieldId = code, and name field populated while code is empty
    const mRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${baseAppId}/models`,
      headers: adminHeaders(),
      payload: {
        apiName: "vendor",
        label: "Vendor",
        scope: "company",
        fields: [
          {
            apiName: "code",
            label: "Code",
            type: "text",
            required: false,
            unique: false,
            config: {},
          },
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
    expect(mRes.statusCode).toBe(201);
    const vendorModel = mRes.json() as ModelWithFieldsDto;
    const codeFieldId = vendorModel.fields.find((f) => f.apiName === "code")?.id ?? "";

    const setRes = await app.inject({
      method: "PUT",
      url: `/meta/models/${vendorModel.id}/settings`,
      headers: adminHeaders(),
      payload: { baseRevision: vendorModel.revision, displayFieldId: codeFieldId },
    });
    expect(setRes.statusCode).toBe(200);

    const pRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${baseAppId}/models`,
      headers: adminHeaders(),
      payload: {
        apiName: "order_hdr",
        label: "Order",
        scope: "company",
        fields: [
          {
            apiName: "title",
            label: "Title",
            type: "text",
            required: true,
            unique: false,
            config: {},
          },
        ],
      },
    });
    expect(pRes.statusCode).toBe(201);
    const hdrModel = pRes.json() as ModelWithFieldsDto;

    const lRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${baseAppId}/models`,
      headers: adminHeaders(),
      payload: {
        apiName: "order_line",
        label: "Order Line",
        scope: "company",
        fields: [
          {
            apiName: "order_id",
            label: "Order",
            type: "many_to_one",
            required: true,
            unique: false,
            config: { targetModelId: hdrModel.id, onDelete: "cascade" },
          },
          {
            apiName: "vendor_id",
            label: "Vendor",
            type: "many_to_one",
            required: false,
            unique: false,
            config: { targetModelId: vendorModel.id, onDelete: "set_null" },
          },
        ],
      },
    });
    expect(lRes.statusCode).toBe(201);
    const lineModel = lRes.json() as ModelWithFieldsDto;
    const lineOrderFieldId = lineModel.fields.find((f) => f.apiName === "order_id")?.id ?? "";

    // Add O2M field on order_hdr -> order_line
    const addO2mRes = await app.inject({
      method: "POST",
      url: `/meta/models/${hdrModel.id}/plan`,
      headers: adminHeaders(),
      payload: {
        apiName: "order_hdr",
        label: "Order",
        fields: [
          ...hdrModel.fields.map((f) => ({
            id: f.id,
            apiName: f.apiName,
            label: f.label,
            type: f.type,
            required: f.required,
            unique: f.unique,
            config: f.config,
          })),
          {
            clientKey: "o2m_lines",
            apiName: "lines",
            label: "Lines",
            type: "one_to_many",
            required: false,
            unique: false,
            config: { targetModelId: lineModel.id, inverseFieldId: lineOrderFieldId },
          },
        ],
      },
    });
    expect(addO2mRes.statusCode).toBe(200);
    const planHash = (addO2mRes.json() as { planHash: string }).planHash;
    const applyRes = await app.inject({
      method: "POST",
      url: `/meta/models/${hdrModel.id}/apply`,
      headers: adminHeaders(),
      payload: {
        planHash,
        desiredSpec: {
          apiName: "order_hdr",
          label: "Order",
          fields: [
            ...hdrModel.fields.map((f) => ({
              id: f.id,
              apiName: f.apiName,
              label: f.label,
              type: f.type,
              required: f.required,
              unique: f.unique,
              config: f.config,
            })),
            {
              clientKey: "o2m_lines",
              apiName: "lines",
              label: "Lines",
              type: "one_to_many",
              required: false,
              unique: false,
              config: { targetModelId: lineModel.id, inverseFieldId: lineOrderFieldId },
            },
          ],
        },
      },
    });
    expect(applyRes.statusCode).toBe(200);

    // Create vendor with empty code and populated name
    const vRec = await app.inject({
      method: "POST",
      url: `/data/${baseAppApiName}/vendor`,
      headers: adminHeaders(),
      payload: { name: "Acme Supplies" },
    });
    expect(vRec.statusCode).toBe(201);
    const vendorId = (vRec.json() as { data: { id: string } }).data.id;

    // Create order and line referencing vendor
    const oRec = await app.inject({
      method: "POST",
      url: `/data/${baseAppApiName}/order_hdr`,
      headers: adminHeaders(),
      payload: { title: "PO-1" },
    });
    expect(oRec.statusCode).toBe(201);
    const orderId = (oRec.json() as { data: { id: string } }).data.id;

    const lRec = await app.inject({
      method: "POST",
      url: `/data/${baseAppApiName}/order_line`,
      headers: adminHeaders(),
      payload: { order_id: orderId, vendor_id: vendorId },
    });
    expect(lRec.statusCode).toBe(201);

    const getOrder = await app.inject({
      method: "GET",
      url: `/data/${baseAppApiName}/order_hdr/${orderId}`,
      headers: adminHeaders(),
    });
    expect(getOrder.statusCode).toBe(200);
    const orderBody = getOrder.json() as {
      data: { lines?: Array<{ _labels?: Record<string, string> }> };
    };
    expect(orderBody.data.lines?.[0]?._labels?.vendor_id).toBe("Acme Supplies");
  });

  it("D410: WizardService.createWizard distinguishes open_<wizard> script 23505 collision from duplicate wizard name", async () => {
    // Create a script named open_my_wiz in base app
    const scRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: adminHeaders(),
      payload: {
        appId: baseAppId,
        name: "open_my_wiz",
        label: "Existing Open Script",
        trigger: "action",
        modelId: targetModelId,
        sourceTs: "return {};",
      },
    });
    expect(scRes.statusCode).toBe(201);

    // Create a handler script for the wizard
    const handlerRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: adminHeaders(),
      payload: {
        appId: baseAppId,
        name: "my_wiz_handler",
        label: "My Wiz Handler",
        trigger: "action",
        sourceTs: "return { message: 'ok' };",
      },
    });
    expect(handlerRes.statusCode).toBe(201);
    const handlerScriptId = (handlerRes.json() as IdResponse).id;

    // Creating wizard "my_wiz" with launchButton triggers unique collision on _sys_scripts (open_my_wiz)
    const wizRes = await app.inject({
      method: "POST",
      url: "/meta/wizards",
      headers: adminHeaders(),
      payload: {
        appId: baseAppId,
        scriptId: handlerScriptId,
        name: "my_wiz",
        title: "My Wiz",
        fields: [],
        launchButton: {
          modelId: targetModelId,
          label: "Open Wiz",
          placement: "list",
          variant: "default",
        },
      },
    });
    expect(wizRes.statusCode).toBe(409);
    const errBody = wizRes.json() as { error: { code: string; message: string } };
    expect(errBody.error.code).toBe("WIZARD_SCRIPT_NAME_TAKEN");
    expect(errBody.error.message).toContain("open_my_wiz");
  });
});
