import {
  type AggregateQueryInput,
  type AggregateResult,
  AggregateResultSchema,
  type CreateDashboardInput,
  type CreateModelIndexInput,
  type DashboardDto,
  DashboardDtoSchema,
  type DashboardListResponse,
  DashboardListResponseSchema,
  type ModelIndexDto,
  ModelIndexDtoSchema,
  type ModelIndexListResponse,
  ModelIndexListResponseSchema,
  type UpdateDashboardInput,
} from "@erp/shared";
import { apiRequest } from "./client.js";

export async function runAggregate(
  appApiName: string,
  modelApiName: string,
  input: AggregateQueryInput,
  companyId: string | null,
): Promise<AggregateResult> {
  return apiRequest<AggregateResult>(
    `/data/${encodeURIComponent(appApiName)}/${encodeURIComponent(modelApiName)}/aggregate`,
    {
      method: "POST",
      body: input,
      companyId,
      schema: AggregateResultSchema,
    },
  );
}

export async function listModelIndexes(modelId: string): Promise<ModelIndexListResponse> {
  return apiRequest<ModelIndexListResponse>(`/meta/models/${encodeURIComponent(modelId)}/indexes`, {
    schema: ModelIndexListResponseSchema,
  });
}

export async function createModelIndex(
  modelId: string,
  input: CreateModelIndexInput,
): Promise<ModelIndexDto> {
  return apiRequest<ModelIndexDto>(`/meta/models/${encodeURIComponent(modelId)}/indexes`, {
    method: "POST",
    body: input,
    schema: ModelIndexDtoSchema,
  });
}

export async function deleteModelIndex(modelId: string, indexId: string): Promise<void> {
  await apiRequest<undefined>(
    `/meta/models/${encodeURIComponent(modelId)}/indexes/${encodeURIComponent(indexId)}`,
    {
      method: "DELETE",
    },
  );
}

export async function listDashboards(appId?: string): Promise<DashboardListResponse> {
  const qs = appId ? `?appId=${encodeURIComponent(appId)}` : "";
  return apiRequest<DashboardListResponse>(`/meta/dashboards${qs}`, {
    schema: DashboardListResponseSchema,
  });
}

export async function getDashboard(dashboardId: string): Promise<DashboardDto> {
  return apiRequest<DashboardDto>(`/meta/dashboards/${encodeURIComponent(dashboardId)}`, {
    schema: DashboardDtoSchema,
  });
}

export async function createDashboard(input: CreateDashboardInput): Promise<DashboardDto> {
  return apiRequest<DashboardDto>("/meta/dashboards", {
    method: "POST",
    body: input,
    schema: DashboardDtoSchema,
  });
}

export async function updateDashboard(
  dashboardId: string,
  input: UpdateDashboardInput,
): Promise<DashboardDto> {
  return apiRequest<DashboardDto>(`/meta/dashboards/${encodeURIComponent(dashboardId)}`, {
    method: "PATCH",
    body: input,
    schema: DashboardDtoSchema,
  });
}

export async function deleteDashboard(dashboardId: string): Promise<void> {
  await apiRequest<undefined>(`/meta/dashboards/${encodeURIComponent(dashboardId)}`, {
    method: "DELETE",
  });
}

export async function listRuntimeDashboards(appId?: string): Promise<DashboardListResponse> {
  const qs = appId ? `?appId=${encodeURIComponent(appId)}` : "";
  return apiRequest<DashboardListResponse>(`/data/dashboards${qs}`, {
    schema: DashboardListResponseSchema,
  });
}
