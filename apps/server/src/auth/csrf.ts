import type { preHandlerHookHandler } from "fastify";
import { isValidTenantDbName } from "../db/pool-registry.js";
import { AuthError } from "./errors.js";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export interface CsrfPreHandlerOptions {
  subdomainRouting?: boolean;
  isVisibleDb?: (dbName: string) => Promise<boolean>;
}

async function isAllowedOrigin(
  origin: string,
  appOrigin: string,
  options?: CsrfPreHandlerOptions,
): Promise<boolean> {
  if (origin === appOrigin) {
    return true;
  }
  if (!options?.subdomainRouting) {
    return false;
  }
  let originUrl: URL;
  let baseUrl: URL;
  try {
    originUrl = new URL(origin);
    baseUrl = new URL(appOrigin);
  } catch {
    return false;
  }
  if (originUrl.protocol !== baseUrl.protocol || originUrl.port !== baseUrl.port) {
    return false;
  }
  const baseHost = baseUrl.hostname.toLowerCase();
  const originHost = originUrl.hostname.toLowerCase();
  if (!originHost.endsWith(`.${baseHost}`)) {
    return false;
  }
  const sub = originHost.slice(0, -(baseHost.length + 1));
  if (sub.length === 0 || sub.includes(".") || !isValidTenantDbName(sub)) {
    return false;
  }
  if (options.isVisibleDb) {
    return options.isVisibleDb(sub);
  }
  return true;
}

export function createCsrfPreHandler(
  appOrigin?: string,
  options?: CsrfPreHandlerOptions,
): preHandlerHookHandler {
  return async (request) => {
    if (!MUTATING_METHODS.has(request.method)) {
      return;
    }
    if (request.authMethod !== "cookie") {
      return;
    }
    const origin = request.headers.origin;
    if (!appOrigin || typeof origin !== "string") {
      throw new AuthError("CSRF_REJECTED", "Invalid or missing Origin header");
    }
    const allowed = await isAllowedOrigin(origin, appOrigin, options);
    if (!allowed) {
      throw new AuthError("CSRF_REJECTED", "Invalid or missing Origin header");
    }
  };
}
