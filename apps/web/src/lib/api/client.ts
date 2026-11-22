import type { ErrorDetail } from "@erp/shared";
import { z } from "zod";
import {
  ApiError,
  ContractError,
  NetworkError,
  NonJsonResponseError,
  TimeoutError,
} from "../errors/index.js";

const DEFAULT_TIMEOUT_MS = 15_000;

const ErrorEnvelopeSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z
      .array(
        z.object({
          field: z.string().optional(),
          code: z.string(),
          message: z.string(),
        }),
      )
      .optional(),
  }),
});

export interface ApiClientConfig {
  onUnauthorized?: () => void;
}

let unauthorizedHandler: (() => void) | undefined;
let unauthorizedInFlight = false;

export function configureApiClient(config: ApiClientConfig): void {
  unauthorizedHandler = config.onUnauthorized;
}

export function resetUnauthorizedCoalescer(): void {
  unauthorizedInFlight = false;
}

function notifyUnauthorizedOnce(): void {
  if (unauthorizedInFlight || !unauthorizedHandler) {
    return;
  }
  unauthorizedInFlight = true;
  try {
    unauthorizedHandler();
  } finally {
    // Allow future 401s on subsequent navigation/login cycles after microtask flush.
    queueMicrotask(() => {
      unauthorizedInFlight = false;
    });
  }
}

export function shouldAttachCompanyHeader(path: string): boolean {
  return path.startsWith("/data") || path.startsWith("/catalog");
}

function parseRetryAfter(headerValue: string | null): number | undefined {
  if (!headerValue) {
    return undefined;
  }
  const num = Number(headerValue.trim());
  return Number.isFinite(num) && num >= 0 ? Math.ceil(num) : undefined;
}

export interface ApiRequestOptions<T> {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  schema?: z.ZodType<T>;
  companyId?: string | null;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  timeoutMs?: number;
  skipUnauthorizedRedirect?: boolean;
}

export interface RawApiResult<T> {
  status: number;
  headers: Headers;
  data: T;
}

export async function apiRequestRaw<T>(
  path: string,
  options: ApiRequestOptions<T> = {},
): Promise<RawApiResult<T>> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const externalSignal = options.signal;
  const onExternalAbort = (): void => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timer);
      throw new DOMException("Aborted", "AbortError");
    }
    externalSignal.addEventListener("abort", onExternalAbort, { once: true });
  }

  const headers: Record<string, string> = {
    ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
    ...options.headers,
  };

  if (shouldAttachCompanyHeader(path) && options.companyId) {
    headers["X-Company-Id"] = options.companyId;
  }

  let response: Response;
  try {
    response = await fetch(path, {
      method: options.method ?? "GET",
      credentials: "same-origin",
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : null,
      signal: controller.signal,
    });
  } catch (err) {
    if (timedOut) {
      throw new TimeoutError();
    }
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    throw new NetworkError();
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener("abort", onExternalAbort);
    }
  }

  if (response.status === 304) {
    return {
      status: 304,
      headers: response.headers,
      data: undefined as T,
    };
  }

  const text = await response.text();
  let parsedJson: unknown;
  if (text.length > 0) {
    try {
      parsedJson = JSON.parse(text);
    } catch {
      throw new NonJsonResponseError(response.status);
    }
  } else {
    parsedJson = null;
  }

  if (!response.ok) {
    if (response.status === 401 && !options.skipUnauthorizedRedirect) {
      notifyUnauthorizedOnce();
    }

    const retryAfter = parseRetryAfter(response.headers.get("retry-after"));
    const requestId = response.headers.get("x-request-id") ?? undefined;
    const envelope = ErrorEnvelopeSchema.safeParse(parsedJson);
    if (envelope.success) {
      throw new ApiError(
        response.status,
        envelope.data.error.code,
        envelope.data.error.message,
        envelope.data.error.details as ErrorDetail[] | undefined,
        retryAfter,
        requestId,
      );
    }
    throw new ApiError(
      response.status,
      response.status >= 500 ? "INTERNAL_SERVER_ERROR" : "BAD_REQUEST",
      "Request failed",
      undefined,
      retryAfter,
      requestId,
    );
  }

  if (options.schema) {
    const validated = options.schema.safeParse(parsedJson);
    if (!validated.success) {
      throw new ContractError(validated.error.message);
    }
    return {
      status: response.status,
      headers: response.headers,
      data: validated.data,
    };
  }

  return {
    status: response.status,
    headers: response.headers,
    data: parsedJson as T,
  };
}

export async function apiRequest<T>(path: string, options: ApiRequestOptions<T> = {}): Promise<T> {
  const res = await apiRequestRaw(path, options);
  return res.data;
}
