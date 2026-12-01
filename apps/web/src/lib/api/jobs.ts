import {
  type CreateScheduledJobInput,
  type JobDto,
  JobDtoSchema,
  type JobKind,
  type JobListResponse,
  JobListResponseSchema,
  type JobStatus,
  type ScheduledJobDto,
  ScheduledJobDtoSchema,
  type ScheduledJobListResponse,
  ScheduledJobListResponseSchema,
  type UpdateScheduledJobInput,
} from "@erp/shared";
import { z } from "zod";
import { apiRequest } from "./client";

const SingleScheduleResponseSchema = z.object({ data: ScheduledJobDtoSchema });
const SingleJobResponseSchema = z.object({ data: JobDtoSchema });

export interface ListSchedulesParams {
  appId?: string;
  enabled?: boolean;
}

export async function listSchedules(
  params?: ListSchedulesParams,
  signal?: AbortSignal,
): Promise<ScheduledJobDto[]> {
  const qs = new URLSearchParams();
  if (params?.appId) qs.set("appId", params.appId);
  if (params?.enabled !== undefined) qs.set("enabled", String(params.enabled));
  const suffix = qs.toString() ? `?${qs.toString()}` : "";

  const res = await apiRequest<ScheduledJobListResponse>(`/meta/schedules${suffix}`, {
    schema: ScheduledJobListResponseSchema,
    ...(signal ? { signal } : {}),
  });
  return res.data;
}

export async function createSchedule(input: CreateScheduledJobInput): Promise<ScheduledJobDto> {
  const res = await apiRequest<{ data: ScheduledJobDto }>("/meta/schedules", {
    method: "POST",
    body: input,
    schema: SingleScheduleResponseSchema,
  });
  return res.data;
}

export async function updateSchedule(
  scheduleId: string,
  input: UpdateScheduledJobInput,
): Promise<ScheduledJobDto> {
  const res = await apiRequest<{ data: ScheduledJobDto }>(
    `/meta/schedules/${encodeURIComponent(scheduleId)}`,
    {
      method: "PATCH",
      body: input,
      schema: SingleScheduleResponseSchema,
    },
  );
  return res.data;
}

export async function deleteSchedule(scheduleId: string): Promise<void> {
  await apiRequest<unknown>(`/meta/schedules/${encodeURIComponent(scheduleId)}`, {
    method: "DELETE",
  });
}

export async function runScheduleNow(scheduleId: string): Promise<JobDto> {
  const res = await apiRequest<{ data: JobDto }>(
    `/meta/schedules/${encodeURIComponent(scheduleId)}/run`,
    {
      method: "POST",
      schema: SingleJobResponseSchema,
    },
  );
  return res.data;
}

export interface ListJobsParams {
  appId?: string;
  status?: JobStatus;
  kind?: JobKind;
  limit?: number;
  offset?: number;
  withTotal?: boolean;
}

export async function listJobs(
  params?: ListJobsParams,
  signal?: AbortSignal,
): Promise<JobListResponse> {
  const qs = new URLSearchParams();
  if (params?.appId) qs.set("appId", params.appId);
  if (params?.status) qs.set("status", params.status);
  if (params?.kind) qs.set("kind", params.kind);
  if (params?.limit !== undefined) qs.set("limit", String(params.limit));
  if (params?.offset !== undefined) qs.set("offset", String(params.offset));
  if (params?.withTotal !== undefined) qs.set("withTotal", String(params.withTotal));
  const suffix = qs.toString() ? `?${qs.toString()}` : "";

  return apiRequest<JobListResponse>(`/admin/jobs${suffix}`, {
    schema: JobListResponseSchema,
    ...(signal ? { signal } : {}),
  });
}

export async function getJob(jobId: string, signal?: AbortSignal): Promise<JobDto> {
  const res = await apiRequest<{ data: JobDto }>(`/admin/jobs/${encodeURIComponent(jobId)}`, {
    schema: SingleJobResponseSchema,
    ...(signal ? { signal } : {}),
  });
  return res.data;
}

export async function retryJob(jobId: string): Promise<JobDto> {
  const res = await apiRequest<{ data: JobDto }>(`/admin/jobs/${encodeURIComponent(jobId)}/retry`, {
    method: "POST",
    schema: SingleJobResponseSchema,
  });
  return res.data;
}

export async function cancelJob(jobId: string): Promise<JobDto> {
  const res = await apiRequest<{ data: JobDto }>(
    `/admin/jobs/${encodeURIComponent(jobId)}/cancel`,
    {
      method: "POST",
      schema: SingleJobResponseSchema,
    },
  );
  return res.data;
}
