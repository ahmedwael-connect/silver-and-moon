import type { AuthUser, ErrorResponse } from "@erp/shared";
import type { FastifyReply, FastifyRequest, preHandlerHookHandler } from "fastify";
import { timingSafeEqual } from "node:crypto";
import type { DevUserConfig } from "../config.js";

declare module "fastify" {
  interface FastifyRequest {
    user?: AuthUser;
    isDevUser?: boolean;
    devCompanyCodes?: string[];
  }
}

export interface AuthProvider {
  authenticate(request: FastifyRequest): Promise<AuthUser | null>;
}

interface TokenEntry {
  tokenBuffer: Buffer;
  user: AuthUser;
  companies?: string[];
}

function tokensMatch(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && timingSafeEqual(a, b);
}

// STUB: replace before any non-dev use
export class DevTokenAuthProvider implements AuthProvider {
  private readonly entries: TokenEntry[];

  constructor(devApiToken: string, devUsers: DevUserConfig[] = []) {
    this.entries = [
      {
        tokenBuffer: Buffer.from(devApiToken, "utf8"),
        user: { id: "dev-admin", roles: ["admin"] },
      },
      ...devUsers.map((u) => ({
        tokenBuffer: Buffer.from(u.token, "utf8"),
        user: { id: u.id, roles: [...u.roles] },
        ...(u.companies !== undefined ? { companies: [...u.companies] } : {}),
      })),
    ];
  }

  async authenticate(request: FastifyRequest): Promise<AuthUser | null> {
    const header = request.headers.authorization;
    if (typeof header !== "string" || !header.startsWith("Bearer ")) {
      return null;
    }

    const token = header.slice("Bearer ".length).trim();
    const tokenBuffer = Buffer.from(token, "utf8");

    for (const entry of this.entries) {
      if (tokensMatch(tokenBuffer, entry.tokenBuffer)) {
        request.isDevUser = true;
        if (entry.companies !== undefined) {
          request.devCompanyCodes = entry.companies;
        }
        return entry.user;
      }
    }

    return null;
  }
}

export function createAuthPreHandler(provider: AuthProvider): preHandlerHookHandler {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await provider.authenticate(request);
    if (!user) {
      const body: ErrorResponse = {
        error: {
          code: "UNAUTHORIZED",
          message: "Invalid or missing bearer token",
        },
      };
      return reply.status(401).send(body);
    }
    request.user = user;

    if (request.apiKeyScopes) {
      const method = request.method.toUpperCase();
      const routePattern = request.routeOptions?.url;
      const pathOnly = request.url.split("?")[0] ?? "";
      const isAggregatePost =
        method === "POST" &&
        (routePattern === "/data/:app/:model/aggregate" ||
          /^\/data\/[^/]+\/[^/]+\/aggregate$/.test(pathOnly));
      const requiredScope =
        method === "GET" || method === "HEAD" || isAggregatePost ? "read" : "write";
      if (!request.apiKeyScopes.includes(requiredScope)) {
        const body: ErrorResponse = {
          error: {
            code: "API_KEY_SCOPE_FORBIDDEN",
            message: `API key lacks required "${requiredScope}" scope`,
          },
        };
        return reply.status(403).send(body);
      }
    }
  };
}

export function requireRole(role: string): preHandlerHookHandler {
  return requireAnyRole([role]);
}

export function requireAnyRole(roles: readonly string[]): preHandlerHookHandler {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const userRoles = request.user?.roles ?? [];
    if (!request.user || !roles.some((role) => userRoles.includes(role))) {
      const body: ErrorResponse = {
        error: {
          code: "PERMISSION_DENIED",
          message: `One of roles [${roles.join(", ")}] is required`,
        },
      };
      return reply.status(403).send(body);
    }
  };
}
