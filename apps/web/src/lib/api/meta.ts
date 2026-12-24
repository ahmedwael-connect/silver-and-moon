import {
  type AppDto,
  AppDtoSchema,
  type ApplyModelChangeInput,
  ApplyModelChangeResultSchema,
  type ChangeLogEntryDto,
  ChangeLogEntryDtoSchema,
  type CreateAppInput,
  type CreateModelInput,
  type DesiredModelSpec,
  type MetaOverviewResponseDto,
  MetaOverviewResponseSchema,
  type ModelVerificationReport,
  ModelVerificationReportSchema,
  type ModelWithFieldsDto,
  ModelWithFieldsDtoSchema,
  type OneToManyWizardInput,
  type OneToManyWizardResult,
  OneToManyWizardResultSchema,
  type Plan,
  PlanSchema,
  type RenameAppInput,
  type UpdateAppInput,
  type UpdateModelSettingsInput,
} from "@erp/shared";
import { z } from "zod";
import { apiRequest } from "./client";

export type ApplyModelChangeResult = z.infer<typeof ApplyModelChangeResultSchema>;

export async function fetchMetaOverview(signal?: AbortSignal): Promise<MetaOverviewResponseDto> {
  return apiRequest<MetaOverviewResponseDto>("/meta/overview", {
    schema: MetaOverviewResponseSchema,
    ...(signal ? { signal } : {}),
  });
}

export async function createApp(input: CreateAppInput): Promise<AppDto> {
  return apiRequest<AppDto>("/meta/apps", {
    method: "POST",
    body: input,
    schema: AppDtoSchema,
  });
}

export async function renameApp(appId: string, input: RenameAppInput): Promise<AppDto> {
  return apiRequest<AppDto>(`/meta/apps/${encodeURIComponent(appId)}/rename`, {
    method: "POST",
    body: input,
    schema: AppDtoSchema,
  });
}

export async function updateApp(appId: string, input: UpdateAppInput): Promise<AppDto> {
  return apiRequest<AppDto>(`/meta/apps/${encodeURIComponent(appId)}`, {
    method: "PATCH",
    body: input,
    schema: AppDtoSchema,
  });
}

export async function createModel(
  appId: string,
  input: CreateModelInput,
): Promise<ModelWithFieldsDto> {
  return apiRequest<ModelWithFieldsDto>(`/meta/apps/${encodeURIComponent(appId)}/models`, {
    method: "POST",
    body: input,
    schema: ModelWithFieldsDtoSchema,
  });
}

export async function fetchModelDetail(
  modelId: string,
  signal?: AbortSignal,
): Promise<ModelWithFieldsDto> {
  return apiRequest<ModelWithFieldsDto>(`/meta/models/${encodeURIComponent(modelId)}`, {
    schema: ModelWithFieldsDtoSchema,
    ...(signal ? { signal } : {}),
  });
}

export async function verifyModel(
  modelId: string,
  signal?: AbortSignal,
): Promise<ModelVerificationReport> {
  return apiRequest<ModelVerificationReport>(`/meta/models/${encodeURIComponent(modelId)}/verify`, {
    schema: ModelVerificationReportSchema,
    ...(signal ? { signal } : {}),
  });
}

export async function fetchModelChanges(
  modelId: string,
  signal?: AbortSignal,
): Promise<ChangeLogEntryDto[]> {
  return apiRequest<ChangeLogEntryDto[]>(`/meta/models/${encodeURIComponent(modelId)}/changes`, {
    schema: z.array(ChangeLogEntryDtoSchema),
    ...(signal ? { signal } : {}),
  });
}

export async function planModelChange(
  modelId: string,
  desiredSpec: DesiredModelSpec,
): Promise<Plan> {
  return apiRequest<Plan>(`/meta/models/${encodeURIComponent(modelId)}/plan`, {
    method: "POST",
    body: desiredSpec,
    schema: PlanSchema,
  });
}

export async function applyModelChange(
  modelId: string,
  input: ApplyModelChangeInput,
): Promise<ApplyModelChangeResult> {
  return apiRequest<ApplyModelChangeResult>(`/meta/models/${encodeURIComponent(modelId)}/apply`, {
    method: "POST",
    body: input,
    schema: ApplyModelChangeResultSchema,
  });
}

export async function updateModelSettings(
  modelId: string,
  input: UpdateModelSettingsInput,
): Promise<ModelWithFieldsDto> {
  return apiRequest<ModelWithFieldsDto>(`/meta/models/${encodeURIComponent(modelId)}/settings`, {
    method: "PUT",
    body: input,
    schema: ModelWithFieldsDtoSchema,
  });
}

export async function runOneToManyWizard(
  modelId: string,
  input: OneToManyWizardInput,
): Promise<OneToManyWizardResult> {
  return apiRequest<OneToManyWizardResult>(
    `/meta/models/${encodeURIComponent(modelId)}/one-to-many-wizard`,
    {
      method: "POST",
      body: input,
      schema: OneToManyWizardResultSchema,
    },
  );
}
