import type { AuthUser, ErrorResponse } from "@erp/shared";
import type { FastifyReply, FastifyRequest, preHandlerHookHandler } from "fastify";
import { timingSafeEqual } from "node:crypto";

declare module "fastify" {
  interface FastifyRequest {
    user?: AuthUser;
  }
}

export interface AuthProvider {
  authenticate(request: FastifyRequest): Promise<AuthUser | null>;
}

// STUB: replace before any non-dev use
export class DevTokenAuthProvider implements AuthProvider {
  private readonly expectedToken: Buffer;

  constructor(devApiToken: string) {
    this.expectedToken = Buffer.from(devApiToken, "utf8");
  }

  async authenticate(request: FastifyRequest): Promise<AuthUser | null> {
    const header = request.headers.authorization;
    if (typeof header !== "string" || !header.startsWith("Bearer ")) {
      return null;
    }

    const token = header.slice("Bearer ".length).trim();
    const tokenBuffer = Buffer.from(token, "utf8");
    if (tokenBuffer.length !== this.expectedToken.length) {
      return null;
    }

    if (!timingSafeEqual(tokenBuffer, this.expectedToken)) {
      return null;
    }

    return { id: "dev-admin", roles: ["admin"] };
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
  };
}
