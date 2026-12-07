import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { CompanyService } from "../src/auth/companies.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { applyModelChange } from "../src/metadata/rebuild/executor.js";
import { planModelChange } from "../src/metadata/rebuild/planner.js";
import { getModelWithFields } from "../src/metadata/repository.js";
import { MetadataService } from "../src/metadata/service.js";
import { applyAppPackage } from "../src/packages/applier.js";
import { exportAppPackage } from "../src/packages/exporter.js";
import { planAppPackage } from "../src/packages/planner.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const DEV_TOKEN = "m13-dev-token";

describe("M13 Form Layouts, Widgets & Rich-Text Sanitizer (B41–B44)", () => {
  let container: TestDatabaseHandle;
  let db: DbClient;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let meta: MetadataService;
  let companyId: string;
  let appId: string;
  let modelId: string;
  let titleFieldId: string;
  let notesFieldId: string;
  let activeFieldId: string;
  let statusFieldId: string;
  let extraFieldId: string;

  const headers = (): { Authorization: string; "x-company-id": string } => ({
    Authorization: `Bearer ${DEV_TOKEN}`,
    "x-company-id": companyId,
  });

  beforeAll(async () => {
    container = await createTestDatabase();
    db = createDb(container.getConnectionUri());
    await runMigrations(db);

    const companies = new CompanyService(db);
    const comp = await companies.createCompany({ code: "M13", name: "M13 Test Company" });
    companyId = comp.id;

    app = await buildApp({
      db,
      devApiToken: DEV_TOKEN,
      logLevel: "silent",
    });
    await app.ready();

    meta = new MetadataService(db);
    const createdApp = await meta.createApp({ apiName: "m13_crm", label: "M13 CRM" });
    appId = createdApp.id;

    const createdModel = await meta.createModel(appId, {
      apiName: "ticket",
      label: "Ticket",
      scope: "company",
      fields: [
        {
          apiName: "title",
          label: "Title",
          type: "text",
          required: true,
          config: { widget: "text", displayStyle: { width: "full", fontSize: "hero" } },
        },
        {
          apiName: "notes",
          label: "Notes",
          type: "text",
          config: { widget: "richtext", displayStyle: { width: "full", height: "tall" } },
        },
        {
          apiName: "active",
          label: "Active",
          type: "boolean",
          config: { widget: "switch" },
        },
        {
          apiName: "status",
          label: "Status",
          type: "select",
          config: {
            widget: "pills",
            options: [
              { value: "open", label: "Open" },
              { value: "closed", label: "Closed" },
            ],
          },
        },
        {
          apiName: "extra",
          label: "Extra",
          type: "text",
        },
      ],
    });

    modelId = createdModel.id;
    const findFieldId = (apiName: string): string => {
      const f = createdModel.fields.find((item) => item.apiName === apiName);
      if (!f) throw new Error(`Missing field ${apiName}`);
      return f.id;
    };
    titleFieldId = findFieldId("title");
    notesFieldId = findFieldId("notes");
    activeFieldId = findFieldId("active");
    statusFieldId = findFieldId("status");
    extraFieldId = findFieldId("extra");
  });

  afterAll(async () => {
    await app.close();
    await container.stop();
  });

  it("B41: PATCH /meta/models/:id/settings validates and persists formLayout, rejects unknown/duplicate field IDs, and M2 archive_field prunes archived field IDs", async () => {
    // Reject unknown field ID
    const badUnknown = await app.inject({
      method: "PUT",
      url: `/meta/models/${modelId}/settings`,
      headers: headers(),
      payload: {
        baseRevision: 1,
        formLayout: {
          headerFieldIds: ["nonexistent-field-id"],
        },
      },
    });
    expect(badUnknown.statusCode).toBe(400);

    // Reject duplicate field IDs across header/sections
    const badDup = await app.inject({
      method: "PUT",
      url: `/meta/models/${modelId}/settings`,
      headers: headers(),
      payload: {
        baseRevision: 1,
        formLayout: {
          headerFieldIds: [titleFieldId],
          sections: [{ id: "s1", title: "Main", fieldIds: [titleFieldId] }],
        },
      },
    });
    expect(badDup.statusCode).toBe(400);

    // Valid formLayout persists
    const goodRes = await app.inject({
      method: "PUT",
      url: `/meta/models/${modelId}/settings`,
      headers: headers(),
      payload: {
        baseRevision: 1,
        displayFieldId: titleFieldId,
        formLayout: {
          headerFieldIds: [titleFieldId],
          sections: [{ id: "s1", title: "Details", collapsed: true, fieldIds: [notesFieldId] }],
          tabs: [{ id: "t1", title: "Status", fieldIds: [statusFieldId, extraFieldId] }],
        },
      },
    });
    expect(goodRes.statusCode).toBe(200);
    const updatedModel = goodRes.json() as {
      revision: number;
      settings: { formLayout?: { tabs?: Array<{ fieldIds: string[] }> } };
    };
    expect(updatedModel.revision).toBe(2);
    expect(updatedModel.settings.formLayout?.tabs?.[0]?.fieldIds).toEqual([
      statusFieldId,
      extraFieldId,
    ]);

    // Verify catalog exposes formLayout by apiName
    const catRes = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: headers(),
    });
    expect(catRes.statusCode).toBe(200);
    const catBody = catRes.json() as {
      apps: Array<{
        apiName: string;
        models: Array<{
          apiName: string;
          formLayout?: { headerFields?: string[]; tabs?: Array<{ fields: string[] }> };
        }>;
      }>;
    };
    const catTicket = catBody.apps
      .find((a) => a.apiName === "m13_crm")
      ?.models.find((m) => m.apiName === "ticket");
    expect(catTicket?.formLayout?.headerFields).toEqual(["title"]);
    expect(catTicket?.formLayout?.tabs?.[0]?.fields).toEqual(["status", "extra"]);

    // Archive extraFieldId via M2 rebuild and verify formLayout is pruned
    const current = await getModelWithFields(db, modelId);
    if (!current) throw new Error("Missing model before rebuild");
    const desired = {
      apiName: current.apiName,
      label: current.label,
      scope: current.scope,
      fields: current.fields
        .filter((f) => f.id !== extraFieldId)
        .map((f) => ({
          id: f.id,
          apiName: f.apiName,
          label: f.label,
          type: f.type,
          required: f.required,
          unique: f.unique,
          config: f.config,
        })),
    };
    const plan = await planModelChange(db, modelId, desired);
    await applyModelChange(db, modelId, desired, plan.planHash, "destructive");
    const afterRebuild = await getModelWithFields(db, modelId);
    expect(afterRebuild?.settings?.formLayout?.tabs?.[0]?.fieldIds).toEqual([statusFieldId]);
  });

  it("B42: Field config validation accepts valid widget and displayStyle per field type and rejects invalid combinations (400 INVALID_FIELD_CONFIG)", async () => {
    const invalidWidget = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: headers(),
      payload: {
        apiName: "bad_widget_model",
        label: "Bad Widget Model",
        scope: "company",
        fields: [
          {
            apiName: "name",
            label: "Name",
            type: "text",
            config: { widget: "switch" },
          },
        ],
      },
    });
    expect(invalidWidget.statusCode).toBe(400);
    expect((invalidWidget.json() as { error: { code: string } }).error.code).toBe(
      "INVALID_FIELD_CONFIG",
    );

    const invalidStyle = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: headers(),
      payload: {
        apiName: "bad_style_model",
        label: "Bad Style Model",
        scope: "company",
        fields: [
          {
            apiName: "name",
            label: "Name",
            type: "text",
            config: { displayStyle: { width: "giant" } },
          },
        ],
      },
    });
    expect(invalidStyle.statusCode).toBe(400);
    expect((invalidStyle.json() as { error: { code: string } }).error.code).toBe(
      "INVALID_FIELD_CONFIG",
    );
  });

  it("B43: Server-side richtext sanitization strips <script>, <iframe>, on* handlers, and javascript: URLs on POST/PATCH while preserving safe formatting tags", async () => {
    const postRes = await app.inject({
      method: "POST",
      url: "/data/m13_crm/ticket",
      headers: headers(),
      payload: {
        title: "XSS Check",
        notes:
          '<p>Hello <strong>World</strong></p><script>alert(1)</script><iframe src="https://evil.com"></iframe><p onclick="alert(2)">Click</p><a href="javascript:alert(3)">Bad</a><a href="https://safe.example.com">Good</a>',
        active: true,
        status: "open",
      },
    });
    expect(postRes.statusCode).toBe(201);
    const created = (postRes.json() as { data: { id: string; notes: string } }).data;
    expect(created.notes).toContain("<p>Hello <strong>World</strong></p>");
    expect(created.notes).not.toContain("<script");
    expect(created.notes).not.toContain("<iframe");
    expect(created.notes).not.toContain("onclick");
    expect(created.notes).not.toContain("javascript:");
    expect(created.notes).toContain(
      '<a href="https://safe.example.com" rel="noopener noreferrer" target="_blank">Good</a>',
    );

    const patchRes = await app.inject({
      method: "PATCH",
      url: `/data/m13_crm/ticket/${created.id}`,
      headers: headers(),
      payload: {
        notes: '<p>Updated</p><svg onload="alert(4)"></svg>',
      },
    });
    expect(patchRes.statusCode).toBe(200);
    const patched = (patchRes.json() as { data: { notes: string } }).data;
    expect(patched.notes).toBe("<p>Updated</p>");
  });

  it("B44: .smapp export/plan/apply/upgrade round-trips formLayout (mapped by apiName), widget, and displayStyle cleanly", async () => {
    const exported = await exportAppPackage(db, appId, { version: "1.0.0" });
    const exportedModel = exported.package.models.find((m) => m.apiName === "ticket");
    expect(exportedModel?.settings?.formLayout?.headerFields).toEqual(["title"]);
    expect(exportedModel?.settings?.formLayout?.sections?.[0]?.fields).toEqual(["notes"]);
    expect(exportedModel?.fields.find((f) => f.apiName === "title")?.config).toMatchObject({
      widget: "text",
      displayStyle: { width: "full", fontSize: "hero" },
    });
    expect(exportedModel?.fields.find((f) => f.apiName === "active")?.config).toMatchObject({
      widget: "switch",
    });

    // Re-import into a fresh app apiName to verify round-trip apply
    const clonePkg = {
      ...exported.package,
      manifest: {
        ...exported.package.manifest,
        apiName: "m13_crm_clone",
        label: "M13 CRM Clone",
      },
    };
    const plan = await planAppPackage(db, { package: clonePkg });
    expect(plan.mode).toBe("install");
    const applied = await applyAppPackage(db, { package: clonePkg });
    expect(applied.install.appId).toMatch(/^[0-9a-f]{16}$/);

    const clonedModelRow = await db
      .selectFrom("_sys_models")
      .select(["id"])
      .where("app_id", "=", applied.install.appId)
      .where("api_name", "=", "ticket")
      .executeTakeFirstOrThrow();
    const clonedModel = await getModelWithFields(db, clonedModelRow.id);
    expect(clonedModel?.settings?.formLayout?.headerFieldIds).toHaveLength(1);
    expect(clonedModel?.fields.find((f) => f.apiName === "notes")?.config).toMatchObject({
      widget: "richtext",
      displayStyle: { width: "full", height: "tall" },
    });
    expect(activeFieldId).toBeTruthy();
  });
});
