import {
  getNextCronRun,
  validateCronExpression,
  type CreateScheduledJobInput,
  type JobDto,
  type JobKind,
  type JobListResponse,
  type JobStatus,
  type ScheduledJobDto,
  type UpdateScheduledJobInput,
} from "@erp/shared";
import type { DbClient } from "../db/client.js";
import { generateId } from "../metadata/ids.js";
import type { DbExecutor } from "../metadata/repository.js";
import { assertPackageItemUnlocked } from "../packages/locks.js";
import { JobError } from "./errors.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function mapPgCode(err: unknown): string | undefined {
  if (typeof err === "object" && err !== null && "code" in err) {
    const code = (err as { code?: unknown }).code;
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
}

export interface EnqueueJobInput {
  kind: JobKind;
  appId: string;
  scriptId: string | null;
  scheduledJobId?: string | null;
  companyId?: string | null;
  actorId?: string | null;
  payload?: Record<string, unknown>;
  dedupeKey?: string | null;
  maxAttempts?: number;
  runAt?: Date;
}

export interface ListJobsQuery {
  appId?: string;
  status?: JobStatus;
  kind?: JobKind;
  limit: number;
  offset: number;
  withTotal: boolean;
}

function toScheduledJobDto(row: {
  id: string;
  app_id: string;
  script_id: string;
  script_name?: string | null;
  name: string;
  label: string;
  cron_expr: string;
  company_id: string | null;
  payload: Record<string, unknown>;
  max_attempts: number;
  package_managed?: boolean;
  enabled: boolean;
  last_run_at: Date | null;
  next_run_at: Date;
  revision: number;
  created_by: string | null;
  updated_by: string | null;
  created_at: Date;
  updated_at: Date;
}): ScheduledJobDto {
  return {
    id: row.id,
    appId: row.app_id,
    scriptId: row.script_id,
    ...(row.script_name !== undefined && row.script_name !== null
      ? { scriptName: row.script_name }
      : {}),
    name: row.name,
    label: row.label,
    cronExpr: row.cron_expr,
    companyId: row.company_id,
    payload: row.payload && typeof row.payload === "object" ? row.payload : {},
    maxAttempts: row.max_attempts,
    packageManaged: row.package_managed ?? false,
    enabled: row.enabled,
    lastRunAt: row.last_run_at ? row.last_run_at.toISOString() : null,
    nextRunAt: row.next_run_at.toISOString(),
    revision: row.revision,
    createdBy: row.created_by,
    updatedBy: row.updated_by,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export function toJobDto(row: {
  id: string;
  kind: JobKind;
  app_id: string;
  script_id: string | null;
  script_name?: string | null;
  scheduled_job_id: string | null;
  company_id: string | null;
  actor_id: string | null;
  payload: Record<string, unknown>;
  dedupe_key: string | null;
  status: JobStatus;
  attempts: number;
  max_attempts: number;
  run_at: Date;
  locked_at: Date | null;
  locked_by: string | null;
  completed_at: Date | null;
  last_error: string | null;
  result: unknown | null;
  created_at: Date;
  updated_at: Date;
}): JobDto {
  return {
    id: row.id,
    kind: row.kind,
    appId: row.app_id,
    scriptId: row.script_id,
    ...(row.script_name !== undefined ? { scriptName: row.script_name } : {}),
    scheduledJobId: row.scheduled_job_id,
    companyId: row.company_id,
    actorId: row.actor_id,
    payload: row.payload && typeof row.payload === "object" ? row.payload : {},
    dedupeKey: row.dedupe_key,
    status: row.status,
    attempts: row.attempts,
    maxAttempts: row.max_attempts,
    runAt: row.run_at.toISOString(),
    lockedAt: row.locked_at ? row.locked_at.toISOString() : null,
    lockedBy: row.locked_by,
    completedAt: row.completed_at ? row.completed_at.toISOString() : null,
    lastError: row.last_error,
    result: row.result ?? null,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export class JobService {
  constructor(private readonly db: DbClient) {}

  /**
   * Inserts a job into `_sys_jobs` inside the caller's transaction/executor.
   * When `dedupeKey` collides with an active (`pending`/`running`) job in the same app,
   * returns the existing job ID idempotently without aborting the outer transaction.
   */
  static async enqueueJob(
    executor: DbExecutor,
    input: EnqueueJobInput,
  ): Promise<{ id: string; deduped: boolean }> {
    const dedupeKey = input.dedupeKey ?? null;
    const payloadJson = JSON.stringify(input.payload ?? {}) as unknown as Record<string, unknown>;
    const maxAttempts = input.maxAttempts ?? 3;
    const runAt = input.runAt ?? new Date();

    if (dedupeKey !== null) {
      const inserted = await executor
        .insertInto("_sys_jobs")
        .values({
          kind: input.kind,
          app_id: input.appId,
          script_id: input.scriptId,
          scheduled_job_id: input.scheduledJobId ?? null,
          company_id: input.companyId ?? null,
          actor_id: input.actorId ?? null,
          payload: payloadJson,
          dedupe_key: dedupeKey,
          status: "pending",
          attempts: 0,
          max_attempts: maxAttempts,
          run_at: runAt,
        })
        .onConflict((oc) =>
          oc
            .columns(["app_id", "dedupe_key"])
            .where((eb) =>
              eb.and([
                eb("dedupe_key", "is not", null),
                eb("status", "in", ["pending", "running"]),
              ]),
            )
            .doNothing(),
        )
        .returning(["id"])
        .executeTakeFirst();

      if (inserted) {
        return { id: inserted.id, deduped: false };
      }

      const existing = await executor
        .selectFrom("_sys_jobs")
        .select(["id"])
        .where("app_id", "=", input.appId)
        .where("dedupe_key", "=", dedupeKey)
        .where("status", "in", ["pending", "running"])
        .executeTakeFirst();

      if (existing) {
        return { id: existing.id, deduped: true };
      }
    }

    const inserted = await executor
      .insertInto("_sys_jobs")
      .values({
        kind: input.kind,
        app_id: input.appId,
        script_id: input.scriptId,
        scheduled_job_id: input.scheduledJobId ?? null,
        company_id: input.companyId ?? null,
        actor_id: input.actorId ?? null,
        payload: payloadJson,
        dedupe_key: dedupeKey,
        status: "pending",
        attempts: 0,
        max_attempts: maxAttempts,
        run_at: runAt,
      })
      .returning(["id"])
      .executeTakeFirstOrThrow();

    return { id: inserted.id, deduped: false };
  }

  private async assertAppExists(appId: string): Promise<void> {
    const app = await this.db
      .selectFrom("_sys_apps")
      .select(["id", "installed_state"])
      .where("id", "=", appId)
      .executeTakeFirst();
    if (!app) {
      throw new JobError("APP_NOT_FOUND", `App "${appId}" not found`, 404);
    }
    if (app.installed_state === "uninstalled") {
      throw new JobError("APP_NOT_FOUND", `App "${appId}" is currently uninstalled`, 404);
    }
  }

  private async assertScheduledScript(appId: string, scriptId: string): Promise<void> {
    const script = await this.db
      .selectFrom("_sys_scripts")
      .select(["id", "app_id", "trigger"])
      .where("id", "=", scriptId)
      .executeTakeFirst();
    if (!script) {
      throw new JobError("SCRIPT_NOT_FOUND", `Script "${scriptId}" not found`, 404);
    }
    if (script.app_id !== appId) {
      throw new JobError(
        "INVALID_INPUT",
        `Script "${scriptId}" does not belong to app "${appId}"`,
        400,
      );
    }
    if (script.trigger !== "scheduled") {
      throw new JobError(
        "INVALID_INPUT",
        `Script "${scriptId}" must have trigger "scheduled" (got "${script.trigger}")`,
        400,
      );
    }
  }

  private async assertCompanyExists(companyId: string): Promise<void> {
    const company = await this.db
      .selectFrom("_sys_companies")
      .select(["id"])
      .where("id", "=", companyId)
      .executeTakeFirst();
    if (!company) {
      throw new JobError("COMPANY_NOT_FOUND", `Company "${companyId}" not found`, 404);
    }
  }

  async listSchedules(query: { appId?: string; enabled?: boolean }): Promise<ScheduledJobDto[]> {
    let q = this.db
      .selectFrom("_sys_scheduled_jobs as sj")
      .leftJoin("_sys_scripts as s", "s.id", "sj.script_id")
      .select([
        "sj.id",
        "sj.app_id",
        "sj.script_id",
        "s.name as script_name",
        "sj.name",
        "sj.label",
        "sj.cron_expr",
        "sj.company_id",
        "sj.payload",
        "sj.max_attempts",
        "sj.enabled",
        "sj.last_run_at",
        "sj.next_run_at",
        "sj.revision",
        "sj.created_by",
        "sj.updated_by",
        "sj.created_at",
        "sj.updated_at",
      ]);

    if (query.appId !== undefined) {
      q = q.where("sj.app_id", "=", query.appId);
    }
    if (query.enabled !== undefined) {
      q = q.where("sj.enabled", "=", query.enabled);
    }

    const rows = await q.orderBy("sj.created_at", "desc").orderBy("sj.id", "asc").execute();
    return rows.map(toScheduledJobDto);
  }

  async getSchedule(scheduleId: string): Promise<ScheduledJobDto> {
    const row = await this.db
      .selectFrom("_sys_scheduled_jobs as sj")
      .leftJoin("_sys_scripts as s", "s.id", "sj.script_id")
      .select([
        "sj.id",
        "sj.app_id",
        "sj.script_id",
        "s.name as script_name",
        "sj.name",
        "sj.label",
        "sj.cron_expr",
        "sj.company_id",
        "sj.payload",
        "sj.max_attempts",
        "sj.enabled",
        "sj.last_run_at",
        "sj.next_run_at",
        "sj.revision",
        "sj.created_by",
        "sj.updated_by",
        "sj.created_at",
        "sj.updated_at",
      ])
      .where("sj.id", "=", scheduleId)
      .executeTakeFirst();

    if (!row) {
      throw new JobError("SCHEDULE_NOT_FOUND", `Schedule "${scheduleId}" not found`, 404);
    }

    return toScheduledJobDto(row);
  }

  async createSchedule(
    input: CreateScheduledJobInput,
    actorId: string | null,
  ): Promise<ScheduledJobDto> {
    const cronCheck = validateCronExpression(input.cronExpr);
    if (!cronCheck.ok) {
      throw new JobError("INVALID_CRON_EXPRESSION", cronCheck.error, 400);
    }

    await this.assertAppExists(input.appId);
    await this.assertScheduledScript(input.appId, input.scriptId);
    if (input.companyId) {
      await this.assertCompanyExists(input.companyId);
    }

    const id = generateId();
    const nextRunAt = getNextCronRun(input.cronExpr, new Date());

    try {
      await this.db
        .insertInto("_sys_scheduled_jobs")
        .values({
          id,
          app_id: input.appId,
          script_id: input.scriptId,
          name: input.name,
          label: input.label,
          cron_expr: input.cronExpr.trim(),
          company_id: input.companyId ?? null,
          payload: JSON.stringify(input.payload ?? {}) as unknown as Record<string, unknown>,
          max_attempts: input.maxAttempts ?? 3,
          enabled: input.enabled ?? true,
          next_run_at: nextRunAt,
          created_by: actorId,
          updated_by: actorId,
        })
        .execute();
    } catch (err) {
      if (mapPgCode(err) === "23505") {
        throw new JobError(
          "SCHEDULE_NAME_TAKEN",
          `Schedule "${input.name}" already exists in this app`,
          409,
        );
      }
      throw err;
    }

    return this.getSchedule(id);
  }

  async updateSchedule(
    scheduleId: string,
    input: UpdateScheduledJobInput,
    actorId: string | null,
  ): Promise<ScheduledJobDto> {
    const existing = await this.db
      .selectFrom("_sys_scheduled_jobs")
      .selectAll()
      .where("id", "=", scheduleId)
      .executeTakeFirst();

    if (!existing) {
      throw new JobError("SCHEDULE_NOT_FOUND", `Schedule "${scheduleId}" not found`, 404);
    }

    assertPackageItemUnlocked(existing.package_managed, "schedule");

    if (existing.revision !== input.baseRevision) {
      throw new JobError(
        "PLAN_STALE",
        `Schedule "${existing.name}" was modified (expected revision ${input.baseRevision}, found ${existing.revision})`,
        409,
      );
    }

    if (input.scriptId !== undefined) {
      await this.assertScheduledScript(existing.app_id, input.scriptId);
    }
    if (input.companyId !== undefined && input.companyId !== null) {
      await this.assertCompanyExists(input.companyId);
    }

    let nextRunAt = existing.next_run_at;
    let cronExpr = existing.cron_expr;
    if (input.cronExpr !== undefined) {
      const cronCheck = validateCronExpression(input.cronExpr);
      if (!cronCheck.ok) {
        throw new JobError("INVALID_CRON_EXPRESSION", cronCheck.error, 400);
      }
      cronExpr = input.cronExpr.trim();
      nextRunAt = getNextCronRun(cronExpr, new Date());
    }

    await this.db
      .updateTable("_sys_scheduled_jobs")
      .set({
        ...(input.scriptId !== undefined ? { script_id: input.scriptId } : {}),
        ...(input.label !== undefined ? { label: input.label } : {}),
        cron_expr: cronExpr,
        next_run_at: nextRunAt,
        ...(input.companyId !== undefined ? { company_id: input.companyId } : {}),
        ...(input.payload !== undefined
          ? { payload: JSON.stringify(input.payload) as unknown as Record<string, unknown> }
          : {}),
        ...(input.maxAttempts !== undefined ? { max_attempts: input.maxAttempts } : {}),
        ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
        revision: existing.revision + 1,
        updated_by: actorId,
        updated_at: new Date(),
      })
      .where("id", "=", scheduleId)
      .execute();

    return this.getSchedule(scheduleId);
  }

  async deleteSchedule(scheduleId: string): Promise<void> {
    const existing = await this.db
      .selectFrom("_sys_scheduled_jobs")
      .select(["id", "package_managed"])
      .where("id", "=", scheduleId)
      .executeTakeFirst();

    if (!existing) {
      throw new JobError("SCHEDULE_NOT_FOUND", `Schedule "${scheduleId}" not found`, 404);
    }

    assertPackageItemUnlocked(existing.package_managed, "schedule");

    await this.db.deleteFrom("_sys_scheduled_jobs").where("id", "=", scheduleId).execute();
  }

  async runScheduleNow(scheduleId: string, actorId: string | null): Promise<JobDto> {
    const schedule = await this.db
      .selectFrom("_sys_scheduled_jobs")
      .selectAll()
      .where("id", "=", scheduleId)
      .executeTakeFirst();

    if (!schedule) {
      throw new JobError("SCHEDULE_NOT_FOUND", `Schedule "${scheduleId}" not found`, 404);
    }

    const enqueued = await JobService.enqueueJob(this.db, {
      kind: "scheduled_script",
      appId: schedule.app_id,
      scriptId: schedule.script_id,
      scheduledJobId: schedule.id,
      companyId: schedule.company_id,
      actorId: actorId ?? schedule.created_by,
      payload: schedule.payload,
      maxAttempts: schedule.max_attempts,
      runAt: new Date(),
    });

    return this.getJob(enqueued.id);
  }

  async listJobs(query: ListJobsQuery): Promise<JobListResponse> {
    let base = this.db
      .selectFrom("_sys_jobs as j")
      .leftJoin("_sys_scripts as s", "s.id", "j.script_id")
      .select([
        "j.id",
        "j.kind",
        "j.app_id",
        "j.script_id",
        "s.name as script_name",
        "j.scheduled_job_id",
        "j.company_id",
        "j.actor_id",
        "j.payload",
        "j.dedupe_key",
        "j.status",
        "j.attempts",
        "j.max_attempts",
        "j.run_at",
        "j.locked_at",
        "j.locked_by",
        "j.completed_at",
        "j.last_error",
        "j.result",
        "j.created_at",
        "j.updated_at",
      ]);

    if (query.appId !== undefined) {
      base = base.where("j.app_id", "=", query.appId);
    }
    if (query.status !== undefined) {
      base = base.where("j.status", "=", query.status);
    }
    if (query.kind !== undefined) {
      base = base.where("j.kind", "=", query.kind);
    }

    const rows = await base
      .orderBy("j.created_at", "desc")
      .orderBy("j.id", "asc")
      .limit(query.limit + 1)
      .offset(query.offset)
      .execute();

    const hasMore = rows.length > query.limit;
    const sliced = hasMore ? rows.slice(0, query.limit) : rows;

    let total: number | undefined;
    if (query.withTotal) {
      let countQuery = this.db
        .selectFrom("_sys_jobs")
        .select((eb) => eb.fn.countAll<number>().as("total"));
      if (query.appId !== undefined) {
        countQuery = countQuery.where("app_id", "=", query.appId);
      }
      if (query.status !== undefined) {
        countQuery = countQuery.where("status", "=", query.status);
      }
      if (query.kind !== undefined) {
        countQuery = countQuery.where("kind", "=", query.kind);
      }
      const countRow = await countQuery.executeTakeFirstOrThrow();
      total = Number(countRow.total);
    }

    return {
      data: sliced.map(toJobDto),
      page: {
        limit: query.limit,
        offset: query.offset,
        hasMore,
        ...(total !== undefined ? { total } : {}),
      },
    };
  }

  async getJob(jobId: string): Promise<JobDto> {
    if (!UUID_RE.test(jobId)) {
      throw new JobError("JOB_NOT_FOUND", `Job "${jobId}" not found`, 404);
    }

    const row = await this.db
      .selectFrom("_sys_jobs as j")
      .leftJoin("_sys_scripts as s", "s.id", "j.script_id")
      .select([
        "j.id",
        "j.kind",
        "j.app_id",
        "j.script_id",
        "s.name as script_name",
        "j.scheduled_job_id",
        "j.company_id",
        "j.actor_id",
        "j.payload",
        "j.dedupe_key",
        "j.status",
        "j.attempts",
        "j.max_attempts",
        "j.run_at",
        "j.locked_at",
        "j.locked_by",
        "j.completed_at",
        "j.last_error",
        "j.result",
        "j.created_at",
        "j.updated_at",
      ])
      .where("j.id", "=", jobId)
      .executeTakeFirst();

    if (!row) {
      throw new JobError("JOB_NOT_FOUND", `Job "${jobId}" not found`, 404);
    }

    return toJobDto(row);
  }

  async retryJob(jobId: string): Promise<JobDto> {
    const existing = await this.getJob(jobId);
    if (existing.status !== "failed" && existing.status !== "cancelled") {
      throw new JobError(
        "JOB_INVALID_STATE",
        `Cannot retry job in status "${existing.status}"`,
        409,
      );
    }

    const now = new Date();
    await this.db
      .updateTable("_sys_jobs")
      .set({
        status: "pending",
        attempts: 0,
        run_at: now,
        locked_at: null,
        locked_by: null,
        completed_at: null,
        last_error: null,
        updated_at: now,
      })
      .where("id", "=", jobId)
      .execute();

    return this.getJob(jobId);
  }

  async cancelJob(jobId: string): Promise<JobDto> {
    const existing = await this.getJob(jobId);
    if (existing.status !== "pending") {
      throw new JobError(
        "JOB_INVALID_STATE",
        `Cannot cancel job in status "${existing.status}"`,
        409,
      );
    }

    const now = new Date();
    await this.db
      .updateTable("_sys_jobs")
      .set({
        status: "cancelled",
        completed_at: now,
        updated_at: now,
      })
      .where("id", "=", jobId)
      .execute();

    return this.getJob(jobId);
  }
}
