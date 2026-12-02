import type { ApiKeyScope, AuthUser } from "@erp/shared";
import type { FastifyRequest } from "fastify";
import type { ApiKeyService } from "../integrations/api-keys.js";
import type { SessionService } from "./sessions.js";
import type { AuthProvider } from "./stub.js";

export const SESSION_COOKIE_NAME = "erp_session";

declare module "fastify" {
  interface FastifyRequest {
    sessionTokenHash?: string;
    authMethod?: "bearer" | "cookie" | "dev";
    apiKeyScopes?: ApiKeyScope[];
    apiKeyId?: string;
  }
}

export class SessionAuthProvider implements AuthProvider {
  constructor(
    private readonly sessions: SessionService,
    private readonly apiKeys?: ApiKeyService,
  ) {}

  async authenticate(request: FastifyRequest): Promise<AuthUser | null> {
    const authHeader = request.headers.authorization;
    if (typeof authHeader === "string") {
      if (!authHeader.startsWith("Bearer ")) {
        return null;
      }
      const token = authHeader.slice("Bearer ".length).trim();
      if (!token) {
        return null;
      }
      if (token.startsWith("smk_") && this.apiKeys) {
        const keyResult = await this.apiKeys.verifyApiKey(token);
        if (!keyResult) {
          return null;
        }
        request.authMethod = "bearer";
        request.apiKeyScopes = keyResult.scopes;
        request.apiKeyId = keyResult.keyId;
        return keyResult.user;
      }
      const found = await this.sessions.lookupSession(token);
      if (!found) {
        return null;
      }
      request.sessionTokenHash = found.tokenHash;
      request.authMethod = "bearer";
      return found.user;
    }

    const cookies = (request as { cookies?: Record<string, string | undefined> }).cookies;
    const cookieToken = cookies?.[SESSION_COOKIE_NAME];
    if (typeof cookieToken !== "string" || !cookieToken) {
      return null;
    }

    const found = await this.sessions.lookupSession(cookieToken);
    if (!found) {
      return null;
    }
    request.sessionTokenHash = found.tokenHash;
    request.authMethod = "cookie";
    return found.user;
  }
}

export class CompositeAuthProvider implements AuthProvider {
  constructor(
    private readonly devProvider: AuthProvider | null,
    private readonly sessionProvider: AuthProvider,
  ) {}

  async authenticate(request: FastifyRequest): Promise<AuthUser | null> {
    if (this.devProvider) {
      const devUser = await this.devProvider.authenticate(request);
      if (devUser) {
        request.authMethod = "dev";
        return devUser;
      }
    }
    return this.sessionProvider.authenticate(request);
  }
}
