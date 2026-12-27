import {
  type AppDto,
  AppDtoSchema,
  type ApplyModelChangeInput,
  ApplyModelChangeResultSchema,
  type ChangeLogEntryDto,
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
  STEP_CLASSES,
  type StepClass,
  type UpdateAppInput,
  type UpdateModelSettingsInput,
} from "@erp/shared";
import { z } from "zod";
import { apiRequest } from "./client";

const VALID_STEP_CLASSES = new Set<string>(STEP_CLASSES);

export function normalizeStepClass(raw: string | undefined): StepClass {
  if (raw && VALID_STEP_CLASSES.has(raw)) {
    return raw as StepClass;
  }
  return "needs_confirmation";
}

const TolerantPlanStepSchema = z.object({
  id: z.string().optional(),
  op: z.string(),
  targetFieldId: z.string().optional(),
  class: z.string().optional(),
  description: z.string().optional(),
  sql: z.array(z.string()).optional(),
  preflight: z
    .object({
      check: z.string(),
      passed: z.boolean(),
      affectedRows: z.number(),
      sampleRecordIds: z.array(z.string()),
    })
    .optional(),
  blockedReason: z.string().optional(),
  blockedCode: z.string().optional(),
});

const TolerantChangeLogEntrySchema = z
  .object({
    id: z.string(),
    appId: z.string().nullable().optional(),
    modelId: z.string().nullable().optional(),
    revisionFrom: z.number().optional(),
    revisionTo: z.number().optional(),
    planHash: z.string().optional(),
    highestClass: z.string().optional(),
    steps: z.array(TolerantPlanStepSchema).optional(),
    summary: z.string().optional(),
    appliedBy: z.string().nullable().optional(),
    appliedByName: z.string().nullable().optional(),
    appliedAt: z.string(),
  })
  .transform((entry): ChangeLogEntryDto => ({
    id: entry.id,
    appId: entry.appId ?? null,
    modelId: entry.modelId ?? null,
    revisionFrom: entry.revisionFrom ?? 0,
    revisionTo: entry.revisionTo ?? 0,
    planHash: entry.planHash ?? "",
    highestClass: normalizeStepClass(entry.highestClass),
    steps: (entry.steps ?? []).map((step, idx) => ({
      id: step.id ?? `step_${idx + 1}`,
      op: step.op,
      ...(step.targetFieldId !== undefined ? { targetFieldId: step.targetFieldId } : {}),
      class: normalizeStepClass(step.class),
      description: step.description ?? step.op,
      sql: step.sql ?? [],
      ...(step.preflight !== undefined ? { preflight: step.preflight } : {}),
      ...(step.blockedReason !== undefined ? { blockedReason: step.blockedReason } : {}),
    })),
    summary: entry.summary ?? entry.planHash ?? "",
    appliedBy: entry.appliedBy ?? null,
    ...(entry.appliedByName !== undefined ? { appliedByName: entry.appliedByName } : {}),
    appliedAt: entry.appliedAt,
  }));

const ModelChangesResponseSchema = z.array(TolerantChangeLogEntrySchema);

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
    schema: ModelChangesResponseSchema,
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
