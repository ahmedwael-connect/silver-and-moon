import {
  type AuthUser,
  ChangeOwnPasswordInputSchema,
  type UserSessionListResponse,
} from "@erp/shared";
import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import { z } from "zod";
import { AuthError } from "../auth/errors.js";
import type { AuthEventLogger } from "../auth/events.js";
import { SESSION_COOKIE_NAME } from "../auth/provider.js";
import { deriveSessionId, type SessionService } from "../auth/sessions.js";
import type { LoginThrottleService } from "../auth/throttle.js";
import type { UserService } from "../auth/users.js";

const SessionParamsSchema = z.object({
  sessionId: z.string().min(1).max(128),
});

export interface MeRoutesDeps {
  sessionService: SessionService;
  userService: UserService;
  throttleService: LoginThrottleService;
  eventLogger: AuthEventLogger;
  cookieSecure: boolean;
}

export async function registerMeRoutes(
  app: FastifyInstance,
  authPreHandler: preHandlerHookHandler,
  authedCsrfPreHandlers: preHandlerHookHandler[],
  deps: MeRoutesDeps,
): Promise<void> {
  app.get("/me", { preHandler: authPreHandler }, async (request): Promise<AuthUser> => {
    if (!request.user) {
      throw new Error("Authenticated user missing on request");
    }
    return request.user;
  });

  app.get(
    "/me/sessions",
    { preHandler: authPreHandler },
    async (request): Promise<UserSessionListResponse> => {
      if (!request.user) {
        throw new Error("Authenticated user missing on request");
      }
      if (request.isDevUser) {
        return { data: [] };
      }
      const sessions = await deps.sessionService.listActiveUserSessions(
        request.user.id,
        request.sessionTokenHash,
      );
      return { data: sessions };
    },
  );

  app.delete(
    "/me/sessions/others",
    { preHandler: authedCsrfPreHandlers },
    async (request, reply) => {
      if (!request.user || request.isDevUser || !request.sessionTokenHash) {
        return reply.status(401).send({ error: { code: "UNAUTHORIZED", message: "Unauthorized" } });
      }
      const revokedCount = await deps.sessionService.revokeOtherUserSessions(
        request.user.id,
        request.sessionTokenHash,
      );
      await deps.eventLogger.record({
        event: "sessions_revoked",
        userId: request.user.id,
        email: request.user.email ?? null,
        ip: request.ip,
        userAgent: request.headers["user-agent"] ?? null,
        detail: { count: revokedCount },
      });
      return reply.status(200).send({ ok: true, revokedCount });
    },
  );

  app.delete(
    "/me/sessions/:sessionId",
    { preHandler: authedCsrfPreHandlers },
    async (request, reply) => {
      if (!request.user || request.isDevUser) {
        throw new AuthError("SESSION_NOT_FOUND", "Session not found");
      }
      const { sessionId } = SessionParamsSchema.parse(request.params);
      const deleted = await deps.sessionService.revokeUserSessionById(request.user.id, sessionId);
      if (!deleted) {
        throw new AuthError("SESSION_NOT_FOUND", "Session not found");
      }
      await deps.eventLogger.record({
        event: "sessions_revoked",
        userId: request.user.id,
        email: request.user.email ?? null,
        ip: request.ip,
        userAgent: request.headers["user-agent"] ?? null,
        detail: { count: 1 },
      });
      if (request.sessionTokenHash && deriveSessionId(request.sessionTokenHash) === sessionId) {
        reply.clearCookie(SESSION_COOKIE_NAME, {
          httpOnly: true,
          sameSite: "strict",
          path: "/",
          secure: deps.cookieSecure,
        });
      }
      return reply.status(200).send({ ok: true });
    },
  );

  app.post("/me/password", { preHandler: authedCsrfPreHandlers }, async (request, reply) => {
    const body = ChangeOwnPasswordInputSchema.parse(request.body);
    const user = request.user;
    if (!user || request.isDevUser) {
      return reply.status(401).send({ error: { code: "UNAUTHORIZED", message: "Unauthorized" } });
    }

    const throttleEmail = user.email ?? user.id;
    await deps.throttleService.assertNotLocked(throttleEmail, request.ip);

    try {
      await deps.userService.changePassword(user.id, body.currentPassword, body.newPassword);
    } catch (err) {
      if (
        typeof err === "object" &&
        err !== null &&
        "code" in err &&
        (err as { code: unknown }).code === "INVALID_CREDENTIALS"
      ) {
        await deps.throttleService.recordFailure(throttleEmail, request.ip);
      }
      throw err;
    }

    await deps.throttleService.reset(throttleEmail, request.ip);
    const rotated = await deps.sessionService.createSession(user.id, {
      ip: request.ip,
      userAgent: request.headers["user-agent"] ?? null,
    });
    reply.setCookie(SESSION_COOKIE_NAME, rotated.token, {
      httpOnly: true,
      sameSite: "strict",
      path: "/",
      secure: deps.cookieSecure,
    });
    await deps.eventLogger.record({
      event: "password_changed",
      userId: user.id,
      email: user.email ?? null,
      ip: request.ip,
      userAgent: request.headers["user-agent"] ?? null,
    });
    return reply.status(200).send({ ok: true });
  });
}
