import type { preHandlerHookHandler } from "fastify";
import { AuthError } from "./errors.js";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function createCsrfPreHandler(appOrigin?: string): preHandlerHookHandler {
  return async (request) => {
    if (!MUTATING_METHODS.has(request.method)) {
      return;
    }
    if (request.authMethod !== "cookie") {
      return;
    }
    const origin = request.headers.origin;
    if (!appOrigin || typeof origin !== "string" || origin !== appOrigin) {
      throw new AuthError("CSRF_REJECTED", "Invalid or missing Origin header");
    }
  };
}
