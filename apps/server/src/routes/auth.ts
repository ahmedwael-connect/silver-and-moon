import { LoginInputSchema } from "@erp/shared";
import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import { z } from "zod";
import type { CompanyService } from "../auth/companies.js";
import { canUserUseDevMode } from "../auth/role-capabilities.js";
import type { DbClient } from "../db/client.js";
import { DbManagerError } from "../db/errors.js";
import type { DbManagerService } from "../db/manager.js";
import { type DbPoolRegistry, extractDbNameFromUrl } from "../db/pool-registry.js";
import type { AuthEventLogger } from "../auth/events.js";
import type { AuthLoginService } from "../auth/login.js";
import { SESSION_COOKIE_NAME } from "../auth/provider.js";
import type { SessionService } from "../auth/sessions.js";
import type { LoginThrottleService } from "../auth/throttle.js";
import type { UserService } from "../auth/users.js";

const ChangePasswordBodySchema = z.object({
  currentPassword: z.string().min(1, "Current password is required"),
  newPassword: z.string(),
});

export interface AuthRoutesDeps {
  loginService: AuthLoginService;
  sessionService: SessionService;
  userService: UserService;
  throttleService: LoginThrottleService;
  eventLogger: AuthEventLogger;
  companyService: CompanyService;
  db: DbClient;
  cookieSecure: boolean;
  poolRegistry?: DbPoolRegistry;
  dbManager?: DbManagerService;
}

export async function registerAuthRoutes(
  app: FastifyInstance,
  authPreHandlers: preHandlerHookHandler[],
  authReadOnlyPreHandler: preHandlerHookHandler,
  deps: AuthRoutesDeps,
): Promise<void> {
  app.post("/auth/login", async (request, reply) => {
    const body = LoginInputSchema.parse(request.body);
    const meta = {
      ip: request.ip,
      userAgent: request.headers["user-agent"] ?? null,
    };

    let result: Awaited<ReturnType<AuthLoginService["login"]>>;
    if (body.database && deps.poolRegistry) {
      if (deps.dbManager && !(await deps.dbManager.isVisibleDatabase(body.database))) {
        throw new DbManagerError("DB_NOT_FOUND", `Database "${body.database}" was not found`);
      }
      const targetDb = body.database;
      result = await deps.poolRegistry.runWithDb(targetDb, () =>
        deps.loginService.login(body.email, body.password, meta),
      );
      reply.setCookie("sm_db", targetDb, {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        secure: deps.cookieSecure,
      });
    } else {
      result = await deps.loginService.login(body.email, body.password, meta);
    }

    reply.setCookie(SESSION_COOKIE_NAME, result.token, {
      httpOnly: true,
      sameSite: "strict",
      path: "/",
      secure: deps.cookieSecure,
    });

    return reply.status(200).send(result);
  });

  app.post("/auth/logout", { preHandler: authPreHandlers }, async (request, reply) => {
    if (request.sessionTokenHash) {
      await deps.sessionService.revokeSession(request.sessionTokenHash);
    }
    await deps.eventLogger.record({
      event: "logout",
      userId: request.isDevUser ? null : (request.user?.id ?? null),
      email: request.user?.email ?? null,
      ip: request.ip,
      userAgent: request.headers["user-agent"] ?? null,
      ...(request.isDevUser ? { detail: { actorId: request.user?.id ?? null } } : {}),
    });
    reply.clearCookie(SESSION_COOKIE_NAME, {
      httpOnly: true,
      sameSite: "strict",
      path: "/",
      secure: deps.cookieSecure,
    });
    reply.clearCookie("sm_db", {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      secure: deps.cookieSecure,
    });
    return reply.status(200).send({ ok: true });
  });

  app.post("/auth/logout-all", { preHandler: authPreHandlers }, async (request, reply) => {
    if (request.user && !request.isDevUser) {
      await deps.sessionService.revokeAllUserSessions(request.user.id);
    }
    await deps.eventLogger.record({
      event: "logout_all",
      userId: request.isDevUser ? null : (request.user?.id ?? null),
      email: request.user?.email ?? null,
      ip: request.ip,
      userAgent: request.headers["user-agent"] ?? null,
      ...(request.isDevUser ? { detail: { actorId: request.user?.id ?? null } } : {}),
    });
    reply.clearCookie(SESSION_COOKIE_NAME, {
      httpOnly: true,
      sameSite: "strict",
      path: "/",
      secure: deps.cookieSecure,
    });
    reply.clearCookie("sm_db", {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      secure: deps.cookieSecure,
    });
    return reply.status(200).send({ ok: true });
  });

  app.get("/auth/me", { preHandler: authReadOnlyPreHandler }, async (request) => {
    const user = request.user;
    if (!user) {
      return user;
    }
    const companies = request.isDevUser
      ? await deps.companyService.listDevUserCompanies(request.devCompanyCodes)
      : await deps.companyService.listUserCompanies(user.id);
    const canUseDevMode = await canUserUseDevMode(deps.db, user.roles);
    const registryDbName = deps.poolRegistry?.getActiveDbName();
    const database =
      deps.poolRegistry?.hasBaseDatabaseUrl() && registryDbName
        ? registryDbName
        : registryDbName && registryDbName !== "default"
          ? registryDbName
          : ((process.env.DATABASE_URL ? extractDbNameFromUrl(process.env.DATABASE_URL) : null) ??
            registryDbName);
    return {
      ...user,
      companies,
      canUseDevMode,
      ...(database ? { database } : {}),
    };
  });

  app.post("/auth/change-password", { preHandler: authPreHandlers }, async (request, reply) => {
    const body = ChangePasswordBodySchema.parse(request.body);
    const user = request.user;
    if (!user || request.isDevUser) {
      return reply.status(401).send({ error: { code: "UNAUTHORIZED", message: "Unauthorized" } });
    }

    const throttleEmail = user.email ?? user.id;
    await deps.throttleService.assertNotLocked(throttleEmail, request.ip);

    try {
      await deps.userService.changePassword(
        user.id,
        body.currentPassword,
        body.newPassword,
        request.sessionTokenHash,
      );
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
