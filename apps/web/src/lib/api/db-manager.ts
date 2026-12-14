import {
  type CreateDatabaseInput,
  CreateDatabaseResponseSchema,
  type DatabasePublicListResponseDto,
  DatabasePublicListResponseSchema,
  type DatabaseSummaryDto,
  DbManagerListResponseSchema,
  type DeleteDatabaseInput,
  type DeleteDatabaseResponseDto,
  DeleteDatabaseResponseSchema,
} from "@erp/shared";
import { apiRequest } from "./client.js";

export async function fetchPublicDatabases(
  signal?: AbortSignal,
): Promise<DatabasePublicListResponseDto> {
  return apiRequest("/db/list", {
    schema: DatabasePublicListResponseSchema,
    skipUnauthorizedRedirect: true,
    ...(signal ? { signal } : {}),
  });
}

export async function listManagedDatabases(masterPassword: string): Promise<DatabaseSummaryDto[]> {
  const res = await apiRequest("/db/manager/list", {
    method: "POST",
    body: { masterPassword },
    schema: DbManagerListResponseSchema,
    skipUnauthorizedRedirect: true,
  });
  return res.databases;
}

export async function createManagedDatabase(
  input: CreateDatabaseInput,
): Promise<DatabaseSummaryDto> {
  const res = await apiRequest("/db/manager/create", {
    method: "POST",
    body: input,
    schema: CreateDatabaseResponseSchema,
    skipUnauthorizedRedirect: true,
    timeoutMs: 60_000,
  });
  return res.database;
}

export async function deleteManagedDatabase(
  input: DeleteDatabaseInput,
): Promise<DeleteDatabaseResponseDto> {
  return apiRequest("/db/manager/delete", {
    method: "POST",
    body: input,
    schema: DeleteDatabaseResponseSchema,
    skipUnauthorizedRedirect: true,
  });
}
