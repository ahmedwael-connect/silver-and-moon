import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AuthUser, CatalogResponse, GalleryScanResponseDto, SequenceDto } from "@erp/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { scanGallerySources } from "../src/gallery/scanner.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const ADMIN_TOKEN = "test-only-dev-api-token-m76-admin-01";

function makeOverrideSmappPackage(opts: {
  apiName: string;
  label: string;
  version: string;
}): Record<string, unknown> {
  return {
    formatVersion: 2,
    manifest: {
      apiName: opts.apiName,
      label: opts.label,
      version: opts.version,
      sdkVersion: "2.0",
      category: "Custom",
      author: "Override Author",
      description: "User override package",
      exportedAt: new Date().toISOString(),
      depends: [],
      dependencies: [],
    },
    models: [
      {
        apiName: "override_item",
        label: "Override Item",
        scope: "company",
        settings: { displayField: "name", defaultListColumns: ["name"], softDelete: false },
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
        permissions: [
          {
            role: "admin",
            canRead: true,
            canCreate: true,
            canUpdate: true,
            canDelete: true,
          },
        ],
      },
    ],
    rules: [],
    actions: [],
    scripts: [],
    sequences: [],
    wizards: [],
    workflows: [],
    printTemplates: [],
    dashboards: [],
    menus: [],
    settingDefinitions: [],
    activityTypes: [],
  };
}

describe("M76 v2.6.1 Live Platform UX & Integrity Fixes — Server Gate (D391–D394)", () => {
  let testDb: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;
  let expectedDbName = "";
  let appId = "";
  const appApiName = "m76_seq_app";
  let tempDir = "";

  const adminHeaders = (): Record<string, string> => ({
    authorization: `Bearer ${ADMIN_TOKEN}`,
  });

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "sm-m76-gallery-"));
    testDb = await createTestDatabase();
    db = createDb(testDb.connectionUri);
    const parsedUrl = new URL(testDb.connectionUri);
    expectedDbName = parsedUrl.pathname.replace(/^\/+/, "").split("/")[0] ?? "";

    app = await buildApp({
      db,
      databaseUrl: testDb.connectionUri,
      logLevel: "silent",
      enableDevAuth: true,
      devApiToken: ADMIN_TOKEN,
      appsPaths: [],
    });
    await app.ready();

    const appRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: adminHeaders(),
      payload: { apiName: appApiName, label: "M76 Sequence App" },
    });
    expect(appRes.statusCode).toBe(201);
    appId = (appRes.json() as { id: string }).id;
  });

  afterAll(async () => {
    await app.close();
    await db.destroy();
    await testDb.stop();
    if (tempDir) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("D391: GET /auth/me returns active database string", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/auth/me",
      headers: adminHeaders(),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as AuthUser;
    expect(typeof body.database).toBe("string");
    expect(body.database).toBe(expectedDbName);
  });

  it("D392: GalleryService auto-discovers bundled starter-apps when APPS_PATHS is empty, gives APPS_PATHS precedence on collision, and honors includeBundledStarters: false", async () => {
    // 1. Default route with APPS_PATHS=[] automatically discovers bundled starter apps
    const galleryRes = await app.inject({
      method: "GET",
      url: "/meta/gallery",
      headers: adminHeaders(),
    });
    expect(galleryRes.statusCode).toBe(200);
    const galleryBody = galleryRes.json() as GalleryScanResponseDto;
    expect(galleryBody.apps.length).toBeGreaterThan(0);
    const contactsApp = galleryBody.apps.find((a) => a.apiName === "contacts");
    expect(contactsApp).toBeDefined();
    expect(contactsApp?.sourceKind).toBe("smapp_file");

    // 2. User-configured APPS_PATHS overrides bundled starter on apiName collision
    const overrideLabel = "Custom Contacts Override";
    fs.writeFileSync(
      path.join(tempDir, "contacts.smapp"),
      JSON.stringify(
        makeOverrideSmappPackage({
          apiName: "contacts",
          label: overrideLabel,
          version: "9.9.9",
        }),
        null,
        2,
      ),
    );
    const overrideScan = scanGallerySources({ appsPaths: [tempDir] });
    const overriddenContacts = overrideScan.packages.get("contacts");
    expect(overriddenContacts).toBeDefined();
    expect(overriddenContacts?.label).toBe(overrideLabel);
    expect(overriddenContacts?.version).toBe("9.9.9");
    expect(overriddenContacts?.author).toBe("Override Author");

    // 3. Explicit opt-out returns 0 bundled starter apps
    const emptyScan = scanGallerySources({ appsPaths: [], includeBundledStarters: false });
    expect(emptyScan.scannedRoots).toEqual([]);
    expect(emptyScan.packages.size).toBe(0);
  });

  it("D393: Read-only auto-sequence emits readonly+autoSequence in catalog, overwrites client value on create, and ignores edits on update", async () => {
    const seqRes = await app.inject({
      method: "POST",
      url: "/meta/sequences",
      headers: adminHeaders(),
      payload: {
        appId,
        name: "d393_doc_seq",
        label: "D393 Doc Sequence",
        prefix: "INV-",
        padding: 4,
        startValue: 1,
        step: 1,
        resetPeriod: "none",
      },
    });
    expect(seqRes.statusCode).toBe(201);
    const seqId = (seqRes.json() as SequenceDto).id;

    const modelRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: adminHeaders(),
      payload: {
        apiName: "invoice_d393",
        label: "Invoice D393",
        scope: "shared",
        fields: [
          {
            apiName: "doc_no_default",
            label: "Doc No (default readonly)",
            type: "text",
            required: true,
            unique: true,
            config: { sequenceId: seqId },
          },
          {
            apiName: "doc_no_explicit",
            label: "Doc No (explicit readonly)",
            type: "text",
            required: false,
            unique: false,
            config: { sequenceId: seqId, sequenceReadonly: true },
          },
          {
            apiName: "note",
            label: "Note",
            type: "text",
            required: false,
            unique: false,
          },
        ],
      },
    });
    expect(modelRes.statusCode).toBe(201);

    // Check catalog serialization
    const catRes = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: adminHeaders(),
    });
    expect(catRes.statusCode).toBe(200);
    const catalog = catRes.json() as CatalogResponse;
    const catModel = catalog.apps
      .find((a) => a.apiName === appApiName)
      ?.models.find((m) => m.apiName === "invoice_d393");
    expect(catModel).toBeDefined();

    const fDefault = catModel?.fields.find((f) => f.apiName === "doc_no_default");
    expect(fDefault?.autoSequence).toBe(true);
    expect(fDefault?.readonly).toBe(true);

    const fExplicit = catModel?.fields.find((f) => f.apiName === "doc_no_explicit");
    expect(fExplicit?.autoSequence).toBe(true);
    expect(fExplicit?.readonly).toBe(true);

    // POST with client-supplied garbage ("ss") must be overwritten with generated sequence
    const createRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/invoice_d393`,
      headers: adminHeaders(),
      payload: {
        doc_no_default: "ss",
        doc_no_explicit: "tampered",
        note: "initial",
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = (
      createRes.json() as {
        data: {
          id: string;
          doc_no_default: string;
          doc_no_explicit: string;
          note: string;
        };
      }
    ).data;
    expect(created.doc_no_default).toMatch(/^INV-\d{4}$/);
    expect(created.doc_no_default).not.toBe("ss");
    expect(created.doc_no_explicit).toMatch(/^INV-\d{4}$/);
    expect(created.doc_no_explicit).not.toBe("tampered");

    // PATCH attempting to tamper with read-only sequence fields alongside a normal field
    const patchRes = await app.inject({
      method: "PATCH",
      url: `/data/${appApiName}/invoice_d393/${created.id}`,
      headers: adminHeaders(),
      payload: {
        doc_no_default: "HACK-9999",
        doc_no_explicit: "HACK-8888",
        note: "updated",
      },
    });
    expect(patchRes.statusCode).toBe(200);
    const updated = (
      patchRes.json() as {
        data: {
          doc_no_default: string;
          doc_no_explicit: string;
          note: string;
        };
      }
    ).data;
    expect(updated.doc_no_default).toBe(created.doc_no_default);
    expect(updated.doc_no_explicit).toBe(created.doc_no_explicit);
    expect(updated.note).toBe("updated");

    // PATCH containing ONLY the read-only sequence field must succeed without modifying it
    const patchOnlySeqRes = await app.inject({
      method: "PATCH",
      url: `/data/${appApiName}/invoice_d393/${created.id}`,
      headers: adminHeaders(),
      payload: {
        doc_no_default: "HACK-ONLY",
      },
    });
    expect(patchOnlySeqRes.statusCode).toBe(200);
    const afterOnlySeq = (patchOnlySeqRes.json() as { data: { doc_no_default: string } }).data;
    expect(afterOnlySeq.doc_no_default).toBe(created.doc_no_default);
  });

  it("D394: Editable auto-sequence (sequenceReadonly: false) allows manual override on create and update", async () => {
    const seqRes = await app.inject({
      method: "POST",
      url: "/meta/sequences",
      headers: adminHeaders(),
      payload: {
        appId,
        name: "d394_doc_seq",
        label: "D394 Editable Sequence",
        prefix: "REF-",
        padding: 4,
        startValue: 1,
        step: 1,
        resetPeriod: "none",
      },
    });
    expect(seqRes.statusCode).toBe(201);
    const seqId = (seqRes.json() as SequenceDto).id;

    const modelRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: adminHeaders(),
      payload: {
        apiName: "invoice_d394",
        label: "Invoice D394",
        scope: "shared",
        fields: [
          {
            apiName: "ref_no",
            label: "Ref No",
            type: "text",
            required: true,
            unique: false,
            config: { sequenceId: seqId, sequenceReadonly: false },
          },
        ],
      },
    });
    expect(modelRes.statusCode).toBe(201);

    // Catalog emits autoSequence: true and NOT readonly
    const catRes = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: adminHeaders(),
    });
    expect(catRes.statusCode).toBe(200);
    const catalog = catRes.json() as CatalogResponse;
    const catField = catalog.apps
      .find((a) => a.apiName === appApiName)
      ?.models.find((m) => m.apiName === "invoice_d394")
      ?.fields.find((f) => f.apiName === "ref_no");
    expect(catField?.autoSequence).toBe(true);
    expect(catField?.readonly).not.toBe(true);

    // Manual value kept on POST
    const createManualRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/invoice_d394`,
      headers: adminHeaders(),
      payload: { ref_no: "MANUAL-001" },
    });
    expect(createManualRes.statusCode).toBe(201);
    const createdManual = (createManualRes.json() as { data: { id: string; ref_no: string } }).data;
    expect(createdManual.ref_no).toBe("MANUAL-001");

    // Manual edit allowed on PATCH
    const patchManualRes = await app.inject({
      method: "PATCH",
      url: `/data/${appApiName}/invoice_d394/${createdManual.id}`,
      headers: adminHeaders(),
      payload: { ref_no: "MANUAL-002" },
    });
    expect(patchManualRes.statusCode).toBe(200);
    const patchedManual = (patchManualRes.json() as { data: { ref_no: string } }).data;
    expect(patchedManual.ref_no).toBe("MANUAL-002");

    // Blank value on POST still auto-generates
    const createAutoRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/invoice_d394`,
      headers: adminHeaders(),
      payload: {},
    });
    expect(createAutoRes.statusCode).toBe(201);
    const createdAuto = (createAutoRes.json() as { data: { ref_no: string } }).data;
    expect(createdAuto.ref_no).toBe("REF-0001");
  });
});
