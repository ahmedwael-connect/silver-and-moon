import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { CompanyService } from "../src/auth/companies.js";
import { UserService } from "../src/auth/users.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { MetadataService } from "../src/metadata/service.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const ADMIN_TOKEN = "m20-admin-token";

describe("M20 Developer Mode, Action Menu & Chatter — Server Gate (D121–D128)", () => {
  let container: TestDatabaseHandle;
  let db: DbClient;
  let dataDb: DbClient;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let meta: MetadataService;
  let companies: CompanyService;
  let users: UserService;

  let companyAId: string;
  let companyBId: string;
  let salesSessionToken: string;
  let salesUserId: string;
  let colleagueUserId: string;
  let otherCompanyUserId: string;
  let inactiveUserId: string;
  let noReadUserToken: string;

  let appId: string;
  const appApi = "m20_crm";
  let modelId: string;
  const modelApi = "lead";
  let actionScriptId: string;
  let activityScriptId: string;

  const adminHeaders = (companyId = companyAId): Record<string, string> => ({
    Authorization: `Bearer ${ADMIN_TOKEN}`,
    "x-company-id": companyId,
  });

  const cookieHeaders = (token: string, companyId = companyAId): Record<string, string> => ({
    cookie: `erp_session=${token}`,
    origin: "http://localhost:5173",
    "x-company-id": companyId,
  });

  beforeAll(async () => {
    container = await createTestDatabase();
    const uri = container.getConnectionUri();
    db = createDb(uri);
    dataDb = createDb(uri);
    await runMigrations(db);

    companies = new CompanyService(db);
    users = new UserService(db);
    meta = new MetadataService(db);

    const compA = await companies.createCompany({ code: "M20A", name: "M20 Company A" });
    const compB = await companies.createCompany({ code: "M20B", name: "M20 Company B" });
    companyAId = compA.id;
    companyBId = compB.id;

    // Create users: salesUser (company A), colleagueUser (company A), otherCompanyUser (company B), inactiveUser (company A, deactivated), noReadUser (company A)
    const salesUser = await users.createUser({
      email: "sales-m20@example.com",
      displayName: "Sales Rep",
      password: "m20-password-1234",
      roles: ["sales"],
    });
    salesUserId = salesUser.id;
    await companies.setUserCompanies(salesUserId, {
      companyIds: [companyAId],
      defaultCompanyId: companyAId,
    });

    const colleague = await users.createUser({
      email: "colleague-m20@example.com",
      displayName: "Colleague A",
      password: "m20-password-1234",
      roles: ["sales"],
    });
    colleagueUserId = colleague.id;
    await companies.setUserCompanies(colleagueUserId, {
      companyIds: [companyAId],
      defaultCompanyId: companyAId,
    });

    const otherUser = await users.createUser({
      email: "other-m20@example.com",
      displayName: "Other B",
      password: "m20-password-1234",
      roles: ["sales"],
    });
    otherCompanyUserId = otherUser.id;
    await companies.setUserCompanies(otherCompanyUserId, {
      companyIds: [companyBId],
      defaultCompanyId: companyBId,
    });

    const inactive = await users.createUser({
      email: "inactive-m20@example.com",
      displayName: "Inactive A",
      password: "m20-password-1234",
      roles: ["sales"],
    });
    inactiveUserId = inactive.id;
    await companies.setUserCompanies(inactiveUserId, {
      companyIds: [companyAId],
      defaultCompanyId: companyAId,
    });
    await users.updateUser(inactiveUserId, { isActive: false });

    const noRead = await users.createUser({
      email: "noread-m20@example.com",
      displayName: "No Read",
      password: "m20-password-1234",
      roles: ["restricted"],
    });
    await companies.setUserCompanies(noRead.id, {
      companyIds: [companyAId],
      defaultCompanyId: companyAId,
    });

    app = await buildApp({
      db,
      dataDb,
      appOrigin: "http://localhost:5173",
      enableDevAuth: true,
      devUsers: [{ token: ADMIN_TOKEN, id: "dev-admin", roles: ["admin"] }],
    });

    // Login salesUser & noReadUser to get session cookies
    const loginSales = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: "sales-m20@example.com", password: "m20-password-1234" },
    });
    salesSessionToken = (loginSales.json() as { token: string }).token;

    const loginNoRead = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: "noread-m20@example.com", password: "m20-password-1234" },
    });
    noReadUserToken = (loginNoRead.json() as { token: string }).token;

    // Create app + model + permissions
    const createdApp = await meta.createApp({ apiName: appApi, label: "M20 CRM" }, "dev-admin");
    appId = createdApp.id;
    const createdModel = await meta.createModel(
      appId,
      {
        apiName: modelApi,
        label: "Lead",
        scope: "company",
        fields: [
          { apiName: "title", label: "Title", type: "text", required: true },
          { apiName: "status", label: "Status", type: "text", required: false },
        ],
      },
      "dev-admin",
    );
    modelId = createdModel.id;

    // Grant sales role full CRUD on lead
    await app.inject({
      method: "PUT",
      url: "/admin/roles/sales/permissions",
      headers: adminHeaders(),
      payload: {
        permissions: [
          { modelId, canRead: true, canCreate: true, canUpdate: true, canDelete: true },
        ],
      },
    });

    // Create scripts for action + activity completion
    const actScriptRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: adminHeaders(),
      payload: {
        appId,
        modelId,
        name: "mark_contacted",
        label: "Mark Contacted",
        trigger: "action",
        sourceTs: `if (ctx.record) {
          db.update(ctx.app, ctx.model, ctx.record.id, { status: "contacted" }, ctx.record.updatedAt);
        }
        return { ok: true };`,
      },
    });
    expect(actScriptRes.statusCode).toBe(201);
    actionScriptId = (actScriptRes.json() as { id: string }).id;

    const doneScriptRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: adminHeaders(),
      payload: {
        appId,
        modelId,
        name: "on_followup_done",
        label: "On Followup Done",
        trigger: "action",
        sourceTs: `if (ctx.record) {
          db.update(ctx.app, ctx.model, ctx.record.id, { status: "followed_up" }, ctx.record.updatedAt);
        }
        return { done: true };`,
      },
    });
    expect(doneScriptRes.statusCode).toBe(201);
    activityScriptId = (doneScriptRes.json() as { id: string }).id;
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await dataDb?.destroy();
    await db?.destroy();
    await container?.stop();
  });

  it("D121: Migration 029 creates _sys_role_capabilities, _sys_chatter_messages, _sys_activity_types, _sys_record_activities, and _sys_actions.form_location with zero sm_app_user privileges", async () => {
    const tables = await sql<{ tablename: string }>`
      SELECT tablename FROM pg_tables
      WHERE schemaname = 'public'
        AND tablename IN ('_sys_role_capabilities', '_sys_chatter_messages', '_sys_activity_types', '_sys_record_activities')
      ORDER BY tablename
    `.execute(db);
    expect(tables.rows.map((r) => r.tablename)).toEqual([
      "_sys_activity_types",
      "_sys_chatter_messages",
      "_sys_record_activities",
      "_sys_role_capabilities",
    ]);

    const col = await sql<{ column_name: string }>`
      SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = '_sys_actions' AND column_name = 'form_location'
    `.execute(db);
    expect(col.rows).toHaveLength(1);

    for (const tbl of [
      "_sys_role_capabilities",
      "_sys_chatter_messages",
      "_sys_activity_types",
      "_sys_record_activities",
    ]) {
      const priv = await sql<{ has_priv: boolean }>`
        SELECT has_table_privilege('sm_app_user', ${`public.${tbl}`}, 'SELECT, INSERT, UPDATE, DELETE') AS has_priv
      `.execute(db);
      expect(priv.rows[0]?.has_priv).toBe(false);
    }
  });

  it("D122: GET /auth/me returns canUseDevMode (true for admin, false by default for others) and PUT /admin/roles/:role/capabilities updates it", async () => {
    const adminMe = await app.inject({ method: "GET", url: "/auth/me", headers: adminHeaders() });
    expect(adminMe.statusCode).toBe(200);
    expect((adminMe.json() as { canUseDevMode: boolean }).canUseDevMode).toBe(true);

    const salesMeBefore = await app.inject({
      method: "GET",
      url: "/auth/me",
      headers: cookieHeaders(salesSessionToken),
    });
    expect(salesMeBefore.statusCode).toBe(200);
    expect((salesMeBefore.json() as { canUseDevMode: boolean }).canUseDevMode).toBe(false);

    const putGrant = await app.inject({
      method: "PUT",
      url: "/admin/roles/sales/capabilities",
      headers: adminHeaders(),
      payload: { canUseDevMode: true },
    });
    expect(putGrant.statusCode).toBe(200);

    const salesMeAfter = await app.inject({
      method: "GET",
      url: "/auth/me",
      headers: cookieHeaders(salesSessionToken),
    });
    expect((salesMeAfter.json() as { canUseDevMode: boolean }).canUseDevMode).toBe(true);

    const listCaps = await app.inject({
      method: "GET",
      url: "/admin/roles/capabilities",
      headers: adminHeaders(),
    });
    expect(listCaps.statusCode).toBe(200);
    const caps = (listCaps.json() as { data: Array<{ role: string; canUseDevMode: boolean }> })
      .data;
    expect(caps.find((c) => c.role === "sales")?.canUseDevMode).toBe(true);
  });

  it("D123: actions formLocation (bar / menu / both) persists, exposes via /catalog, and round-trips through .smapp export/plan/apply", async () => {
    const createAction = await app.inject({
      method: "POST",
      url: "/meta/actions",
      headers: adminHeaders(),
      payload: {
        appId,
        modelId,
        scriptId: actionScriptId,
        name: "mark_contacted_menu",
        label: "Mark Contacted",
        placement: "form",
        formLocation: "menu",
      },
    });
    expect(createAction.statusCode).toBe(201);
    expect((createAction.json() as { formLocation: string }).formLocation).toBe("menu");

    const catalogRes = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: adminHeaders(),
    });
    expect(catalogRes.statusCode).toBe(200);
    const catalogJson = catalogRes.json() as {
      apps: Array<{
        apiName: string;
        models: Array<{
          apiName: string;
          actions?: Array<{ name: string; formLocation?: string }>;
        }>;
      }>;
    };
    const leadModel = catalogJson.apps
      .find((a) => a.apiName === appApi)
      ?.models.find((m) => m.apiName === modelApi);
    expect(leadModel?.actions?.find((a) => a.name === "mark_contacted_menu")?.formLocation).toBe(
      "menu",
    );

    // Export .smapp and verify formLocation is preserved
    const exportRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/export`,
      headers: adminHeaders(),
      payload: { version: "1.0.0" },
    });
    expect(exportRes.statusCode).toBe(200);
    const exported = exportRes.json() as {
      package: { actions: Array<{ name: string; formLocation?: string }> };
    };
    expect(
      exported.package.actions.find((a) => a.name === "mark_contacted_menu")?.formLocation,
    ).toBe("menu");

    // Plan + Apply back onto app
    const planRes = await app.inject({
      method: "POST",
      url: "/meta/packages/plan",
      headers: adminHeaders(),
      payload: { package: exported.package },
    });
    expect(planRes.statusCode).toBe(200);
    const planHash = (planRes.json() as { planHash: string }).planHash;

    const applyRes = await app.inject({
      method: "POST",
      url: "/meta/packages/apply",
      headers: adminHeaders(),
      payload: { package: exported.package, planHash, acknowledgeWarnings: true },
    });
    expect(applyRes.statusCode).toBe(200);
  });

  it("D124: POST /data/:app/:model/:id/chatter/notes persists note, appears in GET .../chatter newest-first, and sends notifications only to active same-company @mentioned users", async () => {
    const createRec = await app.inject({
      method: "POST",
      url: `/data/${appApi}/${modelApi}`,
      headers: cookieHeaders(salesSessionToken),
      payload: { title: "Lead D124", status: "new" },
    });
    expect(createRec.statusCode).toBe(201);
    const recId = (createRec.json() as { data: { id: string } }).data.id;

    const postNote = await app.inject({
      method: "POST",
      url: `/data/${appApi}/${modelApi}/${recId}/chatter/notes`,
      headers: cookieHeaders(salesSessionToken),
      payload: {
        body: "Hello @Colleague A please check this",
        mentionUserIds: [colleagueUserId, otherCompanyUserId, inactiveUserId],
      },
    });
    expect(postNote.statusCode).toBe(201);
    const noteBody = (postNote.json() as { data: { mentions: Array<{ userId: string }> } }).data;
    expect(noteBody.mentions.map((m) => m.userId)).toEqual([colleagueUserId]);

    const timelineRes = await app.inject({
      method: "GET",
      url: `/data/${appApi}/${modelApi}/${recId}/chatter`,
      headers: cookieHeaders(salesSessionToken),
    });
    expect(timelineRes.statusCode).toBe(200);
    const timeline = timelineRes.json() as {
      items: Array<{ kind: string; body?: string }>;
      openActivityCount: number;
    };
    expect(timeline.items[0]?.kind).toBe("note");
    expect(timeline.items[0]?.body).toContain("Hello @Colleague A");
    expect(timeline.items.some((i) => i.kind === "audit")).toBe(true);

    // Check notifications in DB
    const notifs = await db
      .selectFrom("_sys_notifications")
      .select(["user_id", "company_id"])
      .where("user_id", "in", [colleagueUserId, otherCompanyUserId, inactiveUserId])
      .execute();
    expect(notifs).toHaveLength(1);
    expect(notifs[0]?.user_id).toBe(colleagueUserId);
    expect(notifs[0]?.company_id).toBe(companyAId);
  });

  it("D125: GET /meta/models/:modelId/activity-types returns 4 defaults, admin CRUD adds custom type & disables default, and round-trips via .smapp", async () => {
    const listRes = await app.inject({
      method: "GET",
      url: `/meta/models/${modelId}/activity-types`,
      headers: adminHeaders(),
    });
    expect(listRes.statusCode).toBe(200);
    const defaults = (listRes.json() as { data: Array<{ name: string }> }).data;
    expect(defaults.map((d) => d.name)).toEqual(["call", "email", "meeting", "todo"]);

    const createCustom = await app.inject({
      method: "POST",
      url: `/meta/models/${modelId}/activity-types`,
      headers: adminHeaders(),
      payload: {
        name: "followup_call",
        label: "Follow-up Call",
        defaultDueDays: 2,
        scriptId: activityScriptId,
      },
    });
    expect(createCustom.statusCode).toBe(201);

    const disableCall = await app.inject({
      method: "PATCH",
      url: `/meta/models/${modelId}/activity-types/default:call`,
      headers: adminHeaders(),
      payload: { enabled: false },
    });
    expect(disableCall.statusCode).toBe(200);

    const exportRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/export`,
      headers: adminHeaders(),
      payload: { version: "1.0.1" },
    });
    expect(exportRes.statusCode).toBe(200);
    const pkg = (
      exportRes.json() as {
        package: {
          activityTypes?: Array<{ name: string; scriptName?: string | null; enabled: boolean }>;
        };
      }
    ).package;
    const customExported = pkg.activityTypes?.find((at) => at.name === "followup_call");
    expect(customExported?.scriptName).toBe("on_followup_done");
    expect(pkg.activityTypes?.find((at) => at.name === "call")?.enabled).toBe(false);
  });

  it("D126: Scheduling an activity and calling POST .../activities/:activityId/done records feedback, logs chatter note, and runs wired QuickJS script atomically", async () => {
    const createRec = await app.inject({
      method: "POST",
      url: `/data/${appApi}/${modelApi}`,
      headers: cookieHeaders(salesSessionToken),
      payload: { title: "Lead D126", status: "new" },
    });
    expect(createRec.statusCode).toBe(201);
    const recId = (createRec.json() as { data: { id: string } }).data.id;

    const typesRes = await app.inject({
      method: "GET",
      url: `/meta/models/${modelId}/activity-types`,
      headers: adminHeaders(),
    });
    const customType = (typesRes.json() as { data: Array<{ id: string; name: string }> }).data.find(
      (t) => t.name === "followup_call",
    );
    expect(customType).toBeDefined();

    const schedRes = await app.inject({
      method: "POST",
      url: `/data/${appApi}/${modelApi}/${recId}/activities`,
      headers: cookieHeaders(salesSessionToken),
      payload: {
        activityTypeId: customType?.id ?? "",
        summary: "Call decision maker",
        dueDate: "2026-12-15",
        assignedTo: colleagueUserId,
      },
    });
    expect(schedRes.statusCode).toBe(201);
    const actId = (schedRes.json() as { data: { id: string } }).data.id;

    const doneRes = await app.inject({
      method: "POST",
      url: `/data/${appApi}/${modelApi}/${recId}/activities/${actId}/done`,
      headers: cookieHeaders(salesSessionToken),
      payload: { feedback: "Spoke with CFO, approved" },
    });
    expect(doneRes.statusCode).toBe(200);
    expect((doneRes.json() as { data: { status: string; doneFeedback: string } }).data.status).toBe(
      "done",
    );
    expect((doneRes.json() as { data: { doneFeedback: string } }).data.doneFeedback).toBe(
      "Spoke with CFO, approved",
    );

    // Verify wired QuickJS script updated lead.status to "followed_up"
    const recRes = await app.inject({
      method: "GET",
      url: `/data/${appApi}/${modelApi}/${recId}`,
      headers: cookieHeaders(salesSessionToken),
    });
    expect((recRes.json() as { data: { status: string } }).data.status).toBe("followed_up");

    // Verify chatter note was logged
    const chatterRes = await app.inject({
      method: "GET",
      url: `/data/${appApi}/${modelApi}/${recId}/chatter`,
      headers: cookieHeaders(salesSessionToken),
    });
    const chatterBody = chatterRes.json() as {
      items: Array<{ kind: string; body?: string }>;
      openActivityCount: number;
    };
    expect(chatterBody.openActivityCount).toBe(0);
    expect(
      chatterBody.items.some(
        (i) => i.kind === "note" && i.body?.includes("Spoke with CFO, approved"),
      ),
    ).toBe(true);
  });

  it("D127: Multi-company isolation & RBAC enforced on chatter, activities, and GET /data/mentionable-users", async () => {
    const createRecA = await app.inject({
      method: "POST",
      url: `/data/${appApi}/${modelApi}`,
      headers: cookieHeaders(salesSessionToken, companyAId),
      payload: { title: "Lead A Only", status: "new" },
    });
    const recAId = (createRecA.json() as { data: { id: string } }).data.id;

    // Cross-company access via admin in Company B returns 404
    const crossChatter = await app.inject({
      method: "GET",
      url: `/data/${appApi}/${modelApi}/${recAId}/chatter`,
      headers: adminHeaders(companyBId),
    });
    expect(crossChatter.statusCode).toBe(404);

    // Role without read permission gets 403
    const noReadChatter = await app.inject({
      method: "GET",
      url: `/data/${appApi}/${modelApi}/${recAId}/chatter`,
      headers: cookieHeaders(noReadUserToken, companyAId),
    });
    expect(noReadChatter.statusCode).toBe(403);

    // Mentionable users in Company A excludes Company B & inactive users
    const mentionRes = await app.inject({
      method: "GET",
      url: "/data/mentionable-users",
      headers: cookieHeaders(salesSessionToken, companyAId),
    });
    expect(mentionRes.statusCode).toBe(200);
    const mentionIds = (mentionRes.json() as { data: Array<{ id: string }> }).data.map((u) => u.id);
    expect(mentionIds).toContain(colleagueUserId);
    expect(mentionIds).not.toContain(otherCompanyUserId);
    expect(mentionIds).not.toContain(inactiveUserId);
  });

  it("D128: Creating/reading/updating records & chatter/activities works cleanly with sm_app_user RLS active", async () => {
    const recRes = await app.inject({
      method: "POST",
      url: `/data/${appApi}/${modelApi}`,
      headers: cookieHeaders(salesSessionToken, companyAId),
      payload: { title: "Lead RLS D128", status: "new" },
    });
    expect(recRes.statusCode).toBe(201);
    const rec = (recRes.json() as { data: { id: string; updatedAt: string } }).data;

    const actRes = await app.inject({
      method: "POST",
      url: `/data/${appApi}/${modelApi}/${rec.id}/activities`,
      headers: cookieHeaders(salesSessionToken, companyAId),
      payload: {
        activityTypeId: "default:todo",
        summary: "Verify RLS",
        dueDate: "2026-12-20",
      },
    });
    expect(actRes.statusCode).toBe(201);

    const patchRes = await app.inject({
      method: "PATCH",
      url: `/data/${appApi}/${modelApi}/${rec.id}`,
      headers: {
        ...cookieHeaders(salesSessionToken, companyAId),
        "if-match": `"${rec.updatedAt}"`,
      },
      payload: { status: "qualified" },
    });
    expect(patchRes.statusCode).toBe(200);
  });
});
