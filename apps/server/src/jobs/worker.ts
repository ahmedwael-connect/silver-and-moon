import { randomUUID } from "node:crypto";
import {
  EMAIL_MAX_TOTAL_ATTACHMENT_BYTES,
  getNextCronRun,
  type AuthUser,
  type ChatterEmailMeta,
  type JobDto,
  type ScriptRunStatus,
} from "@erp/shared";
import { sql } from "kysely";
import type { AttachmentService } from "../attachments/service.js";
import { PermissionService } from "../data/permissions.js";
import type { ModelRuntimeCache } from "../data/runtime.js";
import type { DbClient } from "../db/client.js";
import type { DbManagerService } from "../db/manager.js";
import type { DbPoolRegistry } from "../db/pool-registry.js";
import { withCompanyDbContext } from "../db/rls.js";
import {
  deliverWebhookJob,
  FetchWebhookHttpClient,
  type WebhookHttpClient,
} from "../integrations/webhooks.js";
import { CaptureMailer, type EmailAttachment, type Mailer } from "../notifications/mailer.js";
import type { PrintTemplateService } from "../print/service.js";
import { ScriptDispatcher, type HookBudget } from "../scripting/dispatcher.js";
import { scrubScriptLogs, scrubSecrets } from "../scripting/redact.js";
import { runSandboxedScript } from "../scripting/runner.js";
import { createSdkHostHandlers, type HttpFetchTransport } from "../scripting/sdk-handlers.js";
import type { AppSecretsService } from "../scripting/secrets.js";
import { ScriptService } from "../scripting/service.js";
import type { SandboxWorkerResult } from "../scripting/worker.js";
import { JobError } from "./errors.js";
import { JobService } from "./service.js";

export interface JobWorkerOptions {
  pollIntervalMs?: number;
  leaseTimeoutMs?: number;
  workerId?: string;
  mailer?: Mailer;
  webhookHttpClient?: WebhookHttpClient;
  secretsService?: AppSecretsService;
  httpFetchTransport?: HttpFetchTransport;
  printService?: PrintTemplateService;
  attachmentService?: AttachmentService;
  dataDb?: DbClient;
  poolRegistry?: DbPoolRegistry;
  dbManager?: Pick<DbManagerService, "listPublicDatabases">;
  onError?: (err: unknown) => void;
}

class JobScriptExecutionError extends Error {
  constructor(public readonly runResult: SandboxWorkerResult) {
    super(runResult.errorMessage ?? "Script execution failed");
    this.name = "JobScriptExecutionError";
  }
}

export class JobWorker {
  private readonly pollIntervalMs: number;
  private readonly leaseTimeoutMs: number;
  private readonly workerId: string;
  private readonly mailer: Mailer;
  private readonly webhookHttpClient: WebhookHttpClient;
  private readonly secretsService?: AppSecretsService;
  private readonly httpFetchTransport?: HttpFetchTransport;
  private readonly printService?: PrintTemplateService;
  private readonly attachmentService?: AttachmentService;
  private readonly dataDb?: DbClient;
  private readonly poolRegistry?: DbPoolRegistry;
  private readonly dbManager?: Pick<DbManagerService, "listPublicDatabases">;
  private readonly onError?: (err: unknown) => void;
  private readonly jobService: JobService;
  private readonly scriptService: ScriptService;
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;
  private activeTick: Promise<void> | null = null;

  constructor(
    private readonly db: DbClient,
    private readonly runtimeCache: ModelRuntimeCache,
    options: JobWorkerOptions = {},
  ) {
    this.pollIntervalMs = options.pollIntervalMs ?? 2000;
    this.leaseTimeoutMs = options.leaseTimeoutMs ?? 60_000;
    this.workerId = options.workerId ?? `worker-${randomUUID().slice(0, 8)}`;
    this.mailer = options.mailer ?? new CaptureMailer();
    this.webhookHttpClient = options.webhookHttpClient ?? new FetchWebhookHttpClient();
    if (options.secretsService) {
      this.secretsService = options.secretsService;
    }
    if (options.httpFetchTransport) {
      this.httpFetchTransport = options.httpFetchTransport;
    }
    if (options.printService) {
      this.printService = options.printService;
    }
    if (options.attachmentService) {
      this.attachmentService = options.attachmentService;
    }
    if (options.dataDb) {
      this.dataDb = options.dataDb;
    }
    if (options.poolRegistry) {
      this.poolRegistry = options.poolRegistry;
    }
    if (options.dbManager) {
      this.dbManager = options.dbManager;
    }
    if (options.onError) {
      this.onError = options.onError;
    }
    this.jobService = new JobService(db);
    this.scriptService = new ScriptService(db);
  }

  /**
   * Reclaims `running` jobs whose `locked_at` lease has expired.
   */
  async reclaimStaleLeases(now: Date = new Date()): Promise<{ requeued: number; failed: number }> {
    const cutoff = new Date(now.getTime() - this.leaseTimeoutMs);

    const failedRows = await this.db
      .updateTable("_sys_jobs")
      .set({
        status: "failed",
        locked_at: null,
        locked_by: null,
        completed_at: now,
        last_error: sql<string>`coalesce(last_error, 'Job lease expired after max attempts')`,
        updated_at: now,
      })
      .where("status", "=", "running")
      .where("locked_at", "<", cutoff)
      .where(sql<boolean>`attempts >= max_attempts`)
      .returning(["id"])
      .execute();

    const requeuedRows = await this.db
      .updateTable("_sys_jobs")
      .set({
        status: "pending",
        locked_at: null,
        locked_by: null,
        run_at: now,
        last_error: sql<string>`coalesce(last_error, 'Job lease expired; requeued')`,
        updated_at: now,
      })
      .where("status", "=", "running")
      .where("locked_at", "<", cutoff)
      .where(sql<boolean>`attempts < max_attempts`)
      .returning(["id"])
      .execute();

    return {
      requeued: requeuedRows.length,
      failed: failedRows.length,
    };
  }

  /**
   * Claims due enabled scheduled jobs (`next_run_at <= now`), enqueues a `scheduled_script` job,
   * and advances `last_run_at` and `next_run_at`.
   */
  async tickScheduler(now: Date = new Date()): Promise<number> {
    return this.db.transaction().execute(async (trx) => {
      const dueSchedules = await trx
        .selectFrom("_sys_scheduled_jobs as sj")
        .innerJoin("_sys_apps as a", "a.id", "sj.app_id")
        .selectAll("sj")
        .where("sj.enabled", "=", true)
        .where("a.installed_state", "=", "installed")
        .where("sj.next_run_at", "<=", now)
        .forUpdate()
        .skipLocked()
        .execute();

      for (const sched of dueSchedules) {
        await JobService.enqueueJob(trx, {
          kind: "scheduled_script",
          appId: sched.app_id,
          scriptId: sched.script_id,
          scheduledJobId: sched.id,
          companyId: sched.company_id,
          actorId: sched.created_by,
          payload: sched.payload,
          maxAttempts: sched.max_attempts,
          runAt: now,
        });

        const nextRunAt = getNextCronRun(sched.cron_expr, now);
        await trx
          .updateTable("_sys_scheduled_jobs")
          .set({
            last_run_at: now,
            next_run_at: nextRunAt,
            updated_at: now,
          })
          .where("id", "=", sched.id)
          .execute();
      }

      return dueSchedules.length;
    });
  }

  private async updateChatterEmailStatus(
    chatterMessageId: string | null,
    patch: Partial<Pick<ChatterEmailMeta, "status" | "messageId" | "error" | "sentAt">>,
  ): Promise<void> {
    if (!chatterMessageId) return;
    const existing = await this.db
      .selectFrom("_sys_chatter_messages")
      .select(["id", "email_meta"])
      .where("id", "=", chatterMessageId)
      .executeTakeFirst();
    if (!existing) return;

    const current =
      existing.email_meta && typeof existing.email_meta === "object"
        ? (existing.email_meta as Record<string, unknown>)
        : {};
    const merged = { ...current, ...patch };
    await this.db
      .updateTable("_sys_chatter_messages")
      .set({ email_meta: JSON.stringify(merged) })
      .where("id", "=", chatterMessageId)
      .execute();
  }

  private async processEmailJob(
    jobId: string,
    payload: Record<string, unknown>,
    markFailure: (errorMessage: string) => Promise<JobDto>,
  ): Promise<JobDto> {
    const to = typeof payload.to === "string" ? payload.to.trim() : "";
    const cc =
      typeof payload.cc === "string" && payload.cc.trim().length > 0
        ? payload.cc.trim()
        : undefined;
    const replyTo =
      typeof payload.replyTo === "string" && payload.replyTo.trim().length > 0
        ? payload.replyTo.trim()
        : undefined;
    const subject = typeof payload.subject === "string" ? payload.subject.trim() : "";
    const text = typeof payload.text === "string" ? payload.text : "";
    const html = typeof payload.html === "string" ? payload.html : undefined;
    const chatterMessageId =
      typeof payload.chatterMessageId === "string" ? payload.chatterMessageId : null;

    if (!to || !subject || !text) {
      await this.updateChatterEmailStatus(chatterMessageId, {
        status: "failed",
        error: "Invalid email job payload: missing to, subject, or text",
      });
      return markFailure("Invalid email job payload: missing to, subject, or text");
    }

    try {
      const attachments: EmailAttachment[] = [];
      let totalBytes = 0;

      const printAttachment =
        payload.printAttachment && typeof payload.printAttachment === "object"
          ? (payload.printAttachment as {
              app?: string;
              model?: string;
              recordId?: string;
              templateName?: string;
              lang?: string;
            })
          : null;

      if (
        printAttachment &&
        printAttachment.app &&
        printAttachment.model &&
        printAttachment.recordId &&
        printAttachment.templateName
      ) {
        if (!this.printService) {
          throw new Error("Print service is not configured on JobWorker");
        }
        const userSnapshot =
          payload.userSnapshot && typeof payload.userSnapshot === "object"
            ? (payload.userSnapshot as AuthUser)
            : ({ id: "system", roles: ["admin"] } as AuthUser);
        const companyId = typeof payload.companyId === "string" ? payload.companyId : null;
        const rendered = await this.printService.renderRecord({
          app: printAttachment.app,
          model: printAttachment.model,
          recordId: printAttachment.recordId,
          templateName: printAttachment.templateName,
          format: "pdf",
          lang: printAttachment.lang === "ar" ? "ar" : "en",
          companyId,
          user: userSnapshot,
        });
        if (rendered.format === "pdf") {
          totalBytes += rendered.buffer.length;
          attachments.push({
            filename: rendered.filename,
            content: rendered.buffer,
            contentType: "application/pdf",
          });
        }
      }

      const attachmentIds = Array.isArray(payload.attachmentIds)
        ? payload.attachmentIds.filter((id): id is string => typeof id === "string")
        : [];
      if (attachmentIds.length > 0) {
        if (!this.attachmentService) {
          throw new Error("Attachment service is not configured on JobWorker");
        }
        const modelId = typeof payload.modelId === "string" ? payload.modelId : "";
        const recordId = typeof payload.recordId === "string" ? payload.recordId : "";
        const companyId = typeof payload.companyId === "string" ? payload.companyId : null;
        for (const attId of attachmentIds) {
          const att = await this.attachmentService.readAttachmentBufferForRecord({
            attachmentId: attId,
            modelId,
            recordId,
            companyId,
          });
          if (!att) {
            throw new Error(`Attachment "${attId}" not found for email`);
          }
          totalBytes += att.buffer.length;
          if (totalBytes > EMAIL_MAX_TOTAL_ATTACHMENT_BYTES) {
            throw new Error("Email attachments exceed maximum allowed size of 15 MB");
          }
          attachments.push({
            filename: att.filename,
            content: att.buffer,
            contentType: att.contentType,
          });
        }
      }

      if (totalBytes > EMAIL_MAX_TOTAL_ATTACHMENT_BYTES) {
        throw new Error("Email attachments exceed maximum allowed size of 15 MB");
      }

      const sendResult = await this.mailer.send({
        to,
        ...(cc ? { cc } : {}),
        ...(replyTo ? { replyTo } : {}),
        subject,
        text,
        ...(html !== undefined ? { html } : {}),
        ...(attachments.length > 0 ? { attachments } : {}),
      });

      const finishedAt = new Date();
      await this.db
        .updateTable("_sys_jobs")
        .set({
          status: "completed",
          completed_at: finishedAt,
          locked_at: null,
          locked_by: null,
          result: JSON.stringify(sendResult) as unknown as Record<string, unknown>,
          updated_at: finishedAt,
        })
        .where("id", "=", jobId)
        .execute();

      await this.updateChatterEmailStatus(chatterMessageId, {
        status: "sent",
        messageId: sendResult.messageId,
        sentAt: finishedAt.toISOString(),
      });

      return this.jobService.getJob(jobId);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      await this.updateChatterEmailStatus(chatterMessageId, {
        status: "failed",
        error: errMsg,
      });
      return markFailure(errMsg);
    }
  }

  private async resolveActor(actorId: string | null): Promise<AuthUser> {
    if (!actorId) {
      return { id: "system", roles: ["admin"] };
    }
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(actorId)) {
      return { id: actorId, roles: ["admin"] };
    }
    const userRow = await this.db
      .selectFrom("_sys_users")
      .select(["id", "is_active"])
      .where("id", "=", actorId)
      .executeTakeFirst();
    if (!userRow || !userRow.is_active) {
      throw new JobError("FORBIDDEN", `Job actor "${actorId}" is missing or deactivated`, 403);
    }
    const roleRows = await this.db
      .selectFrom("_sys_user_roles")
      .select(["role"])
      .where("user_id", "=", actorId)
      .execute();
    const roles = roleRows.map((r) => r.role);
    if (roles.length === 0) {
      throw new JobError("FORBIDDEN", `Job actor "${actorId}" has no assigned roles`, 403);
    }
    return {
      id: actorId,
      roles,
    };
  }

  /**
   * Atomically claims one due `pending` job via `FOR UPDATE SKIP LOCKED`, executes it in QuickJS,
   * records `_sys_script_logs`, and marks it `completed` or reschedules/dead-letters on failure.
   */
  async processNextJob(
    workerId: string = this.workerId,
    now: Date = new Date(),
  ): Promise<JobDto | null> {
    const claimed = await this.db.transaction().execute(async (trx) => {
      const next = await trx
        .selectFrom("_sys_jobs")
        .select(["id"])
        .where("status", "=", "pending")
        .where("run_at", "<=", now)
        .orderBy("run_at", "asc")
        .orderBy("created_at", "asc")
        .limit(1)
        .forUpdate()
        .skipLocked()
        .executeTakeFirst();

      if (!next) {
        return null;
      }

      return trx
        .updateTable("_sys_jobs")
        .set({
          status: "running",
          attempts: sql<number>`attempts + 1`,
          locked_at: now,
          locked_by: workerId,
          updated_at: now,
        })
        .where("id", "=", next.id)
        .returningAll()
        .executeTakeFirstOrThrow();
    });

    if (!claimed) {
      return null;
    }

    const markFailure = async (errorMessage: string): Promise<JobDto> => {
      const finishedAt = new Date();
      if (claimed.attempts >= claimed.max_attempts) {
        await this.db
          .updateTable("_sys_jobs")
          .set({
            status: "failed",
            completed_at: finishedAt,
            locked_at: null,
            locked_by: null,
            last_error: errorMessage,
            updated_at: finishedAt,
          })
          .where("id", "=", claimed.id)
          .execute();
      } else {
        const backoffSeconds = Math.min(300, 5 * Math.pow(2, claimed.attempts - 1));
        const nextRunAt = new Date(now.getTime() + backoffSeconds * 1000);
        await this.db
          .updateTable("_sys_jobs")
          .set({
            status: "pending",
            run_at: nextRunAt,
            locked_at: null,
            locked_by: null,
            last_error: errorMessage,
            updated_at: finishedAt,
          })
          .where("id", "=", claimed.id)
          .execute();
      }
      return this.jobService.getJob(claimed.id);
    };

    if (claimed.kind === "email") {
      return this.processEmailJob(claimed.id, claimed.payload, markFailure);
    }

    if (claimed.kind === "webhook") {
      return this.processWebhookJob(claimed.id, claimed.payload, markFailure);
    }

    if (!claimed.script_id) {
      return markFailure("Job has no scriptId");
    }

    const script = await this.db
      .selectFrom("_sys_scripts")
      .selectAll()
      .where("id", "=", claimed.script_id)
      .executeTakeFirst();

    if (!script) {
      return markFailure(`Script "${claimed.script_id}" not found`);
    }

    let actor: AuthUser;
    try {
      actor = await this.resolveActor(claimed.actor_id);
    } catch (err) {
      const msg =
        err instanceof JobError
          ? `${err.code}: ${err.message}`
          : err instanceof Error
            ? err.message
            : String(err);
      return markFailure(msg);
    }
    let capturedResult: SandboxWorkerResult | null = null;
    let unexpectedError: unknown = null;
    const budget: HookBudget = { hookCount: 0, logs: [] };
    const retrievedSecrets = new Set<string>();

    try {
      const activeDataDb = this.poolRegistry?.getActiveDataDb() ?? this.dataDb;
      const runResult = await withCompanyDbContext(
        {
          db: this.db,
          dataDb: activeDataDb,
          companyId: claimed.company_id,
        },
        async (trx) => {
          const dispatcher = new ScriptDispatcher(trx, this.runtimeCache, {
            ...(this.secretsService ? { secretsService: this.secretsService } : {}),
            ...(this.httpFetchTransport ? { httpFetchTransport: this.httpFetchTransport } : {}),
          });
          const permissions = new PermissionService(trx);
          const hostHandlers = createSdkHostHandlers({
            trx,
            cache: this.runtimeCache,
            permissions,
            dispatcher,
            actor,
            companyId: claimed.company_id,
            correlationId: claimed.id,
            depth: 0,
            budget,
            appId: claimed.app_id,
            trigger: script.trigger,
            dryRun: false,
            ...(this.secretsService ? { secretsService: this.secretsService } : {}),
            ...(this.httpFetchTransport ? { httpFetchTransport: this.httpFetchTransport } : {}),
            onSecretRetrieved: (val) => retrievedSecrets.add(val),
            ...(this.onError ? { logError: this.onError } : {}),
          });

          const res = await runSandboxedScript({
            compiledJs: script.compiled_js,
            ctx: {
              trigger: script.trigger,
              dryRun: false,
              payload: claimed.payload,
              jobId: claimed.id,
              scheduledJobId: claimed.scheduled_job_id,
              user: { id: actor.id, roles: actor.roles },
              companyId: claimed.company_id,
            },
            hostHandlers,
          });

          const secretList = Array.from(retrievedSecrets);
          const scrubbedRes: SandboxWorkerResult = {
            ...res,
            logs: scrubScriptLogs(res.logs, secretList),
            errorMessage:
              res.errorMessage !== null ? scrubSecrets(res.errorMessage, secretList) : null,
          };

          if (scrubbedRes.status !== "ok") {
            throw new JobScriptExecutionError(scrubbedRes);
          }

          return scrubbedRes;
        },
      );
      capturedResult = runResult;
    } catch (err) {
      if (err instanceof JobScriptExecutionError) {
        capturedResult = err.runResult;
      } else {
        unexpectedError = err;
      }
    }

    if (budget.logs.length > 0) {
      await Promise.all(
        budget.logs.map((entry) =>
          this.scriptService.recordLog(entry).catch((logErr: unknown) => {
            this.onError?.(logErr);
          }),
        ),
      );
    }

    if (capturedResult) {
      await this.scriptService
        .recordLog({
          scriptId: script.id,
          scriptName: script.name,
          revision: script.revision,
          trigger: script.trigger,
          status: capturedResult.status as ScriptRunStatus,
          durationMs: capturedResult.durationMs,
          userId: actor.id,
          companyId: claimed.company_id,
          correlationId: claimed.id,
          errorCode: capturedResult.errorCode,
          errorMessage: capturedResult.errorMessage,
          logs: capturedResult.logs,
        })
        .catch((logErr: unknown) => {
          this.onError?.(logErr);
        });
    }

    if (capturedResult && capturedResult.status === "ok") {
      const finishedAt = new Date();
      await this.db
        .updateTable("_sys_jobs")
        .set({
          status: "completed",
          result:
            capturedResult.result !== undefined
              ? (JSON.stringify(capturedResult.result) as unknown)
              : null,
          completed_at: finishedAt,
          locked_at: null,
          locked_by: null,
          last_error: null,
          updated_at: finishedAt,
        })
        .where("id", "=", claimed.id)
        .execute();

      return this.jobService.getJob(claimed.id);
    }

    const errMsg = capturedResult
      ? capturedResult.errorCode
        ? `${capturedResult.errorCode}: ${capturedResult.errorMessage ?? "Script failed"}`
        : (capturedResult.errorMessage ?? "Script failed")
      : unexpectedError instanceof Error
        ? unexpectedError.message
        : "Job execution failed";

    return markFailure(errMsg);
  }

  private async processWebhookJob(
    jobId: string,
    payload: Record<string, unknown>,
    markFailure: (errorMessage: string) => Promise<JobDto>,
  ): Promise<JobDto> {
    try {
      await deliverWebhookJob(this.db, { id: jobId, payload }, this.webhookHttpClient);
      const finishedAt = new Date();
      await this.db
        .updateTable("_sys_jobs")
        .set({
          status: "completed",
          completed_at: finishedAt,
          locked_at: null,
          locked_by: null,
          last_error: null,
          updated_at: finishedAt,
        })
        .where("id", "=", jobId)
        .execute();
      return this.jobService.getJob(jobId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Webhook delivery failed";
      return markFailure(msg);
    }
  }

  private async tickCurrentDb(): Promise<void> {
    await this.reclaimStaleLeases();
    await this.tickScheduler();
    let processed = 0;
    while (this.running && processed < 10) {
      const job = await this.processNextJob();
      if (!job) break;
      processed += 1;
    }
  }

  /**
   * Lists the default database plus all visible tenant databases for polling.
   */
  async resolveDatabasesToPoll(): Promise<string[]> {
    if (!this.poolRegistry) {
      return [];
    }
    const dbNames = new Set<string>([this.poolRegistry.defaultDbName]);
    if (this.dbManager && this.poolRegistry.hasBaseDatabaseUrl()) {
      const publicList = await this.dbManager.listPublicDatabases();
      for (const name of publicList.databases) {
        dbNames.add(name);
      }
    }
    return Array.from(dbNames);
  }

  /**
   * Runs one poll cycle across the default database and all visible tenant databases.
   */
  async runTickOnce(): Promise<void> {
    const prevRunning = this.running;
    this.running = true;
    try {
      await this.runTick();
    } finally {
      this.running = prevRunning;
    }
  }

  private async runTick(): Promise<void> {
    if (!this.running) return;
    if (!this.poolRegistry) {
      try {
        await this.tickCurrentDb();
      } catch (err) {
        this.onError?.(err);
      }
      return;
    }

    let dbNames: string[];
    try {
      dbNames = await this.resolveDatabasesToPoll();
    } catch (err) {
      this.onError?.(err);
      dbNames = [this.poolRegistry.defaultDbName];
    }

    for (const dbName of dbNames) {
      if (!this.running) break;
      try {
        if (dbName !== this.poolRegistry.defaultDbName) {
          await this.poolRegistry.ensureMigrated(dbName);
        }
        await this.poolRegistry.runWithDb(dbName, async () => {
          await this.tickCurrentDb();
        });
      } catch (err) {
        this.onError?.(err);
      }
    }
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.timer = setInterval(() => {
      if (this.activeTick) return;
      this.activeTick = this.runTick().finally(() => {
        this.activeTick = null;
      });
    }, this.pollIntervalMs);
    this.timer.unref?.();
  }

  async stop(): Promise<void> {
    this.running = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.activeTick) {
      await this.activeTick;
    }
  }
}
