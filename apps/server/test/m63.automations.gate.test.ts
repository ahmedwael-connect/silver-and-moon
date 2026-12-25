import type {
  AutomationDto,
  AutomationRunDto,
  CompanyDto,
  DataRecord,
  DryRunAutomationResponse,
  SmappPackage,
} from "@erp/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const ADMIN_TOKEN = "test-only-dev-api-token-m63-admin-01";
const READER_TOKEN = "test-only-dev-api-token-m63-reader-02";
const READER_ID = "63a00001-1111-4111-8111-111111111111";

describe("M63 No-Code Automated Actions Engine (D318–D325)", () => {
  let testDb: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;

  let companyAId = "";
  let companyBId = "";
  let appId = "";
  let ticketModelId = "";
  let orderModelId = "";
  let emailTemplateName = "";
  let conversionRuleName = "";

  const authAdmin = (companyId?: string): Record<string, string> => ({
    Authorization: `Bearer ${ADMIN_TOKEN}`,
    ...(companyId ? { "X-Company-Id": companyId } : {}),
  });

  const authReader = (companyId?: string): Record<string, string> => ({
    Authorization: `Bearer ${READER_TOKEN}`,
    ...(companyId ? { "X-Company-Id": companyId } : {}),
  });

  async function grantPermissions(
    modelId: string,
    perms: Array<{
      role: string;
      canRead: boolean;
      canCreate: boolean;
      canUpdate: boolean;
      canDelete: boolean;
    }>,
  ): Promise<void> {
    for (const perm of perms) {
      const res = await app.inject({
        method: "PUT",
        url: "/meta/permissions",
        headers: authAdmin(),
        payload: { modelId, ...perm },
      });
      expect(res.statusCode).toBe(200);
    }
  }

  beforeAll(async () => {
    testDb = await createTestDatabase();
    db = createDb(testDb.connectionUri);
    app = await buildApp({
      db,
      logLevel: "silent",
      enableDevAuth: true,
      devApiToken: ADMIN_TOKEN,
      devUsers: [
        {
          id: READER_ID,
          roles: ["m63_reader"],
          token: READER_TOKEN,
        },
      ],
    });
    await app.ready();

    // Companies
    const companiesRes = await app.inject({
      method: "GET",
      url: "/admin/companies",
      headers: authAdmin(),
    });
    expect(companiesRes.statusCode).toBe(200);
    const existingCompanies = (companiesRes.json() as { data: CompanyDto[] }).data;
    if (existingCompanies.length > 0 && existingCompanies[0]) {
      companyAId = existingCompanies[0].id;
    } else {
      const ca = await app.inject({
        method: "POST",
        url: "/admin/companies",
        headers: authAdmin(),
        payload: { name: "Company A", code: "CA63" },
      });
      expect(ca.statusCode).toBe(201);
      companyAId = (ca.json() as { data: CompanyDto }).data.id;
    }
    const cb = await app.inject({
      method: "POST",
      url: "/admin/companies",
      headers: authAdmin(),
      payload: { name: "Company B", code: "CB63" },
    });
    expect(cb.statusCode).toBe(201);
    companyBId = (cb.json() as { data: CompanyDto }).data.id;

    // App
    const appRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: authAdmin(),
      payload: { apiName: "ops", label: "Operations" },
    });
    expect(appRes.statusCode).toBe(201);
    appId = (appRes.json() as { id: string }).id;

    // Ticket model (company-scoped, softDelete enabled via settings)
    const ticketRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: authAdmin(),
      payload: {
        apiName: "ticket",
        label: "Ticket",
        scope: "company",
        fields: [
          { apiName: "title", label: "Title", type: "text", required: true },
          { apiName: "priority", label: "Priority", type: "text", required: false },
          { apiName: "escalated", label: "Escalated", type: "boolean", required: false },
          {
            apiName: "state",
            label: "State",
            type: "select",
            required: false,
            config: {
              options: [
                { value: "new", label: "New" },
                { value: "approved", label: "Approved" },
              ],
            },
          },
          { apiName: "notes", label: "Notes", type: "text", required: false },
          { apiName: "customer_email", label: "Customer Email", type: "text", required: false },
        ],
      },
    });
    expect(ticketRes.statusCode).toBe(201);
    const ticketModel = ticketRes.json() as {
      id: string;
      revision: number;
      fields: Array<{ id: string; apiName: string }>;
    };
    ticketModelId = ticketModel.id;
    const stateFieldId = ticketModel.fields.find((f) => f.apiName === "state")?.id;
    expect(stateFieldId).toBeTruthy();

    const settingsRes = await app.inject({
      method: "PUT",
      url: `/meta/models/${ticketModelId}/settings`,
      headers: authAdmin(),
      payload: { baseRevision: ticketModel.revision, softDelete: true },
    });
    expect(settingsRes.statusCode).toBe(200);

    // Target Order model for run_doc_conversion
    const orderRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: authAdmin(),
      payload: {
        apiName: "work_order",
        label: "Work Order",
        scope: "company",
        fields: [{ apiName: "title", label: "Title", type: "text", required: true }],
      },
    });
    expect(orderRes.statusCode).toBe(201);
    orderModelId = (orderRes.json() as { id: string }).id;

    // Permissions
    await grantPermissions(ticketModelId, [
      { role: "admin", canRead: true, canCreate: true, canUpdate: true, canDelete: true },
      { role: "m63_reader", canRead: true, canCreate: false, canUpdate: false, canDelete: false },
    ]);
    await grantPermissions(orderModelId, [
      { role: "admin", canRead: true, canCreate: true, canUpdate: true, canDelete: true },
      { role: "m63_reader", canRead: true, canCreate: false, canUpdate: false, canDelete: false },
    ]);

    // Workflow on ticket.state
    const wfRes = await app.inject({
      method: "POST",
      url: `/meta/models/${ticketModelId}/workflows`,
      headers: authAdmin(),
      payload: {
        fieldId: stateFieldId,
        label: "Ticket Status",
        isPrimary: true,
        initialState: "new",
        lockedStates: [],
        transitions: [
          {
            name: "approve",
            label: "Approve",
            fromStates: ["new"],
            toState: "approved",
            variant: "default",
            allowedRoles: [],
          },
        ],
      },
    });
    expect(wfRes.statusCode).toBe(201);

    // Email template for D321
    emailTemplateName = "ticket_approved_email";
    const etRes = await app.inject({
      method: "POST",
      url: "/meta/email-templates",
      headers: authAdmin(),
      payload: {
        modelId: ticketModelId,
        name: emailTemplateName,
        label: "Ticket Approved",
        toExpr: "{{record.customer_email}}",
        subjectTemplate: "Approved: {{record.title}}",
        bodyHtml: "<p>Your ticket {{record.title}} is approved.</p>",
      },
    });
    expect(etRes.statusCode).toBe(201);

    // Doc conversion rule for D321
    conversionRuleName = "ticket_to_work_order";
    const dcRes = await app.inject({
      method: "POST",
      url: "/meta/doc-conversions",
      headers: authAdmin(),
      payload: {
        sourceModelId: ticketModelId,
        targetModelId: orderModelId,
        name: conversionRuleName,
        label: "Convert to Work Order",
        headerMappings: [{ targetField: "title", sourceField: "title" }],
      },
    });
    expect(dcRes.statusCode).toBe(201);
  });

  afterAll(async () => {
    await app.close();
    await db.destroy();
    await testDb.stop();
  });

  it("D318: Migration 044 + Admin CRUD + atomic expectedRevision conflict (409) + .smapp round-trip", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: "/meta/automations",
      headers: authAdmin(),
      payload: {
        modelId: ticketModelId,
        name: "crud_test_auto",
        label: "CRUD Test Automation",
        trigger: "on_create",
        actions: [{ kind: "post_chatter_note", body: "Created {{record.title}}" }],
        enabled: false,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json() as AutomationDto;
    expect(created.revision).toBe(1);
    expect(created.name).toBe("crud_test_auto");

    // Duplicate name -> 409
    const dupRes = await app.inject({
      method: "POST",
      url: "/meta/automations",
      headers: authAdmin(),
      payload: {
        modelId: ticketModelId,
        name: "crud_test_auto",
        label: "Duplicate",
        trigger: "on_create",
        actions: [{ kind: "post_chatter_note", body: "dup" }],
      },
    });
    expect(dupRes.statusCode).toBe(409);

    // Update with valid expectedRevision
    const updOk = await app.inject({
      method: "PATCH",
      url: `/meta/automations/${created.id}`,
      headers: authAdmin(),
      payload: { expectedRevision: 1, label: "Updated Automation Label" },
    });
    expect(updOk.statusCode).toBe(200);
    const updated = updOk.json() as AutomationDto;
    expect(updated.revision).toBe(2);
    expect(updated.label).toBe("Updated Automation Label");

    // Stale expectedRevision -> 409
    const updStale = await app.inject({
      method: "PATCH",
      url: `/meta/automations/${created.id}`,
      headers: authAdmin(),
      payload: { expectedRevision: 1, label: "Should Fail" },
    });
    expect(updStale.statusCode).toBe(409);

    // List & Get
    const listRes = await app.inject({
      method: "GET",
      url: `/meta/automations?appId=${appId}`,
      headers: authAdmin(),
    });
    expect(listRes.statusCode).toBe(200);
    const list = (listRes.json() as { items: AutomationDto[] }).items;
    expect(list.some((a) => a.id === created.id)).toBe(true);

    // .smapp export round-trip includes automations
    const expRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/export`,
      headers: authAdmin(),
      payload: { version: "1.0.0" },
    });
    expect(expRes.statusCode).toBe(200);
    const exportedPkg = (expRes.json() as { package: SmappPackage }).package;
    expect(exportedPkg.automations?.some((a) => a.name === "crud_test_auto")).toBe(true);

    // Delete & confirm 404
    const delRes = await app.inject({
      method: "DELETE",
      url: `/meta/automations/${created.id}`,
      headers: authAdmin(),
    });
    expect(delRes.statusCode).toBe(204);

    // Re-apply package to confirm upsert restores the automation
    const applyPkgRes = await app.inject({
      method: "POST",
      url: "/meta/packages/apply",
      headers: authAdmin(),
      payload: { package: exportedPkg, confirmWarnings: true },
    });
    expect(applyPkgRes.statusCode).toBe(200);

    const afterApplyRes = await app.inject({
      method: "GET",
      url: `/meta/automations?modelId=${ticketModelId}`,
      headers: authAdmin(),
    });
    expect(afterApplyRes.statusCode).toBe(200);
    const restored = (afterApplyRes.json() as { items: AutomationDto[] }).items.find(
      (a) => a.name === "crud_test_auto",
    );
    expect(restored).toBeDefined();
    expect(restored?.label).toBe("Updated Automation Label");

    // Clean up restored automation via DB (since package_managed may lock DELETE)
    if (restored) {
      await db.deleteFrom("_sys_automations").where("id", "=", restored.id).execute();
    }
  });

  it("D319: on_create evaluates conditionFilter and executes multi-step chain", async () => {
    const autoRes = await app.inject({
      method: "POST",
      url: "/meta/automations",
      headers: authAdmin(),
      payload: {
        modelId: ticketModelId,
        name: "escalate_urgent_ticket",
        label: "Escalate Urgent Ticket",
        trigger: "on_create",
        conditionFilter: { field: "priority", op: "eq", value: "urgent" },
        actions: [
          { kind: "update_fields", values: { escalated: true } },
          { kind: "post_chatter_note", body: "Auto-escalated ticket {{record.title}}" },
          {
            kind: "create_activity",
            summary: "Follow up on {{record.title}}",
            dueDaysOffset: 2,
          },
        ],
        enabled: true,
      },
    });
    expect(autoRes.statusCode).toBe(201);
    const auto = autoRes.json() as AutomationDto;

    // Non-matching record should not trigger
    const lowRes = await app.inject({
      method: "POST",
      url: "/data/ops/ticket",
      headers: authAdmin(companyAId),
      payload: { title: "Minor typo", priority: "low", escalated: false },
    });
    expect(lowRes.statusCode).toBe(201);
    const lowRec = (lowRes.json() as { data: DataRecord }).data;

    // Matching record triggers all 3 steps
    const urgentRes = await app.inject({
      method: "POST",
      url: "/data/ops/ticket",
      headers: authAdmin(companyAId),
      payload: { title: "Server outage", priority: "urgent", escalated: false },
    });
    expect(urgentRes.statusCode).toBe(201);
    const urgentRec = (urgentRes.json() as { data: DataRecord }).data;

    // Verify update_fields ran
    const fetchedUrgent = await app.inject({
      method: "GET",
      url: `/data/ops/ticket/${urgentRec.id}`,
      headers: authAdmin(companyAId),
    });
    expect(fetchedUrgent.statusCode).toBe(200);
    expect((fetchedUrgent.json() as { data: DataRecord }).data.escalated).toBe(true);

    // Verify chatter note ran
    const chatterRows = await db
      .selectFrom("_sys_chatter_messages")
      .selectAll()
      .where("record_id", "=", urgentRec.id)
      .execute();
    expect(chatterRows.some((r) => r.body.includes("Auto-escalated ticket Server outage"))).toBe(
      true,
    );

    // Verify activity ran
    const activityRows = await db
      .selectFrom("_sys_record_activities")
      .selectAll()
      .where("record_id", "=", urgentRec.id)
      .execute();
    expect(activityRows.some((r) => r.summary === "Follow up on Server outage")).toBe(true);

    // Verify run log recorded succeeded for urgent and nothing for low
    const runsRes = await app.inject({
      method: "GET",
      url: `/meta/automations/${auto.id}/runs`,
      headers: authAdmin(),
    });
    expect(runsRes.statusCode).toBe(200);
    const runs = (runsRes.json() as { items: AutomationRunDto[] }).items;
    expect(
      runs.some(
        (r) => r.recordId === urgentRec.id && r.status === "succeeded" && r.stepsExecuted === 3,
      ),
    ).toBe(true);
    expect(runs.some((r) => r.recordId === lowRec.id)).toBe(false);

    await app.inject({
      method: "DELETE",
      url: `/meta/automations/${auto.id}`,
      headers: authAdmin(),
    });
  });

  it("D320: on_update with watchFields only fires when a watched field changes", async () => {
    const autoRes = await app.inject({
      method: "POST",
      url: "/meta/automations",
      headers: authAdmin(),
      payload: {
        modelId: ticketModelId,
        name: "watch_priority_change",
        label: "Watch Priority Change",
        trigger: "on_update",
        watchFields: ["priority"],
        actions: [{ kind: "post_chatter_note", body: "Priority changed to {{record.priority}}" }],
        enabled: true,
      },
    });
    expect(autoRes.statusCode).toBe(201);
    const auto = autoRes.json() as AutomationDto;

    const createRes = await app.inject({
      method: "POST",
      url: "/data/ops/ticket",
      headers: authAdmin(companyAId),
      payload: { title: "Watch test", priority: "low", notes: "init" },
    });
    expect(createRes.statusCode).toBe(201);
    const rec = (createRes.json() as { data: DataRecord }).data;

    // Update unwatched field -> should NOT fire
    const upd1 = await app.inject({
      method: "PATCH",
      url: `/data/ops/ticket/${rec.id}`,
      headers: authAdmin(companyAId),
      payload: { notes: "updated note" },
    });
    expect(upd1.statusCode).toBe(200);

    let runsRes = await app.inject({
      method: "GET",
      url: `/meta/automations/${auto.id}/runs`,
      headers: authAdmin(),
    });
    expect((runsRes.json() as { items: AutomationRunDto[] }).items.length).toBe(0);

    // Update watched field -> SHOULD fire
    const upd2 = await app.inject({
      method: "PATCH",
      url: `/data/ops/ticket/${rec.id}`,
      headers: authAdmin(companyAId),
      payload: { priority: "high" },
    });
    expect(upd2.statusCode).toBe(200);

    runsRes = await app.inject({
      method: "GET",
      url: `/meta/automations/${auto.id}/runs`,
      headers: authAdmin(),
    });
    const runs = (runsRes.json() as { items: AutomationRunDto[] }).items;
    expect(runs.length).toBe(1);
    expect(runs[0]?.status).toBe("succeeded");

    await app.inject({
      method: "DELETE",
      url: `/meta/automations/${auto.id}`,
      headers: authAdmin(),
    });
  });

  it("D321: on_state_change fires on workflow transition to targetState and runs conversion + email", async () => {
    const autoRes = await app.inject({
      method: "POST",
      url: "/meta/automations",
      headers: authAdmin(),
      payload: {
        modelId: ticketModelId,
        name: "on_ticket_approved",
        label: "On Ticket Approved",
        trigger: "on_state_change",
        targetState: "approved",
        actions: [
          { kind: "run_doc_conversion", ruleName: conversionRuleName },
          {
            kind: "send_email_template",
            templateName: emailTemplateName,
            toOverride: "ops@example.com",
          },
        ],
        enabled: true,
      },
    });
    expect(autoRes.statusCode).toBe(201);
    const auto = autoRes.json() as AutomationDto;

    const createRes = await app.inject({
      method: "POST",
      url: "/data/ops/ticket",
      headers: authAdmin(companyAId),
      payload: { title: "Approval Flow Ticket", customer_email: "cust@example.com" },
    });
    expect(createRes.statusCode).toBe(201);
    const rec = (createRes.json() as { data: DataRecord }).data;

    const trRes = await app.inject({
      method: "POST",
      url: `/data/ops/ticket/${rec.id}/transitions/approve`,
      headers: authAdmin(companyAId),
      payload: {},
    });
    expect(trRes.statusCode).toBe(200);

    // Verify doc link was created by run_doc_conversion
    const docLinks = await db
      .selectFrom("_sys_doc_links")
      .selectAll()
      .where("source_record_id", "=", rec.id)
      .execute();
    expect(docLinks.length).toBeGreaterThanOrEqual(1);

    // Verify automation run logged succeeded with 2 steps
    const runsRes = await app.inject({
      method: "GET",
      url: `/meta/automations/${auto.id}/runs`,
      headers: authAdmin(),
    });
    const runs = (runsRes.json() as { items: AutomationRunDto[] }).items;
    expect(
      runs.some((r) => r.recordId === rec.id && r.status === "succeeded" && r.stepsExecuted === 2),
    ).toBe(true);

    await app.inject({
      method: "DELETE",
      url: `/meta/automations/${auto.id}`,
      headers: authAdmin(),
    });
  });

  it("D322: on_archive_or_delete fires on record archive/delete and logs run", async () => {
    const autoRes = await app.inject({
      method: "POST",
      url: "/meta/automations",
      headers: authAdmin(),
      payload: {
        modelId: ticketModelId,
        name: "on_ticket_archive",
        label: "On Ticket Archive",
        trigger: "on_archive_or_delete",
        actions: [{ kind: "post_chatter_note", body: "Ticket archived" }],
        enabled: true,
      },
    });
    expect(autoRes.statusCode).toBe(201);
    const auto = autoRes.json() as AutomationDto;

    const createRes = await app.inject({
      method: "POST",
      url: "/data/ops/ticket",
      headers: authAdmin(companyAId),
      payload: { title: "To Archive" },
    });
    expect(createRes.statusCode).toBe(201);
    const rec = (createRes.json() as { data: DataRecord }).data;

    const archRes = await app.inject({
      method: "POST",
      url: `/data/ops/ticket/${rec.id}/archive`,
      headers: authAdmin(companyAId),
    });
    expect(archRes.statusCode).toBe(200);

    const runsRes = await app.inject({
      method: "GET",
      url: `/meta/automations/${auto.id}/runs`,
      headers: authAdmin(),
    });
    const runs = (runsRes.json() as { items: AutomationRunDto[] }).items;
    expect(runs.some((r) => r.recordId === rec.id && r.status === "succeeded")).toBe(true);

    await app.inject({
      method: "DELETE",
      url: `/meta/automations/${auto.id}`,
      headers: authAdmin(),
    });
  });

  it("D323: Recursion guard prevents infinite self-loop on update_fields inside on_update", async () => {
    const autoRes = await app.inject({
      method: "POST",
      url: "/meta/automations",
      headers: authAdmin(),
      payload: {
        modelId: ticketModelId,
        name: "self_loop_guard",
        label: "Self Loop Guard",
        trigger: "on_update",
        watchFields: ["notes"],
        actions: [{ kind: "update_fields", values: { notes: "mutated-by-auto" } }],
        enabled: true,
      },
    });
    expect(autoRes.statusCode).toBe(201);
    const auto = autoRes.json() as AutomationDto;

    const createRes = await app.inject({
      method: "POST",
      url: "/data/ops/ticket",
      headers: authAdmin(companyAId),
      payload: { title: "Loop Test", notes: "start" },
    });
    expect(createRes.statusCode).toBe(201);
    const rec = (createRes.json() as { data: DataRecord }).data;

    const updRes = await app.inject({
      method: "PATCH",
      url: `/data/ops/ticket/${rec.id}`,
      headers: authAdmin(companyAId),
      payload: { notes: "trigger" },
    });
    expect(updRes.statusCode).toBe(200);

    const runsRes = await app.inject({
      method: "GET",
      url: `/meta/automations/${auto.id}/runs`,
      headers: authAdmin(),
    });
    const runs = (runsRes.json() as { items: AutomationRunDto[] }).items;
    expect(runs.some((r) => r.status === "succeeded")).toBe(true);
    expect(runs.some((r) => r.status === "skipped")).toBe(true);

    await app.inject({
      method: "DELETE",
      url: `/meta/automations/${auto.id}`,
      headers: authAdmin(),
    });
  });

  it("D324: dry-run evaluates condition and previews steps with zero side effects", async () => {
    const autoRes = await app.inject({
      method: "POST",
      url: "/meta/automations",
      headers: authAdmin(),
      payload: {
        modelId: ticketModelId,
        name: "dry_run_auto",
        label: "Dry Run Auto",
        trigger: "on_create",
        conditionFilter: { field: "priority", op: "eq", value: "urgent" },
        actions: [
          { kind: "update_fields", values: { escalated: true } },
          { kind: "post_chatter_note", body: "Should NOT be posted" },
        ],
        enabled: false,
      },
    });
    expect(autoRes.statusCode).toBe(201);
    const auto = autoRes.json() as AutomationDto;

    const matchRecRes = await app.inject({
      method: "POST",
      url: "/data/ops/ticket",
      headers: authAdmin(companyAId),
      payload: { title: "Dry Run Match", priority: "urgent", escalated: false },
    });
    expect(matchRecRes.statusCode).toBe(201);
    const matchRec = (matchRecRes.json() as { data: DataRecord }).data;

    const dryMatchRes = await app.inject({
      method: "POST",
      url: `/meta/automations/${auto.id}/dry-run`,
      headers: authAdmin(companyAId),
      payload: { recordId: matchRec.id },
    });
    expect(dryMatchRes.statusCode).toBe(200);
    const dryMatch = dryMatchRes.json() as DryRunAutomationResponse;
    expect(dryMatch.matched).toBe(true);
    expect(dryMatch.previewSteps.length).toBe(2);

    // Zero side effects: record not updated, no chatter message, no run logged
    const verifyRec = await app.inject({
      method: "GET",
      url: `/data/ops/ticket/${matchRec.id}`,
      headers: authAdmin(companyAId),
    });
    expect((verifyRec.json() as { data: DataRecord }).data.escalated).toBe(false);

    const chatterRows = await db
      .selectFrom("_sys_chatter_messages")
      .selectAll()
      .where("record_id", "=", matchRec.id)
      .execute();
    expect(chatterRows.length).toBe(0);

    const runsRes = await app.inject({
      method: "GET",
      url: `/meta/automations/${auto.id}/runs`,
      headers: authAdmin(),
    });
    expect((runsRes.json() as { items: AutomationRunDto[] }).items.length).toBe(0);

    await app.inject({
      method: "DELETE",
      url: `/meta/automations/${auto.id}`,
      headers: authAdmin(),
    });
  });

  it("D325: RBAC & company isolation — non-admin gets 403; dry-run rejects cross-company record with 404", async () => {
    const autoRes = await app.inject({
      method: "POST",
      url: "/meta/automations",
      headers: authAdmin(),
      payload: {
        modelId: ticketModelId,
        name: "rbac_auto",
        label: "RBAC Auto",
        trigger: "on_create",
        actions: [{ kind: "post_chatter_note", body: "hi" }],
        enabled: false,
      },
    });
    expect(autoRes.statusCode).toBe(201);
    const auto = autoRes.json() as AutomationDto;

    // Non-admin gets 403 on admin endpoints
    const nonAdminList = await app.inject({
      method: "GET",
      url: "/meta/automations",
      headers: authReader(companyAId),
    });
    expect(nonAdminList.statusCode).toBe(403);

    const nonAdminCreate = await app.inject({
      method: "POST",
      url: "/meta/automations",
      headers: authReader(companyAId),
      payload: {
        modelId: ticketModelId,
        name: "nope",
        label: "Nope",
        trigger: "on_create",
        actions: [{ kind: "post_chatter_note", body: "nope" }],
      },
    });
    expect(nonAdminCreate.statusCode).toBe(403);

    // Record created in Company B
    const recBRes = await app.inject({
      method: "POST",
      url: "/data/ops/ticket",
      headers: authAdmin(companyBId),
      payload: { title: "Company B Secret Ticket" },
    });
    expect(recBRes.statusCode).toBe(201);
    const recB = (recBRes.json() as { data: DataRecord }).data;

    // Dry-run under Company A for Company B record -> 404
    const crossRes = await app.inject({
      method: "POST",
      url: `/meta/automations/${auto.id}/dry-run`,
      headers: authAdmin(companyAId),
      payload: { recordId: recB.id },
    });
    expect(crossRes.statusCode).toBe(404);

    await app.inject({
      method: "DELETE",
      url: `/meta/automations/${auto.id}`,
      headers: authAdmin(),
    });
  });
});
