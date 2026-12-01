import {
  CreateScheduledJobInputSchema,
  JOB_KINDS,
  JOB_STATUSES,
  UpdateScheduledJobInputSchema,
} from "@erp/shared";
import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import { z } from "zod";
import type { DbClient } from "../db/client.js";
import { JobService } from "../jobs/service.js";

const ListSchedulesQuerySchema = z.object({
  appId: z.string().min(1).optional(),
  enabled: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === "true")),
});

const ListJobsQuerySchema = z.object({
  appId: z.string().min(1).optional(),
  status: z.enum(JOB_STATUSES).optional(),
  kind: z.enum(JOB_KINDS).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  withTotal: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v !== "false"),
});

export async function registerJobRoutes(
  app: FastifyInstance,
  db: DbClient,
  adminPreHandlers: preHandlerHookHandler[],
): Promise<void> {
  const jobService = new JobService(db);

  app.get("/meta/schedules", { preHandler: adminPreHandlers }, async (request) => {
    const query = ListSchedulesQuerySchema.parse(request.query);
    const data = await jobService.listSchedules({
      ...(query.appId !== undefined ? { appId: query.appId } : {}),
      ...(query.enabled !== undefined ? { enabled: query.enabled } : {}),
    });
    return { data };
  });

  app.post("/meta/schedules", { preHandler: adminPreHandlers }, async (request, reply) => {
    const input = CreateScheduledJobInputSchema.parse(request.body);
    const created = await jobService.createSchedule(input, request.user?.id ?? null);
    return reply.status(201).send({ data: created });
  });

  app.get<{ Params: { scheduleId: string } }>(
    "/meta/schedules/:scheduleId",
    { preHandler: adminPreHandlers },
    async (request) => {
      const data = await jobService.getSchedule(request.params.scheduleId);
      return { data };
    },
  );

  app.patch<{ Params: { scheduleId: string } }>(
    "/meta/schedules/:scheduleId",
    { preHandler: adminPreHandlers },
    async (request) => {
      const input = UpdateScheduledJobInputSchema.parse(request.body);
      const data = await jobService.updateSchedule(
        request.params.scheduleId,
        input,
        request.user?.id ?? null,
      );
      return { data };
    },
  );

  app.delete<{ Params: { scheduleId: string } }>(
    "/meta/schedules/:scheduleId",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      await jobService.deleteSchedule(request.params.scheduleId);
      return reply.status(204).send();
    },
  );

  app.post<{ Params: { scheduleId: string } }>(
    "/meta/schedules/:scheduleId/run",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      const job = await jobService.runScheduleNow(
        request.params.scheduleId,
        request.user?.id ?? null,
      );
      return reply.status(201).send({ data: job });
    },
  );

  app.get("/admin/jobs", { preHandler: adminPreHandlers }, async (request) => {
    const query = ListJobsQuerySchema.parse(request.query);
    return jobService.listJobs({
      ...(query.appId !== undefined ? { appId: query.appId } : {}),
      ...(query.status !== undefined ? { status: query.status } : {}),
      ...(query.kind !== undefined ? { kind: query.kind } : {}),
      limit: query.limit,
      offset: query.offset,
      withTotal: query.withTotal,
    });
  });

  app.get<{ Params: { jobId: string } }>(
    "/admin/jobs/:jobId",
    { preHandler: adminPreHandlers },
    async (request) => {
      const data = await jobService.getJob(request.params.jobId);
      return { data };
    },
  );

  app.post<{ Params: { jobId: string } }>(
    "/admin/jobs/:jobId/retry",
    { preHandler: adminPreHandlers },
    async (request) => {
      const data = await jobService.retryJob(request.params.jobId);
      return { data };
    },
  );

  app.post<{ Params: { jobId: string } }>(
    "/admin/jobs/:jobId/cancel",
    { preHandler: adminPreHandlers },
    async (request) => {
      const data = await jobService.cancelJob(request.params.jobId);
      return { data };
    },
  );
}
