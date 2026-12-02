import type { ApiKeyDto, WebhookEvent } from "@erp/shared";

export type ApiKeyStatus = "active" | "revoked" | "expired";

export function getApiKeyStatus(
  key: Pick<ApiKeyDto, "revokedAt" | "expiresAt">,
  nowMs: number = Date.now(),
): ApiKeyStatus {
  if (key.revokedAt) {
    return "revoked";
  }
  if (key.expiresAt) {
    const expMs = Date.parse(key.expiresAt);
    if (Number.isFinite(expMs) && expMs <= nowMs) {
      return "expired";
    }
  }
  return "active";
}

const API_NAME_RE = /^[a-z][a-z0-9_]{0,62}$/;

export function validateWebhookForm(input: {
  name: string;
  label: string;
  url: string;
  events: WebhookEvent[];
}): { ok: true } | { ok: false; field: "name" | "label" | "url" | "events"; errorKey: string } {
  const name = input.name.trim();
  if (!API_NAME_RE.test(name)) {
    return {
      ok: false,
      field: "name",
      errorKey: "settings.integrations.webhooks.validation.invalidName",
    };
  }
  if (input.label.trim().length === 0) {
    return {
      ok: false,
      field: "label",
      errorKey: "settings.integrations.webhooks.validation.labelRequired",
    };
  }
  try {
    const parsed = new URL(input.url.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return {
        ok: false,
        field: "url",
        errorKey: "settings.integrations.webhooks.validation.invalidUrl",
      };
    }
  } catch {
    return {
      ok: false,
      field: "url",
      errorKey: "settings.integrations.webhooks.validation.invalidUrl",
    };
  }
  if (input.events.length === 0) {
    return {
      ok: false,
      field: "events",
      errorKey: "settings.integrations.webhooks.validation.eventsRequired",
    };
  }
  return { ok: true };
}

export interface OpenApiEndpointSummary {
  method: string;
  path: string;
  summary: string;
  tag: string;
}

const HTTP_METHOD_ORDER = ["GET", "POST", "PUT", "PATCH", "DELETE"];

export function extractOpenApiEndpoints(spec: Record<string, unknown>): OpenApiEndpointSummary[] {
  const pathsRaw = spec.paths;
  if (typeof pathsRaw !== "object" || pathsRaw === null || Array.isArray(pathsRaw)) {
    return [];
  }

  const endpoints: OpenApiEndpointSummary[] = [];
  for (const [pathKey, pathItem] of Object.entries(pathsRaw)) {
    if (typeof pathItem !== "object" || pathItem === null || Array.isArray(pathItem)) {
      continue;
    }
    for (const [methodKey, op] of Object.entries(pathItem)) {
      const upperMethod = methodKey.toUpperCase();
      if (!HTTP_METHOD_ORDER.includes(upperMethod)) continue;
      if (typeof op !== "object" || op === null || Array.isArray(op)) continue;
      const opObj = op as Record<string, unknown>;
      const summary = typeof opObj.summary === "string" ? opObj.summary : "";
      const tags = Array.isArray(opObj.tags) ? opObj.tags : [];
      const tag = typeof tags[0] === "string" ? tags[0] : "";
      endpoints.push({
        method: upperMethod,
        path: pathKey,
        summary,
        tag,
      });
    }
  }

  return endpoints.sort((a, b) => {
    const pathCmp = a.path.localeCompare(b.path);
    if (pathCmp !== 0) return pathCmp;
    return HTTP_METHOD_ORDER.indexOf(a.method) - HTTP_METHOD_ORDER.indexOf(b.method);
  });
}

export function filterOpenApiEndpoints(
  endpoints: OpenApiEndpointSummary[],
  query: string,
): OpenApiEndpointSummary[] {
  const q = query.trim().toLowerCase();
  if (!q) return endpoints;
  return endpoints.filter(
    (ep) =>
      ep.path.toLowerCase().includes(q) ||
      ep.method.toLowerCase().includes(q) ||
      ep.summary.toLowerCase().includes(q) ||
      ep.tag.toLowerCase().includes(q),
  );
}
