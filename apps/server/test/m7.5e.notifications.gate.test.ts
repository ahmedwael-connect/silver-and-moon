import type {
  JobDto,
  MarkAllReadResponse,
  MarkReadResponse,
  NotificationListResponse,
  ScriptDto,
  SendTestEmailResponse,
  SmtpStatusDto,
  UnreadCountResponse,
} from "@erp/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { ModelRuntimeCache } from "../src/data/runtime.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { JobWorker } from "../src/jobs/worker.js";
import { CaptureMailer, type Mailer } from "../src/notifications/mailer.js";
import { sendInAppNotification } from "../src/notifications/service.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const ADMIN_TOKEN = "test-only-dev-api-token-m75e-admin-01";
const USER_A_TOKEN = "test-only-dev-api-token-m75e-user-a-02";
const USER_B_TOKEN = "test-only-dev-api-token-m75e-user-b-03";
const USER_A_ID = "75e00001-1111-4111-8111-111111111111";
const USER_B_ID = "75e00002-2222-4222-8222-222222222222";
const SMTP_SECRET_PASS = "super-secret-smtp-password-never-expose";

describe("M7.5e Notifications: In-App Inbox & Transactional Outbox SMTP Email (T60-T67)", () => {
  let testDb: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;
  let runtimeCache: ModelRuntimeCache;
  let captureMailer: CaptureMailer;
  let worker: JobWorker;

  let appId = "";
  let companyId = "";
  let modelId = "";

  const appApiName = "m75e_crm";
  const modelApiName = "ticket";

  let afterCreateNotifyScriptId = "";
  let abortBeforeCreateScriptId = "";
  let fieldChangeNotifyScriptId = "";

  beforeAll(async () => {
    testDb = await createTestDatabase();
    db = createDb(testDb.connectionUri);
    runtimeCache = new ModelRuntimeCache();
    captureMailer = new CaptureMailer("Silver & Moon <noreply@localhost>");
    worker = new JobWorker(db, runtimeCache, {
      leaseTimeoutMs: 60_000,
      workerId: "test-notify-worker-1",
      mailer: captureMailer,
    });

    app = await buildApp({
      db,
      logLevel: "silent",
      enableDevAuth: true,
      devApiToken: ADMIN_TOKEN,
      devUsers: [
        { token: USER_A_TOKEN, id: USER_A_ID, roles: ["viewer"] },
        { token: USER_B_TOKEN, id: USER_B_ID, roles: ["viewer"] },
      ],
      jobWorkerEnabled: false,
      mailer: captureMailer,
      smtp: {
        host: "smtp.example.test",
        port: 587,
        secure: false,
        user: "mailer@example.test",
        pass: SMTP_SECRET_PASS,
        from: "Silver & Moon <noreply@example.test>",
      },
    });

    // Get default company
    const compRes = await app.inject({
      method: "GET",
      url: "/admin/companies",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(compRes.statusCode).toBe(200);
    const compBody = compRes.json<{ data: Array<{ id: string }> }>();
    companyId = compBody.data[0]?.id ?? "";

    // Create app
    const appRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { apiName: appApiName, label: "M7.5e CRM" },
    });
    expect(appRes.statusCode).toBe(201);
    appId = appRes.json<{ id: string }>().id;

    // Create shared model `ticket`
    const modelRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        apiName: modelApiName,
        label: "Ticket",
        scope: "shared",
        fields: [
          { apiName: "subject", label: "Subject", type: "text", required: true },
          { apiName: "notify_mode", label: "Notify Mode", type: "text", required: false },
        ],
      },
    });
    expect(modelRes.statusCode).toBe(201);
    modelId = modelRes.json<{ id: string }>().id;

    // Grant viewer full read/create on ticket
    const permRes = await app.inject({
      method: "PUT",
      url: `/meta/permissions`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        modelId,
        role: "viewer",
        canRead: true,
        canCreate: true,
        canUpdate: true,
        canDelete: false,
      },
    });
    expect(permRes.statusCode).toBe(200);

    // after_create script: sends in-app notification & enqueues email when notify_mode === "send"
    const s1 = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId,
        name: "ticket_after_create_notify",
        label: "Ticket After Create Notify",
        trigger: "after_create",
        enabled: true,
        sourceTs: `
          if (ctx.record && ctx.record.notify_mode === "send") {
            const count = notify.send({
              userId: "${USER_A_ID}",
              title: "New Ticket",
              body: "Subject: " + String(ctx.record.subject),
              variant: "success",
              linkPath: "/c/MAIN/apps/${appApiName}/${modelApiName}/" + String(ctx.record.id)
            });
            const emailJobId = notify.email({
              to: "alerts@example.test",
              subject: "Ticket Created: " + String(ctx.record.subject),
              text: "Ticket ID: " + String(ctx.record.id),
              dedupeKey: "ticket-email-" + String(ctx.record.id)
            });
            return { count, emailJobId };
          }
          if (ctx.record && ctx.record.notify_mode === "bad_link") {
            notify.send({
              userId: "${USER_A_ID}",
              title: "Bad Link",
              body: "Should fail",
              linkPath: "https://evil.example.com/phish"
            });
          }
          return { skipped: true };
        `,
      },
    });
    expect(s1.statusCode).toBe(201);
    afterCreateNotifyScriptId = s1.json<ScriptDto>().id;

    // before_create script: aborts when notify_mode === "abort"
    const s2 = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId,
        name: "ticket_before_create_abort",
        label: "Ticket Before Create Abort",
        trigger: "before_create",
        enabled: true,
        sourceTs: `
          if (ctx.record && ctx.record.notify_mode === "abort") {
            abort("Aborted after notify");
          }
        `,
      },
    });
    expect(s2.statusCode).toBe(201);
    abortBeforeCreateScriptId = s2.json<ScriptDto>().id;

    // field_change script: attempts notify.send (must be blocked by SCRIPT_READ_ONLY)
    const s3 = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId,
        name: "ticket_field_change_notify",
        label: "Ticket Field Change Notify",
        trigger: "field_change",
        watchFields: ["subject"],
        enabled: true,
        sourceTs: `
          notify.send({
            userId: "${USER_A_ID}",
            title: "Field Changed",
            body: "Should be blocked"
          });
        `,
      },
    });
    expect(s3.statusCode).toBe(201);
    fieldChangeNotifyScriptId = s3.json<ScriptDto>().id;

    // Keep unused references explicit for lint
    expect(companyId).toBeTruthy();
    expect(abortBeforeCreateScriptId).toBeTruthy();
    expect(fieldChangeNotifyScriptId).toBeTruthy();
  });

  afterAll(async () => {
    await app.close();
    await db.destroy();
    await testDb.stop();
  });

  it("T60: notify.send inside after_create commits atomically and before_create abort rolls back both record and notification", async () => {
    // 1. Atomic commit
    const createOk = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { subject: "Printer Offline", notify_mode: "send" },
    });
    expect(createOk.statusCode).toBe(201);
    const createdId = createOk.json<{ data: { id: string } }>().data.id;

    const listRes = await app.inject({
      method: "GET",
      url: "/me/notifications",
      headers: { authorization: `Bearer ${USER_A_TOKEN}` },
    });
    expect(listRes.statusCode).toBe(200);
    const body = listRes.json<NotificationListResponse>();
    expect(body.unreadCount).toBeGreaterThanOrEqual(1);
    const match = body.notifications.find((n) => n.body === "Subject: Printer Offline");
    expect(match).toBeDefined();
    expect(match?.variant).toBe("success");
    expect(match?.linkPath).toBe(`/c/MAIN/apps/${appApiName}/${modelApiName}/${createdId}`);
    expect(match?.readAt).toBeNull();

    // 2. Rollback when before_create aborts (even if a notification was inserted before abort)
    const countBefore = await db
      .selectFrom("_sys_notifications")
      .select((eb) => eb.fn.countAll<string>().as("cnt"))
      .executeTakeFirstOrThrow();

    // Temporarily update after_create vs before_create: test direct abort rollback via before_create script
    const beforeSendScript = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId,
        name: "ticket_before_create_send_then_abort",
        label: "Ticket Before Create Send Then Abort",
        trigger: "before_create",
        enabled: true,
        sourceTs: `
          if (ctx.record && ctx.record.notify_mode === "send_then_abort") {
            notify.send({
              userId: "${USER_A_ID}",
              title: "Rolled Back",
              body: "Should never commit"
            });
            abort("Rollback triggered");
          }
        `,
      },
    });
    expect(beforeSendScript.statusCode).toBe(201);

    const abortedRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { subject: "Aborted Ticket", notify_mode: "send_then_abort" },
    });
    expect(abortedRes.statusCode).toBe(400);

    const countAfter = await db
      .selectFrom("_sys_notifications")
      .select((eb) => eb.fn.countAll<string>().as("cnt"))
      .executeTakeFirstOrThrow();
    expect(Number(countAfter.cnt)).toBe(Number(countBefore.cnt));
  });

  it("T61: notify.send({ role }) fans out to active users in that role and excludes inactive users", async () => {
    const activeRes = await app.inject({
      method: "POST",
      url: "/admin/users",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        email: "support-active@example.test",
        displayName: "Active Support",
        password: "Password123456!",
        roles: ["support_agent"],
      },
    });
    expect(activeRes.statusCode).toBe(201);
    const activeSupport = activeRes.json<{ data: { id: string } }>().data;

    const inactiveRes = await app.inject({
      method: "POST",
      url: "/admin/users",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        email: "support-inactive@example.test",
        displayName: "Inactive Support",
        password: "Password123456!",
        roles: ["support_agent"],
      },
    });
    expect(inactiveRes.statusCode).toBe(201);
    const inactiveSupport = inactiveRes.json<{ data: { id: string } }>().data;

    const deactivateRes = await app.inject({
      method: "PATCH",
      url: `/admin/users/${inactiveSupport.id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { isActive: false },
    });
    expect(deactivateRes.statusCode).toBe(200);

    const roleScriptRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId,
        name: "ticket_role_fanout",
        label: "Ticket Role Fanout",
        trigger: "after_create",
        enabled: true,
        sourceTs: `
          if (ctx.record && ctx.record.notify_mode === "role_fanout") {
            return notify.send({
              role: "support_agent",
              title: "Support Queue",
              body: "New item: " + String(ctx.record.subject)
            });
          }
          return 0;
        `,
      },
    });
    expect(roleScriptRes.statusCode).toBe(201);

    const createRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { subject: "Escalation #99", notify_mode: "role_fanout" },
    });
    expect(createRes.statusCode).toBe(201);

    const activeNotifs = await db
      .selectFrom("_sys_notifications")
      .selectAll()
      .where("user_id", "=", activeSupport.id)
      .where("title", "=", "Support Queue")
      .execute();
    expect(activeNotifs).toHaveLength(1);
    expect(activeNotifs[0]?.body).toBe("New item: Escalation #99");

    const inactiveNotifs = await db
      .selectFrom("_sys_notifications")
      .selectAll()
      .where("user_id", "=", inactiveSupport.id)
      .where("title", "=", "Support Queue")
      .execute();
    expect(inactiveNotifs).toHaveLength(0);
  });

  it("T62: linkPath validation rejects external URLs, javascript: URIs, protocol-relative //, and backslash paths", async () => {
    const badPaths = [
      "https://evil.example.com/phish",
      "http://evil.example.com",
      "javascript:alert(1)",
      "//evil.example.com/path",
      "/\\evil.example.com",
    ];

    for (const badPath of badPaths) {
      await expect(
        sendInAppNotification(db, {
          userId: USER_A_ID,
          title: "Bad",
          body: "Link",
          linkPath: badPath,
        }),
      ).rejects.toMatchObject({ code: "INVALID_NOTIFICATION_LINK" });
    }

    // Trigger via after_create with bad_link
    const badRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { subject: "Bad Link Test", notify_mode: "bad_link" },
    });
    expect(badRes.statusCode).toBe(400);
    expect(badRes.json<{ error: { code: string } }>().error.code).toBe("INVALID_NOTIFICATION_LINK");
  });

  it("T63: /me/notifications enforces user isolation, unread count, markRead (404 on other user), and markAllRead", async () => {
    // Seed 2 notifications for USER_B and 1 for USER_A
    await db
      .insertInto("_sys_notifications")
      .values([
        { user_id: USER_B_ID, title: "B1", body: "Body B1", variant: "info" },
        { user_id: USER_B_ID, title: "B2", body: "Body B2", variant: "warning" },
        { user_id: USER_A_ID, title: "A1", body: "Body A1", variant: "info" },
      ])
      .execute();

    const unreadB = await app.inject({
      method: "GET",
      url: "/me/notifications/unread-count",
      headers: { authorization: `Bearer ${USER_B_TOKEN}` },
    });
    expect(unreadB.statusCode).toBe(200);
    expect(unreadB.json<UnreadCountResponse>().unreadCount).toBe(2);

    const listB = await app.inject({
      method: "GET",
      url: "/me/notifications",
      headers: { authorization: `Bearer ${USER_B_TOKEN}` },
    });
    expect(listB.statusCode).toBe(200);
    const listBBody = listB.json<NotificationListResponse>();
    expect(listBBody.notifications).toHaveLength(2);
    expect(listBBody.notifications.every((n) => n.userId === USER_B_ID)).toBe(true);

    // USER_A cannot mark USER_B's notification as read -> 404
    const bNotifId = listBBody.notifications[0]?.id ?? "";
    const crossRead = await app.inject({
      method: "POST",
      url: `/me/notifications/${bNotifId}/read`,
      headers: { authorization: `Bearer ${USER_A_TOKEN}` },
    });
    expect(crossRead.statusCode).toBe(404);
    expect(crossRead.json<{ error: { code: string } }>().error.code).toBe("NOTIFICATION_NOT_FOUND");

    // USER_B marks first notification read
    const markOne = await app.inject({
      method: "POST",
      url: `/me/notifications/${bNotifId}/read`,
      headers: { authorization: `Bearer ${USER_B_TOKEN}` },
    });
    expect(markOne.statusCode).toBe(200);
    expect(markOne.json<MarkReadResponse>().notification.readAt).not.toBeNull();

    const unreadBAfterOne = await app.inject({
      method: "GET",
      url: "/me/notifications/unread-count",
      headers: { authorization: `Bearer ${USER_B_TOKEN}` },
    });
    expect(unreadBAfterOne.json<UnreadCountResponse>().unreadCount).toBe(1);

    // USER_B marks all read
    const markAll = await app.inject({
      method: "POST",
      url: "/me/notifications/read-all",
      headers: { authorization: `Bearer ${USER_B_TOKEN}` },
    });
    expect(markAll.statusCode).toBe(200);
    expect(markAll.json<MarkAllReadResponse>().updatedCount).toBe(1);

    const unreadBAfterAll = await app.inject({
      method: "GET",
      url: "/me/notifications/unread-count",
      headers: { authorization: `Bearer ${USER_B_TOKEN}` },
    });
    expect(unreadBAfterAll.json<UnreadCountResponse>().unreadCount).toBe(0);
  });

  it("T64: notify.email enqueues transactional email job and JobWorker delivers via CaptureMailer or retries on failure", async () => {
    captureMailer.clear();
    const createRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { subject: "Email Outbox Test", notify_mode: "send" },
    });
    expect(createRes.statusCode).toBe(201);

    // Process pending email jobs (including any queued in earlier tests)
    const processedJobs: JobDto[] = [];
    let next = await worker.processNextJob();
    while (next !== null) {
      processedJobs.push(next);
      next = await worker.processNextJob();
    }
    expect(processedJobs.some((j) => j.kind === "email" && j.status === "completed")).toBe(true);
    expect(
      captureMailer.getCaptured().some((m) => m.subject === "Ticket Created: Email Outbox Test"),
    ).toBe(true);

    // Test retry on mailer failure
    const failingMailer: Mailer = {
      mode: "smtp",
      async send() {
        throw new Error("SMTP connection refused");
      },
    };
    const failingWorker = new JobWorker(db, runtimeCache, {
      workerId: "failing-email-worker",
      mailer: failingMailer,
    });
    const insertedJob = await db
      .insertInto("_sys_jobs")
      .values({
        kind: "email",
        app_id: "__system__",
        payload: JSON.stringify({
          to: "retry@example.test",
          subject: "Retry Test",
          text: "Hello",
        }) as unknown as Record<string, unknown>,
        status: "pending",
        attempts: 0,
        max_attempts: 2,
        run_at: new Date(Date.now() - 1000),
      })
      .returningAll()
      .executeTakeFirstOrThrow();

    const firstAttempt = await failingWorker.processNextJob();
    expect(firstAttempt?.id).toBe(insertedJob.id);
    expect(firstAttempt?.status).toBe("pending");
    expect(firstAttempt?.attempts).toBe(1);
    expect(firstAttempt?.lastError).toContain("SMTP connection refused");

    // Advance run_at to now and dead-letter on 2nd attempt
    await db
      .updateTable("_sys_jobs")
      .set({ run_at: new Date(Date.now() - 1000) })
      .where("id", "=", insertedJob.id)
      .execute();

    const secondAttempt: JobDto | null = await failingWorker.processNextJob();
    expect(secondAttempt?.id).toBe(insertedJob.id);
    expect(secondAttempt?.status).toBe("failed");
    expect(secondAttempt?.attempts).toBe(2);
  });

  it("T65: notify.send and notify.email are blocked in dryRun: true and read-only field_change hooks (SCRIPT_READ_ONLY)", async () => {
    // 1. Dry-run test on after_create script
    const dryRunRes = await app.inject({
      method: "POST",
      url: `/meta/scripts/${afterCreateNotifyScriptId}/test`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        record: { id: "00000000-0000-4000-8000-000000000001", subject: "Dry", notify_mode: "send" },
      },
    });
    expect(dryRunRes.statusCode).toBe(200);
    const dryBody = dryRunRes.json<{ status: string; errorCode?: string }>();
    expect(dryBody.status).toBe("error");
    expect(dryBody.errorCode).toBe("SCRIPT_READ_ONLY");

    // 2. field_change read-only hook
    const fieldChangeRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/field-change`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        field: "subject",
        values: { subject: "Changed", notify_mode: "send" },
      },
    });
    expect(fieldChangeRes.statusCode).toBe(400);
    expect(fieldChangeRes.json<{ error: { code: string } }>().error.code).toBe("SCRIPT_READ_ONLY");
  });

  it("T66: GET /admin/notifications/status never exposes SMTP_PASS and POST /admin/notifications/test-email requires admin", async () => {
    const statusRes = await app.inject({
      method: "GET",
      url: "/admin/notifications/status",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(statusRes.statusCode).toBe(200);
    const statusText = statusRes.body;
    expect(statusText).not.toContain(SMTP_SECRET_PASS);
    const statusBody = statusRes.json<SmtpStatusDto>();
    expect(statusBody.configured).toBe(true);
    expect(statusBody.host).toBe("smtp.example.test");
    expect(statusBody.port).toBe(587);
    expect(statusBody.secure).toBe(false);
    expect(statusBody.from).toBe("Silver & Moon <noreply@example.test>");

    // Non-admin receives 403 on status and test-email
    const nonAdminStatus = await app.inject({
      method: "GET",
      url: "/admin/notifications/status",
      headers: { authorization: `Bearer ${USER_A_TOKEN}` },
    });
    expect(nonAdminStatus.statusCode).toBe(403);

    const nonAdminTestEmail = await app.inject({
      method: "POST",
      url: "/admin/notifications/test-email",
      headers: { authorization: `Bearer ${USER_A_TOKEN}` },
      payload: { to: "someone@example.test" },
    });
    expect(nonAdminTestEmail.statusCode).toBe(403);

    // Admin sends test email
    captureMailer.clear();
    const adminTestEmail = await app.inject({
      method: "POST",
      url: "/admin/notifications/test-email",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        to: "owner@example.test",
        subject: "SMTP Check",
        text: "Testing 123",
      },
    });
    expect(adminTestEmail.statusCode).toBe(200);
    const emailBody = adminTestEmail.json<SendTestEmailResponse>();
    expect(emailBody.delivered).toBe(true);
    expect(emailBody.mode).toBe("capture");
    expect(emailBody.jobId).toBeTruthy();
    expect(captureMailer.getCaptured()).toHaveLength(1);
    expect(captureMailer.getCaptured()[0]?.to).toBe("owner@example.test");
  });

  it("T67: GET /meta/scripts/types includes declare const notify ambient typing", async () => {
    const typesRes = await app.inject({
      method: "GET",
      url: `/meta/scripts/types?appId=${appId}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(typesRes.statusCode).toBe(200);
    const dts = typesRes.body;
    expect(dts).toContain("declare const notify:");
    expect(dts).toContain("send(input:");
    expect(dts).toContain("email(input:");
  });
});
