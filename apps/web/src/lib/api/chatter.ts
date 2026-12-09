import {
  type ActivityTypeDto,
  ActivityTypeDtoSchema,
  type ChatterMessageDto,
  ChatterMessageDtoSchema,
  type ChatterTimelineResponse,
  ChatterTimelineResponseSchema,
  type CompleteRecordActivityInput,
  type CreateActivityTypeInput,
  type CreateChatterNoteInput,
  type CreateRecordActivityInput,
  type MentionableUserDto,
  MentionableUserDtoSchema,
  type RecordActivityDto,
  RecordActivityDtoSchema,
  type UpdateActivityTypeInput,
} from "@erp/shared";
import { z } from "zod";
import { apiRequest } from "./client.js";

const ChatterMessageResponseSchema = z.object({ data: ChatterMessageDtoSchema });
const RecordActivitiesListResponseSchema = z.object({ data: z.array(RecordActivityDtoSchema) });
const RecordActivityResponseSchema = z.object({ data: RecordActivityDtoSchema });
const MentionableUsersResponseSchema = z.object({ data: z.array(MentionableUserDtoSchema) });
const ActivityTypesListResponseSchema = z.object({ data: z.array(ActivityTypeDtoSchema) });
const ActivityTypeResponseSchema = z.object({ data: ActivityTypeDtoSchema });
const OkResponseSchema = z.object({ ok: z.literal(true) });

export async function fetchChatterTimeline(
  app: string,
  model: string,
  recordId: string,
  companyId: string | null,
  signal?: AbortSignal,
): Promise<ChatterTimelineResponse> {
  return apiRequest(
    `/data/${encodeURIComponent(app)}/${encodeURIComponent(model)}/${encodeURIComponent(recordId)}/chatter`,
    {
      schema: ChatterTimelineResponseSchema,
      ...(companyId ? { companyId } : {}),
      ...(signal ? { signal } : {}),
    },
  );
}

export async function createChatterNote(
  app: string,
  model: string,
  recordId: string,
  input: CreateChatterNoteInput,
  companyId: string | null,
): Promise<ChatterMessageDto> {
  const res = await apiRequest(
    `/data/${encodeURIComponent(app)}/${encodeURIComponent(model)}/${encodeURIComponent(recordId)}/chatter/notes`,
    {
      method: "POST",
      body: input,
      schema: ChatterMessageResponseSchema,
      ...(companyId ? { companyId } : {}),
    },
  );
  return res.data;
}

export async function fetchRecordActivities(
  app: string,
  model: string,
  recordId: string,
  companyId: string | null,
  signal?: AbortSignal,
): Promise<RecordActivityDto[]> {
  const res = await apiRequest(
    `/data/${encodeURIComponent(app)}/${encodeURIComponent(model)}/${encodeURIComponent(recordId)}/activities`,
    {
      schema: RecordActivitiesListResponseSchema,
      ...(companyId ? { companyId } : {}),
      ...(signal ? { signal } : {}),
    },
  );
  return res.data;
}

export async function createRecordActivity(
  app: string,
  model: string,
  recordId: string,
  input: CreateRecordActivityInput,
  companyId: string | null,
): Promise<RecordActivityDto> {
  const res = await apiRequest(
    `/data/${encodeURIComponent(app)}/${encodeURIComponent(model)}/${encodeURIComponent(recordId)}/activities`,
    {
      method: "POST",
      body: input,
      schema: RecordActivityResponseSchema,
      ...(companyId ? { companyId } : {}),
    },
  );
  return res.data;
}

export async function completeRecordActivity(
  app: string,
  model: string,
  recordId: string,
  activityId: string,
  input: CompleteRecordActivityInput,
  companyId: string | null,
): Promise<RecordActivityDto> {
  const res = await apiRequest(
    `/data/${encodeURIComponent(app)}/${encodeURIComponent(model)}/${encodeURIComponent(recordId)}/activities/${encodeURIComponent(activityId)}/done`,
    {
      method: "POST",
      body: input,
      schema: RecordActivityResponseSchema,
      ...(companyId ? { companyId } : {}),
    },
  );
  return res.data;
}

export async function deleteRecordActivity(
  app: string,
  model: string,
  recordId: string,
  activityId: string,
  companyId: string | null,
): Promise<void> {
  await apiRequest(
    `/data/${encodeURIComponent(app)}/${encodeURIComponent(model)}/${encodeURIComponent(recordId)}/activities/${encodeURIComponent(activityId)}`,
    {
      method: "DELETE",
      schema: OkResponseSchema,
      ...(companyId ? { companyId } : {}),
    },
  );
}

export async function fetchMentionableUsers(
  companyId: string | null,
  signal?: AbortSignal,
): Promise<MentionableUserDto[]> {
  const res = await apiRequest("/data/mentionable-users", {
    schema: MentionableUsersResponseSchema,
    ...(companyId ? { companyId } : {}),
    ...(signal ? { signal } : {}),
  });
  return res.data;
}

export async function fetchModelActivityTypes(
  modelId: string,
  signal?: AbortSignal,
): Promise<ActivityTypeDto[]> {
  const res = await apiRequest(`/meta/models/${encodeURIComponent(modelId)}/activity-types`, {
    schema: ActivityTypesListResponseSchema,
    ...(signal ? { signal } : {}),
  });
  return res.data;
}

export async function createModelActivityType(
  modelId: string,
  input: CreateActivityTypeInput,
): Promise<ActivityTypeDto> {
  const res = await apiRequest(`/meta/models/${encodeURIComponent(modelId)}/activity-types`, {
    method: "POST",
    body: input,
    schema: ActivityTypeResponseSchema,
  });
  return res.data;
}

export async function updateModelActivityType(
  modelId: string,
  typeId: string,
  input: UpdateActivityTypeInput,
): Promise<ActivityTypeDto> {
  const res = await apiRequest(
    `/meta/models/${encodeURIComponent(modelId)}/activity-types/${encodeURIComponent(typeId)}`,
    {
      method: "PATCH",
      body: input,
      schema: ActivityTypeResponseSchema,
    },
  );
  return res.data;
}

export async function deleteModelActivityType(modelId: string, typeId: string): Promise<void> {
  await apiRequest(
    `/meta/models/${encodeURIComponent(modelId)}/activity-types/${encodeURIComponent(typeId)}`,
    {
      method: "DELETE",
      schema: OkResponseSchema,
    },
  );
}
