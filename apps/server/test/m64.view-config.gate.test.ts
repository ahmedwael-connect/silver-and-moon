import {
  CatalogResponseSchema,
  type ModelViewConfig,
  ModelWithFieldsDtoSchema,
  resolveRowDecoration,
  type RowDecorationRule,
} from "@erp/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { UserService } from "../src/auth/users.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { applyModelChange } from "../src/metadata/rebuild/executor.js";
import { planModelChange } from "../src/metadata/rebuild/planner.js";
import { MetadataService } from "../src/metadata/service.js";
import { applyAppPackage } from "../src/packages/applier.js";
import { exportAppPackage } from "../src/packages/exporter.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

describe("M64 View Customization & Conditional Decorations Gate (D326–D330)", () => {
  let container: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;
  let meta: MetadataService;
  let users: UserService;
  let adminToken: string;

  let appId: string;
  let ticketId: string;

  const fullViewConfig: ModelViewConfig = {
    defaultView: "kanban",
    defaultSortField: "createdAt",
    defaultSortDir: "desc",
    defaultGroupBy: "status",
    rowDecorations: [
      {
        label: "Overdue Urgent",
        condition: {
          and: [
            { field: "status", op: "eq", value: "overdue" },
            { field: "amount", op: "gte", value: 1000 },
          ],
        },
        tone: "danger",
        bold: true,
      },
      {
        label: "Closed",
        condition: { field: "status", op: "eq", value: "closed" },
        tone: "muted",
        strikethrough: true,
      },
    ],
    kanban: {
      groupByField: "status",
      cardTitleField: "title",
      cardSubtitleField: "due_date",
      cardFields: ["amount", "priority"],
      subtotalField: "amount",
    },
    calendar: {
      dateField: "due_date",
      titleField: "title",
      colorField: "status",
    },
  };

  beforeAll(async () => {
    container = await createTestDatabase();
    db = createDb(container.getConnectionUri());
    await runMigrations(db);

    meta = new MetadataService(db);
    users = new UserService(db, 1024);

    await users.createUser({
      email: "m64-admin@example.com",
      displayName: "M64 Admin",
      password: "admin-password-1234",
      roles: ["admin"],
    });

    app = await buildApp({
      db,
      enableDevAuth: false,
      scryptN: 1024,
      logLevel: "silent",
    });

    const loginRes = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: "m64-admin@example.com", password: "admin-password-1234" },
    });
    adminToken = loginRes.json().token as string;

    const createdApp = await meta.createApp({ apiName: "ops_view", label: "Ops View" });
    appId = createdApp.id;

    const ticket = await meta.createModel(appId, {
      apiName: "ticket",
      label: "Ticket",
      scope: "company",
      fields: [
        { apiName: "title", label: "Title", type: "text", required: true },
        {
          apiName: "status",
          label: "Status",
          type: "select",
          config: {
            options: [
              { value: "open", label: "Open" },
              { value: "overdue", label: "Overdue" },
              { value: "closed", label: "Closed" },
            ],
          },
        },
        {
          apiName: "amount",
          label: "Amount",
          type: "decimal",
          config: { precision: 10, scale: 2 },
        },
        {
          apiName: "priority",
          label: "Priority",
          type: "select",
          config: {
            options: [
              { value: "low", label: "Low" },
              { value: "high", label: "High" },
            ],
          },
        },
        { apiName: "due_date", label: "Due Date", type: "date" },
        { apiName: "obsolete_note", label: "Obsolete Note", type: "text" },
      ],
    });
    ticketId = ticket.id;
  });

  afterAll(async () => {
    await app.close();
    await db.destroy();
    await container.stop();
  });

  it("D326: persists viewConfig via PUT /meta/models/:id/settings and exposes it on GET /catalog", async () => {
    const model = await meta.getModel(ticketId);
    expect(model).not.toBeNull();

    const saveRes = await app.inject({
      method: "PUT",
      url: `/meta/models/${ticketId}/settings`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        baseRevision: model?.revision ?? 0,
        viewConfig: fullViewConfig,
      },
    });
    expect(saveRes.statusCode).toBe(200);
    const updated = ModelWithFieldsDtoSchema.parse(saveRes.json());
    expect(updated.settings?.viewConfig).toEqual(fullViewConfig);

    const catalogRes = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(catalogRes.statusCode).toBe(200);
    const catalog = CatalogResponseSchema.parse(catalogRes.json());
    const catalogModel = catalog.apps
      .find((a) => a.apiName === "ops_view")
      ?.models.find((m) => m.apiName === "ticket");
    expect(catalogModel?.viewConfig).toEqual(fullViewConfig);
  });

  it("D327: rejects unknown field references in viewConfig and > 10 rowDecorations with 400", async () => {
    const model = await meta.getModel(ticketId);
    const rev = model?.revision ?? 0;

    const unknownFieldRes = await app.inject({
      method: "PUT",
      url: `/meta/models/${ticketId}/settings`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        baseRevision: rev,
        viewConfig: {
          defaultSortField: "nonexistent_field",
          kanban: {
            cardTitleField: "missing_title",
          },
          calendar: {
            dateField: "missing_date",
          },
          rowDecorations: [
            {
              condition: { field: "ghost_field", op: "eq", value: "x" },
              tone: "danger",
            },
          ],
        },
      },
    });
    expect(unknownFieldRes.statusCode).toBe(400);
    expect(unknownFieldRes.json().error.code).toBe("SETTINGS_INVALID");

    const tooManyRules: RowDecorationRule[] = Array.from({ length: 11 }, (_, idx) => ({
      label: `Rule ${idx + 1}`,
      condition: { field: "status", op: "eq", value: "open" },
      tone: "info",
    }));
    const maxRulesRes = await app.inject({
      method: "PUT",
      url: `/meta/models/${ticketId}/settings`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        baseRevision: rev,
        viewConfig: {
          rowDecorations: tooManyRules,
        },
      },
    });
    expect(maxRulesRes.statusCode).toBe(400);
    expect(maxRulesRes.json().error.code).toBe("SETTINGS_INVALID");
  });

  it("D328: archiving a referenced field via M2 rebuild cleans stale references from viewConfig", async () => {
    const current = await meta.getModel(ticketId);
    expect(current).not.toBeNull();

    const saveRes = await app.inject({
      method: "PUT",
      url: `/meta/models/${ticketId}/settings`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        baseRevision: current?.revision ?? 0,
        viewConfig: {
          defaultView: "kanban",
          defaultSortField: "obsolete_note",
          defaultGroupBy: "obsolete_note",
          rowDecorations: [
            {
              label: "Has Note",
              condition: { field: "obsolete_note", op: "isnull", value: false },
              tone: "warning",
            },
            {
              label: "Closed",
              condition: { field: "status", op: "eq", value: "closed" },
              tone: "muted",
            },
          ],
          kanban: {
            groupByField: "status",
            cardTitleField: "title",
            cardSubtitleField: "obsolete_note",
            cardFields: ["amount", "obsolete_note"],
          },
          calendar: {
            dateField: "due_date",
            titleField: "obsolete_note",
          },
        },
      },
    });
    expect(saveRes.statusCode).toBe(200);

    const beforeRebuild = await meta.getModel(ticketId);
    expect(beforeRebuild).not.toBeNull();

    const dropSpec = {
      apiName: beforeRebuild?.apiName ?? "ticket",
      label: beforeRebuild?.label ?? "Ticket",
      fields: (beforeRebuild?.fields ?? [])
        .filter((f) => f.apiName !== "obsolete_note")
        .map((f) => ({
          id: f.id,
          apiName: f.apiName,
          label: f.label,
          type: f.type,
          required: f.required,
          unique: f.unique,
          config: f.config,
        })),
      baseRevision: beforeRebuild?.revision ?? 0,
    };
    const dropPlan = await planModelChange(db, ticketId, dropSpec);
    await applyModelChange(db, ticketId, dropSpec, dropPlan.planHash, "destructive");

    const afterRebuild = await meta.getModel(ticketId);
    const vc = afterRebuild?.settings?.viewConfig;
    expect(vc?.defaultView).toBe("kanban");
    expect(vc?.defaultSortField).toBeUndefined();
    expect(vc?.defaultGroupBy).toBeUndefined();
    expect(vc?.rowDecorations).toHaveLength(1);
    expect(vc?.rowDecorations?.[0]?.label).toBe("Closed");
    expect(vc?.kanban).toEqual({
      groupByField: "status",
      cardTitleField: "title",
      cardFields: ["amount"],
    });
    expect(vc?.calendar).toEqual({
      dateField: "due_date",
    });

    // Restore fullViewConfig for the export/import round-trip test
    const restoreRes = await app.inject({
      method: "PUT",
      url: `/meta/models/${ticketId}/settings`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        baseRevision: afterRebuild?.revision ?? 0,
        viewConfig: fullViewConfig,
      },
    });
    expect(restoreRes.statusCode).toBe(200);
  });

  it("D329: .smapp export/import round-trip preserves settings.viewConfig intact", async () => {
    const exported = await exportAppPackage(db, appId, {
      version: "1.0.0",
    });

    const exportedTicket = exported.package.models.find((m) => m.apiName === "ticket");
    expect(exportedTicket?.settings?.viewConfig).toEqual(fullViewConfig);

    // Import under a clean copy of the app to verify applier persists viewConfig
    const renamedPkg = {
      ...exported.package,
      manifest: {
        ...exported.package.manifest,
        apiName: "ops_view_copy",
        label: "Ops View Copy",
      },
      models: exported.package.models,
    };
    const imported = await applyAppPackage(db, {
      package: renamedPkg,
      confirmWarnings: true,
    });
    expect(imported.install.appApiName).toBe("ops_view_copy");

    const catalogRes = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(catalogRes.statusCode).toBe(200);
    const catalog = CatalogResponseSchema.parse(catalogRes.json());
    const copiedTicket = catalog.apps
      .find((a) => a.apiName === "ops_view_copy")
      ?.models.find((m) => m.apiName === "ticket");
    expect(copiedTicket?.viewConfig).toEqual(fullViewConfig);
  });

  it("D330: resolveRowDecoration evaluates compound FilterNode conditions in priority order", () => {
    const rules: RowDecorationRule[] = [
      {
        label: "Critical",
        condition: {
          and: [
            { field: "status", op: "eq", value: "overdue" },
            { field: "amount", op: "gte", value: "1000.00" },
          ],
        },
        tone: "danger",
        bold: true,
      },
      {
        label: "Overdue Or Urgent",
        condition: {
          or: [
            { field: "status", op: "eq", value: "overdue" },
            { field: "priority", op: "eq", value: "high" },
          ],
        },
        tone: "warning",
      },
      {
        label: "Not Open",
        condition: {
          not: { field: "status", op: "eq", value: "open" },
        },
        tone: "muted",
        strikethrough: true,
      },
    ];

    expect(
      resolveRowDecoration(rules, { status: "overdue", amount: "1500.00", priority: "high" }),
    )?.toEqual(rules[0]);

    expect(
      resolveRowDecoration(rules, { status: "overdue", amount: "200.00", priority: "low" }),
    )?.toEqual(rules[1]);

    expect(
      resolveRowDecoration(rules, { status: "closed", amount: "0.00", priority: "low" }),
    )?.toEqual(rules[2]);

    expect(
      resolveRowDecoration(rules, { status: "open", amount: "50.00", priority: "low" }),
    ).toBeNull();

    expect(resolveRowDecoration(undefined, { status: "overdue" })).toBeNull();
  });
});
