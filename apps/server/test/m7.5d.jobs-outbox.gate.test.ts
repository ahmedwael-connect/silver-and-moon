import {
  getNextCronRun,
  validateCronExpression,
  type JobDto,
  type JobListResponse,
  type ScheduledJobDto,
  type ScheduledJobListResponse,
  type ScriptDto,
} from "@erp/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { ModelRuntimeCache } from "../src/data/runtime.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { JobWorker } from "../src/jobs/worker.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const ADMIN_TOKEN = "test-only-dev-api-token-m75d-admin-01";
const READER_TOKEN = "test-only-dev-api-token-m75d-reader-02";
const READER_USER_ID = "75d00001-1111-4111-8111-111111111111";

describe("M7.5d Transactional Outbox, Background Jobs & Scheduled Scripts (T50-T59)", () => {
  let testDb: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;
  let runtimeCache: ModelRuntimeCache;
  let worker: JobWorker;

  let appId = "";
  let companyId = "";
  let modelId = "";

  const appApiName = "m75d_erp";
  const modelApiName = "invoice";

  let workerTargetScriptId = "";
  let scheduledScriptId = "";
  let failingScriptId = "";
  let afterCreateScriptId = "";
  let abortBeforeCreateScriptId = "";
  let fieldChangeScriptId = "";

  beforeAll(async () => {
    testDb = await createTestDatabase();
    db = createDb(testDb.connectionUri);
    runtimeCache = new ModelRuntimeCache();
    worker = new JobWorker(db, runtimeCache, {
      leaseTimeoutMs: 60_000,
      workerId: "test-worker-1",
    });

    app = await buildApp({
      db,
      logLevel: "silent",
      enableDevAuth: true,
      devApiToken: ADMIN_TOKEN,
      devUsers: [{ token: READER_TOKEN, id: READER_USER_ID, roles: ["viewer"] }],
      jobWorkerEnabled: false,
    });

    const companiesRes = await app.inject({
      method: "GET",
      url: "/admin/companies",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(companiesRes.statusCode).toBe(200);
    const companies = (companiesRes.json() as { data: Array<{ id: string; code: string }> }).data;
    companyId = companies.find((c) => c.code === "MAIN")?.id ?? "";
    expect(companyId).not.toBe("");

    await db
      .insertInto("_sys_users")
      .values({
        id: READER_USER_ID,
        email: "reader-m75d@example.com",
        password_hash: "not-used",
        display_name: "M7.5d Reader",
        is_active: true,
      })
      .execute();
    await db
      .insertInto("_sys_user_roles")
      .values({ user_id: READER_USER_ID, role: "viewer" })
      .execute();
    await db
      .insertInto("_sys_user_companies")
      .values({ user_id: READER_USER_ID, company_id: companyId, is_default: true })
      .execute();

    // Create App + Model
    const appRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { apiName: appApiName, label: "M7.5d ERP" },
    });
    expect(appRes.statusCode).toBe(201);
    appId = (appRes.json() as { id: string }).id;

    const modelRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        apiName: modelApiName,
        label: "Invoice",
        scope: "company",
        fields: [
          { apiName: "code", label: "Code", type: "text", required: true },
          { apiName: "status", label: "Status", type: "text", required: false },
          { apiName: "note", label: "Note", type: "text", required: false },
        ],
      },
    });
    expect(modelRes.statusCode).toBe(201);
    modelId = (modelRes.json() as { id: string }).id;

    // Create sequence for worker script SDK check (T54)
    const seqRes = await app.inject({
      method: "POST",
      url: "/meta/sequences",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        name: "job_ref",
        label: "Job Ref",
        prefix: "JOB-",
        padding: 4,
      },
    });
    expect(seqRes.statusCode).toBe(201);

    // Helper to create scripts
    const createScript = async (input: {
      name: string;
      label: string;
      trigger: string;
      modelId?: string;
      watchFields?: string[];
      sourceTs: string;
    }): Promise<string> => {
      const res = await app.inject({
        method: "POST",
        url: "/meta/scripts",
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
        payload: {
          appId,
          ...(input.modelId ? { modelId: input.modelId } : {}),
          ...(input.watchFields ? { watchFields: input.watchFields } : {}),
          name: input.name,
          label: input.label,
          trigger: input.trigger,
          sourceTs: input.sourceTs,
          enabled: true,
        },
      });
      expect(res.statusCode).toBe(201);
      return (res.json() as ScriptDto).id;
    };

    workerTargetScriptId = await createScript({
      name: "process_invoice_job",
      label: "Process Invoice Job",
      trigger: "scheduled",
      sourceTs: `
        const ref = seq.next("job_ref");
        log.info("Processing job", ctx.payload);
        const recId = ctx.payload && typeof ctx.payload.recordId === "string" ? ctx.payload.recordId : null;
        if (recId) {
          db.update("${appApiName}", "${modelApiName}", recId, { status: "processed", note: ref });
        }
        return { ok: true, ref: ref };
      `,
    });

    scheduledScriptId = await createScript({
      name: "nightly_cleanup",
      label: "Nightly Cleanup",
      trigger: "scheduled",
      sourceTs: `
        log.info("Nightly cleanup ran", ctx.payload);
        return { cleaned: true };
      `,
    });

    failingScriptId = await createScript({
      name: "always_fail_job",
      label: "Always Fail Job",
      trigger: "scheduled",
      sourceTs: `
        abort("JOB_BOOM", "Simulated job failure");
      `,
    });

    afterCreateScriptId = await createScript({
      name: "enqueue_on_create",
      label: "Enqueue on Create",
      trigger: "after_create",
      modelId,
      sourceTs: `
        const dedupe = ctx.record && typeof ctx.record.note === "string" && ctx.record.note.startsWith("dedupe:")
          ? ctx.record.note
          : undefined;
        const jobId = jobs.enqueue("process_invoice_job", { recordId: ctx.record.id }, dedupe ? { dedupeKey: dedupe } : undefined);
        return { jobId };
      `,
    });

    fieldChangeScriptId = await createScript({
      name: "readonly_field_change",
      label: "Readonly Field Change",
      trigger: "field_change",
      modelId,
      watchFields: ["code"],
      sourceTs: `
        jobs.enqueue("process_invoice_job", { fromFieldChange: true });
      `,
    });
  });

  afterAll(async () => {
    await app.close();
    await db.destroy();
    await testDb.stop();
  });

  it("T50: Pure 5-field UTC cron parser handles ranges, steps, lists, dow, and leap/month boundaries", () => {
    expect(validateCronExpression("*/15 9-17 * * 1-5")).toEqual({ ok: true });
    expect(validateCronExpression("0,30 0 1,15 */2 *")).toEqual({ ok: true });
    expect(validateCronExpression("0 0 29 2 *")).toEqual({ ok: true });

    expect(validateCronExpression("* * *").ok).toBe(false);
    expect(validateCronExpression("60 * * * *").ok).toBe(false);
    expect(validateCronExpression("0 0 * * 7").ok).toBe(false);
    expect(validateCronExpression("0 0 * 13 *").ok).toBe(false);
    expect(validateCronExpression("0 */0 * * *").ok).toBe(false);

    // Every 15 minutes
    const next15 = getNextCronRun("*/15 * * * *", new Date("2026-03-10T10:05:30.000Z"));
    expect(next15.toISOString()).toBe("2026-03-10T10:15:00.000Z");

    // Exact minute match must advance to next occurrence strictly after
    const nextExact = getNextCronRun("15 10 * * *", new Date("2026-03-10T10:15:00.000Z"));
    expect(nextExact.toISOString()).toBe("2026-03-11T10:15:00.000Z");

    // Month & year rollover
    const rollover = getNextCronRun("0 0 1 1 *", new Date("2026-12-31T23:59:00.000Z"));
    expect(rollover.toISOString()).toBe("2027-01-01T00:00:00.000Z");

    // Leap year Feb 29 (2026 is not leap; next is 2028-02-29)
    const leap = getNextCronRun("0 0 29 2 *", new Date("2026-03-01T00:00:00.000Z"));
    expect(leap.toISOString()).toBe("2028-02-29T00:00:00.000Z");

    // Both dayOfMonth and dayOfWeek restricted => OR semantics (15th OR Monday)
    // 2026-06-01 is a Monday; 2026-06-15 is also a Monday. Check 2026-05-31 (Sunday) -> 2026-06-01 (Monday)
    const domOrDow = getNextCronRun("0 8 15 * 1", new Date("2026-05-31T00:00:00.000Z"));
    expect(domOrDow.toISOString()).toBe("2026-06-01T08:00:00.000Z");

    // Impossible date (Feb 30) throws
    expect(() => getNextCronRun("0 0 30 2 *", new Date("2026-01-01T00:00:00.000Z"))).toThrow();
  });

  it("T51: jobs.enqueue inside after_create commits atomically; before_create abort() rolls back both record and enqueued job", async () => {
    // 1. Successful create commits both record and enqueued job
    const createRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}`,
      headers: {
        authorization: `Bearer ${ADMIN_TOKEN}`,
        "x-company-id": companyId,
      },
      payload: { code: "INV-001", status: "draft" },
    });
    expect(createRes.statusCode).toBe(201);
    const createdId = (createRes.json() as { data: { id: string } }).data.id;

    const jobsAfterCommit = await db
      .selectFrom("_sys_jobs")
      .selectAll()
      .where("app_id", "=", appId)
      .execute();
    const matchingJob = jobsAfterCommit.find(
      (j) => (j.payload as { recordId?: string }).recordId === createdId,
    );
    expect(matchingJob).toBeDefined();
    expect(matchingJob?.status).toBe("pending");

    // 2. Add a before_create script that enqueues a job and then aborts -> both must roll back
    const abortScriptRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId,
        name: "abort_after_enqueue",
        label: "Abort After Enqueue",
        trigger: "before_create",
        sourceTs: `
          if (ctx.record.code === "ABORT-ME") {
            jobs.enqueue("process_invoice_job", { shouldRollback: true });
            abort("ABORTED_ROLLBACK", "Rolling back record and job");
          }
        `,
        enabled: true,
      },
    });
    expect(abortScriptRes.statusCode).toBe(201);
    abortBeforeCreateScriptId = (abortScriptRes.json() as ScriptDto).id;

    const failCreateRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}`,
      headers: {
        authorization: `Bearer ${ADMIN_TOKEN}`,
        "x-company-id": companyId,
      },
      payload: { code: "ABORT-ME", status: "draft" },
    });
    expect(failCreateRes.statusCode).toBe(400);

    const allJobsAfterAbort = await db
      .selectFrom("_sys_jobs")
      .selectAll()
      .where("app_id", "=", appId)
      .execute();
    expect(
      allJobsAfterAbort.find((j) => (j.payload as { shouldRollback?: boolean }).shouldRollback),
    ).toBeUndefined();

    // Disable abort script so subsequent tests create records cleanly
    await app.inject({
      method: "PATCH",
      url: `/meta/scripts/${abortBeforeCreateScriptId}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { baseRevision: 1, enabled: false },
    });
  });

  it("T52: dedupeKey idempotency returns existing active pending/running job ID and allows re-enqueue after completion", async () => {
    // Create two records with same dedupe note -> only 1 active job should exist
    const r1 = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyId },
      payload: { code: "DEDUPE-1", note: "dedupe:sync-42" },
    });
    expect(r1.statusCode).toBe(201);

    const r2 = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyId },
      payload: { code: "DEDUPE-2", note: "dedupe:sync-42" },
    });
    expect(r2.statusCode).toBe(201);

    const activeJobs = await db
      .selectFrom("_sys_jobs")
      .selectAll()
      .where("app_id", "=", appId)
      .where("dedupe_key", "=", "dedupe:sync-42")
      .execute();
    expect(activeJobs).toHaveLength(1);
    const firstJobId = activeJobs[0]?.id ?? "";
    expect(firstJobId).not.toBe("");

    // Mark it completed
    await db
      .updateTable("_sys_jobs")
      .set({ status: "completed", completed_at: new Date() })
      .where("id", "=", firstJobId)
      .execute();

    // Creating a 3rd record with the same dedupeKey should now enqueue a new job
    const r3 = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyId },
      payload: { code: "DEDUPE-3", note: "dedupe:sync-42" },
    });
    expect(r3.statusCode).toBe(201);

    const jobsNow = await db
      .selectFrom("_sys_jobs")
      .selectAll()
      .where("app_id", "=", appId)
      .where("dedupe_key", "=", "dedupe:sync-42")
      .execute();
    expect(jobsNow).toHaveLength(2);
  });

  it("T53: jobs.enqueue is blocked in dryRun: true and read-only field_change hooks (SCRIPT_READ_ONLY)", async () => {
    // 1. dryRun: true
    const dryRes = await app.inject({
      method: "POST",
      url: `/meta/scripts/${afterCreateScriptId}/test`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        record: { id: "rec-1", code: "TEST" },
        companyId,
      },
    });
    expect(dryRes.statusCode).toBe(200);
    const dryBody = dryRes.json() as {
      status: string;
      errorCode: string | null;
    };
    expect(dryBody.status).toBe("error");
    expect(dryBody.errorCode).toBe("SCRIPT_READ_ONLY");

    // 2. field_change model hook (readOnly: true)
    const fcRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/field-change`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyId },
      payload: { field: "code", values: { code: "ABC" } },
    });
    expect(fcRes.statusCode).toBe(400);
    expect((fcRes.json() as { error: { code: string } }).error.code).toBe("SCRIPT_READ_ONLY");

    // Clean up field_change script
    await app.inject({
      method: "DELETE",
      url: `/meta/scripts/${fieldChangeScriptId}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
  });

  it("T54: JobWorker.processNextJob claims with SKIP LOCKED, executes script in QuickJS with db/seq/jobs, logs _sys_script_logs, marks completed", async () => {
    // Drain any pending jobs from earlier tests until we process all of them
    let processedAny = false;
    for (let i = 0; i < 10; i += 1) {
      const done = await worker.processNextJob("test-worker-1");
      if (!done) break;
      processedAny = true;
      expect(done.status).toBe("completed");
      expect(done.attempts).toBe(1);
    }
    expect(processedAny).toBe(true);

    // Verify _sys_script_logs recorded the job execution
    const logs = await db
      .selectFrom("_sys_script_logs")
      .selectAll()
      .where("script_id", "=", workerTargetScriptId)
      .execute();
    expect(logs.length).toBeGreaterThanOrEqual(1);
    expect(logs.some((l) => l.status === "ok")).toBe(true);
  });

  it("T55: JobWorker.processNextJob retries failed jobs with exponential backoff and dead-letters to failed when attempts >= maxAttempts", async () => {
    const inserted = await db
      .insertInto("_sys_jobs")
      .values({
        kind: "script",
        app_id: appId,
        script_id: failingScriptId,
        company_id: companyId,
        actor_id: null,
        payload: JSON.stringify({}) as unknown as Record<string, unknown>,
        status: "pending",
        attempts: 0,
        max_attempts: 2,
        run_at: new Date("2026-01-01T00:00:00.000Z"),
      })
      .returning(["id"])
      .executeTakeFirstOrThrow();

    // Attempt 1 fails -> rescheduled to pending with +5s backoff
    const t0 = new Date("2026-01-01T00:00:10.000Z");
    const after1 = await worker.processNextJob("test-worker-1", t0);
    expect(after1?.id).toBe(inserted.id);
    expect(after1?.status).toBe("pending");
    expect(after1?.attempts).toBe(1);
    expect(after1?.lastError).toContain("JOB_BOOM");
    expect(new Date(after1?.runAt ?? "").getTime()).toBe(t0.getTime() + 5000);

    // Before backoff elapses -> not claimed
    const tooEarly = await worker.processNextJob("test-worker-1", new Date(t0.getTime() + 2000));
    expect(tooEarly).toBeNull();

    // Attempt 2 fails -> attempts === max_attempts (2) -> dead-lettered to failed
    const t1 = new Date(t0.getTime() + 5000);
    const after2 = await worker.processNextJob("test-worker-1", t1);
    expect(after2?.id).toBe(inserted.id);
    expect(after2?.status).toBe("failed");
    expect(after2?.attempts).toBe(2);
    expect(after2?.completedAt).not.toBeNull();
  });

  it("T56: JobWorker.reclaimStaleLeases resets expired running leases back to pending (or failed if attempts >= maxAttempts)", async () => {
    const now = new Date("2026-06-01T12:00:00.000Z");
    const staleLockedAt = new Date("2026-06-01T11:50:00.000Z"); // 10 min ago (> 60s lease)

    const requeueJob = await db
      .insertInto("_sys_jobs")
      .values({
        kind: "script",
        app_id: appId,
        script_id: scheduledScriptId,
        status: "running",
        attempts: 1,
        max_attempts: 3,
        locked_at: staleLockedAt,
        locked_by: "crashed-worker",
      })
      .returning(["id"])
      .executeTakeFirstOrThrow();

    const failJob = await db
      .insertInto("_sys_jobs")
      .values({
        kind: "script",
        app_id: appId,
        script_id: scheduledScriptId,
        status: "running",
        attempts: 3,
        max_attempts: 3,
        locked_at: staleLockedAt,
        locked_by: "crashed-worker",
      })
      .returning(["id"])
      .executeTakeFirstOrThrow();

    const res = await worker.reclaimStaleLeases(now);
    expect(res.requeued).toBe(1);
    expect(res.failed).toBe(1);

    const j1 = await db
      .selectFrom("_sys_jobs")
      .selectAll()
      .where("id", "=", requeueJob.id)
      .executeTakeFirstOrThrow();
    expect(j1.status).toBe("pending");
    expect(j1.locked_at).toBeNull();

    const j2 = await db
      .selectFrom("_sys_jobs")
      .selectAll()
      .where("id", "=", failJob.id)
      .executeTakeFirstOrThrow();
    expect(j2.status).toBe("failed");
    expect(j2.completed_at).not.toBeNull();

    // Clean up requeued job
    await worker.processNextJob("test-worker-1", now);
  });

  it("T57: /meta/schedules CRUD + baseRevision + POST /run, and JobWorker.tickScheduler advances next_run_at & enqueues scheduled_script", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: "/meta/schedules",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        scriptId: scheduledScriptId,
        name: "nightly_job",
        label: "Nightly Job",
        cronExpr: "0 2 * * *",
        companyId,
        payload: { mode: "nightly" },
        maxAttempts: 3,
        enabled: true,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = (createRes.json() as { data: ScheduledJobDto }).data;
    expect(created.revision).toBe(1);
    expect(created.scriptName).toBe("nightly_cleanup");

    // Duplicate name -> 409 SCHEDULE_NAME_TAKEN
    const dupRes = await app.inject({
      method: "POST",
      url: "/meta/schedules",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        scriptId: scheduledScriptId,
        name: "nightly_job",
        label: "Dup",
        cronExpr: "0 2 * * *",
      },
    });
    expect(dupRes.statusCode).toBe(409);
    expect((dupRes.json() as { error: { code: string } }).error.code).toBe("SCHEDULE_NAME_TAKEN");

    // List
    const listRes = await app.inject({
      method: "GET",
      url: `/meta/schedules?appId=${appId}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(listRes.statusCode).toBe(200);
    expect((listRes.json() as ScheduledJobListResponse).data).toHaveLength(1);

    // Stale baseRevision -> 409 PLAN_STALE
    const stalePatch = await app.inject({
      method: "PATCH",
      url: `/meta/schedules/${created.id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { baseRevision: 99, label: "Nope" },
    });
    expect(stalePatch.statusCode).toBe(409);

    // Valid PATCH
    const patchRes = await app.inject({
      method: "PATCH",
      url: `/meta/schedules/${created.id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { baseRevision: 1, label: "Nightly Job v2", cronExpr: "30 3 * * *" },
    });
    expect(patchRes.statusCode).toBe(200);
    expect((patchRes.json() as { data: ScheduledJobDto }).data.revision).toBe(2);

    // POST /run enqueues immediately
    const runNowRes = await app.inject({
      method: "POST",
      url: `/meta/schedules/${created.id}/run`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(runNowRes.statusCode).toBe(201);
    const runNowJob = (runNowRes.json() as { data: JobDto }).data;
    expect(runNowJob.kind).toBe("scheduled_script");
    expect(runNowJob.scheduledJobId).toBe(created.id);

    // Set next_run_at in the past and tickScheduler
    const tickTime = new Date("2026-07-01T03:30:00.000Z");
    await db
      .updateTable("_sys_scheduled_jobs")
      .set({ next_run_at: new Date("2026-07-01T03:30:00.000Z") })
      .where("id", "=", created.id)
      .execute();

    const ticked = await worker.tickScheduler(tickTime);
    expect(ticked).toBe(1);

    const afterTick = await app.inject({
      method: "GET",
      url: `/meta/schedules/${created.id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    const updatedSched = (afterTick.json() as { data: ScheduledJobDto }).data;
    expect(updatedSched.lastRunAt).toBe(tickTime.toISOString());
    expect(updatedSched.nextRunAt).toBe("2026-07-02T03:30:00.000Z");

    // Delete schedule
    const delRes = await app.inject({
      method: "DELETE",
      url: `/meta/schedules/${created.id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(delRes.statusCode).toBe(204);
  });

  it("T58: /admin/jobs list/detail, POST /retry, POST /cancel, and 409 JOB_INVALID_STATE guards", async () => {
    // List failed jobs (from T55/T56)
    const listRes = await app.inject({
      method: "GET",
      url: `/admin/jobs?appId=${appId}&status=failed`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(listRes.statusCode).toBe(200);
    const listBody = listRes.json() as JobListResponse;
    expect(listBody.data.length).toBeGreaterThanOrEqual(1);
    const failedJobId = listBody.data[0]?.id ?? "";
    expect(failedJobId).not.toBe("");

    // Get detail
    const detailRes = await app.inject({
      method: "GET",
      url: `/admin/jobs/${failedJobId}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(detailRes.statusCode).toBe(200);
    expect((detailRes.json() as { data: JobDto }).data.id).toBe(failedJobId);

    // Cannot cancel a failed job -> 409 JOB_INVALID_STATE
    const badCancelRes = await app.inject({
      method: "POST",
      url: `/admin/jobs/${failedJobId}/cancel`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(badCancelRes.statusCode).toBe(409);
    expect((badCancelRes.json() as { error: { code: string } }).error.code).toBe(
      "JOB_INVALID_STATE",
    );

    // Retry failed job -> resets to pending, attempts 0
    const retryRes = await app.inject({
      method: "POST",
      url: `/admin/jobs/${failedJobId}/retry`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(retryRes.statusCode).toBe(200);
    const retried = (retryRes.json() as { data: JobDto }).data;
    expect(retried.status).toBe("pending");
    expect(retried.attempts).toBe(0);

    // Cannot retry a pending job -> 409 JOB_INVALID_STATE
    const badRetryRes = await app.inject({
      method: "POST",
      url: `/admin/jobs/${failedJobId}/retry`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(badRetryRes.statusCode).toBe(409);

    // Cancel pending job -> cancelled
    const cancelRes = await app.inject({
      method: "POST",
      url: `/admin/jobs/${failedJobId}/cancel`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(cancelRes.statusCode).toBe(200);
    expect((cancelRes.json() as { data: JobDto }).data.status).toBe("cancelled");
  });

  it("T59: Non-admin users receive 403 on /meta/schedules and /admin/jobs; GET /meta/scripts/types includes declare const jobs", async () => {
    const schedForbidden = await app.inject({
      method: "GET",
      url: "/meta/schedules",
      headers: { authorization: `Bearer ${READER_TOKEN}` },
    });
    expect(schedForbidden.statusCode).toBe(403);

    const jobsForbidden = await app.inject({
      method: "GET",
      url: "/admin/jobs",
      headers: { authorization: `Bearer ${READER_TOKEN}` },
    });
    expect(jobsForbidden.statusCode).toBe(403);

    const typesRes = await app.inject({
      method: "GET",
      url: "/meta/scripts/types",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(typesRes.statusCode).toBe(200);
    const dts = (typesRes.json() as { dts: string }).dts;
    expect(dts).toContain("declare const jobs:");
    expect(dts).toContain("enqueue(");
  });
});
