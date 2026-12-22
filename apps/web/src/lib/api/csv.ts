import {
  type ArchivedFilter,
  type CsvImportResult,
  CsvImportResultSchema,
  type FilterNode,
  type ImportColumnMapping,
  type ImportPreviewResult,
  ImportPreviewResultSchema,
} from "@erp/shared";
import { z } from "zod";
import { ApiError, ContractError, NetworkError, NonJsonResponseError } from "../errors/index.js";

const ErrorEnvelopeSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
  }),
});

export interface ExportCsvParams {
  companyId: string | null;
  app: string;
  model: string;
  filter?: FilterNode | null;
  sort?: string;
  fields?: readonly string[];
  archived?: ArchivedFilter;
  lang?: "en" | "ar";
}

export interface PreviewImportParams {
  companyId: string | null;
  app: string;
  model: string;
  file: File;
}

export interface ImportCsvParams {
  companyId: string | null;
  app: string;
  model: string;
  file: File;
  dryRun: boolean;
  mapping?: ImportColumnMapping;
  upsertKey?: string;
}

async function parseErrorResponse(response: Response): Promise<never> {
  const text = await response.text();
  let parsed: unknown;
  if (text.length > 0) {
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new NonJsonResponseError(response.status);
    }
  }
  const errEnvelope = ErrorEnvelopeSchema.safeParse(parsed);
  if (errEnvelope.success) {
    throw new ApiError(
      response.status,
      errEnvelope.data.error.code,
      errEnvelope.data.error.message,
    );
  }
  throw new ApiError(response.status, "INTERNAL_ERROR", response.statusText || "Request failed");
}

function parseFilenameFromDisposition(header: string | null, fallback: string): string {
  if (!header) return fallback;
  const match = /filename="?([^";\r\n]+)"?/i.exec(header);
  return match?.[1] ? match[1] : fallback;
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  if (typeof document === "undefined" || typeof URL.createObjectURL !== "function") {
    return;
  }
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export async function exportRecordsCsv(
  params: ExportCsvParams,
): Promise<{ blob: Blob; filename: string }> {
  const search = new URLSearchParams();
  if (params.filter) {
    search.set("filter", JSON.stringify(params.filter));
  }
  if (params.sort) {
    search.set("sort", params.sort);
  }
  if (params.fields && params.fields.length > 0) {
    search.set("fields", params.fields.join(","));
  }
  if (params.archived) {
    search.set("archived", params.archived);
  }

  const qs = search.toString();
  const basePath = `/data/${encodeURIComponent(params.app)}/${encodeURIComponent(params.model)}/export.csv`;
  const url = qs.length > 0 ? `${basePath}?${qs}` : basePath;

  const headers: Record<string, string> = {};
  if (params.companyId) {
    headers["X-Company-Id"] = params.companyId;
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method: "GET",
      credentials: "include",
      headers,
    });
  } catch (err) {
    throw new NetworkError(err instanceof Error ? err.message : undefined);
  }

  if (!response.ok) {
    return parseErrorResponse(response);
  }

  const blob = await response.blob();
  const filename = parseFilenameFromDisposition(
    response.headers.get("content-disposition"),
    `${params.model}-export.csv`,
  );
  triggerBlobDownload(blob, filename);
  return { blob, filename };
}

export async function exportRecordsXlsx(
  params: ExportCsvParams,
): Promise<{ blob: Blob; filename: string }> {
  const search = new URLSearchParams();
  if (params.filter) {
    search.set("filter", JSON.stringify(params.filter));
  }
  if (params.sort) {
    search.set("sort", params.sort);
  }
  if (params.fields && params.fields.length > 0) {
    search.set("fields", params.fields.join(","));
  }
  if (params.archived) {
    search.set("archived", params.archived);
  }
  if (params.lang) {
    search.set("lang", params.lang);
  }

  const qs = search.toString();
  const basePath = `/data/${encodeURIComponent(params.app)}/${encodeURIComponent(params.model)}/export.xlsx`;
  const url = qs.length > 0 ? `${basePath}?${qs}` : basePath;

  const headers: Record<string, string> = {};
  if (params.companyId) {
    headers["X-Company-Id"] = params.companyId;
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method: "GET",
      credentials: "include",
      headers,
    });
  } catch (err) {
    throw new NetworkError(err instanceof Error ? err.message : undefined);
  }

  if (!response.ok) {
    return parseErrorResponse(response);
  }

  const blob = await response.blob();
  const filename = parseFilenameFromDisposition(
    response.headers.get("content-disposition"),
    `${params.model}-export.xlsx`,
  );
  triggerBlobDownload(blob, filename);
  return { blob, filename };
}

export async function previewImportFile(params: PreviewImportParams): Promise<ImportPreviewResult> {
  const formData = new FormData();
  formData.append("file", params.file);

  const headers: Record<string, string> = {};
  if (params.companyId) {
    headers["X-Company-Id"] = params.companyId;
  }

  const url = `/data/${encodeURIComponent(params.app)}/${encodeURIComponent(params.model)}/import/preview`;

  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      credentials: "include",
      headers,
      body: formData,
    });
  } catch (err) {
    throw new NetworkError(err instanceof Error ? err.message : undefined);
  }

  if (!response.ok) {
    return parseErrorResponse(response);
  }

  const text = await response.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new NonJsonResponseError(response.status);
  }

  const validated = ImportPreviewResultSchema.safeParse(parsed);
  if (!validated.success) {
    throw new ContractError(validated.error.message);
  }
  return validated.data;
}

export async function importRecordsCsv(params: ImportCsvParams): Promise<CsvImportResult> {
  const formData = new FormData();
  formData.append("file", params.file);
  if (params.mapping) {
    formData.append("mapping", JSON.stringify(params.mapping));
  }
  if (params.upsertKey) {
    formData.append("upsertKey", params.upsertKey);
  }

  const headers: Record<string, string> = {};
  if (params.companyId) {
    headers["X-Company-Id"] = params.companyId;
  }

  const url = `/data/${encodeURIComponent(params.app)}/${encodeURIComponent(params.model)}/import?dryRun=${params.dryRun ? "true" : "false"}`;

  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      credentials: "include",
      headers,
      body: formData,
    });
  } catch (err) {
    throw new NetworkError(err instanceof Error ? err.message : undefined);
  }

  const text = await response.text();
  let parsed: unknown;
  if (text.length > 0) {
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new NonJsonResponseError(response.status);
    }
  }

  // On 400 IMPORT_VALIDATION_FAILED, server includes full CsvImportResult alongside error envelope.
  if (response.status === 400) {
    const resultParsed = CsvImportResultSchema.safeParse(parsed);
    if (resultParsed.success) {
      return resultParsed.data;
    }
  }

  if (!response.ok) {
    const errEnvelope = ErrorEnvelopeSchema.safeParse(parsed);
    if (errEnvelope.success) {
      throw new ApiError(
        response.status,
        errEnvelope.data.error.code,
        errEnvelope.data.error.message,
      );
    }
    throw new ApiError(response.status, "INTERNAL_ERROR", response.statusText || "Request failed");
  }

  const validated = CsvImportResultSchema.safeParse(parsed);
  if (!validated.success) {
    throw new ContractError(validated.error.message);
  }
  return validated.data;
}
