import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import { z } from "zod";
import type { AuthEventLogger } from "../auth/events.js";
import { CreateUserInputSchema, UpdateUserInputSchema, type UserService } from "../auth/users.js";

const ResetPasswordBodySchema = z.object({
  newPassword: z.string(),
});

export async function registerAdminUserRoutes(
  app: FastifyInstance,
  adminPreHandlers: preHandlerHookHandler[],
  users: UserService,
  eventLogger: AuthEventLogger,
): Promise<void> {
  app.post("/admin/users", { preHandler: adminPreHandlers }, async (request, reply) => {
    const input = CreateUserInputSchema.parse(request.body);
    const created = await users.createUser(input);
    await eventLogger.record({
      event: "user_created",
      userId: created.id,
      email: created.email,
      ip: request.ip,
      userAgent: request.headers["user-agent"] ?? null,
      detail: { actorId: request.user?.id ?? null },
    });
    return reply.status(201).send({ data: created });
  });

  app.get("/admin/users", { preHandler: adminPreHandlers }, async (request) => {
    return users.listAdminUsers(request.query);
  });

  app.get<{ Params: { id: string } }>(
    "/admin/users/:id",
    { preHandler: adminPreHandlers },
    async (request) => {
      const user = await users.getAdminUserById(request.params.id);
      return { data: user };
    },
  );

  app.patch<{ Params: { id: string } }>(
    "/admin/users/:id",
    { preHandler: adminPreHandlers },
    async (request) => {
      const input = UpdateUserInputSchema.parse(request.body);
      const updated = await users.updateUser(request.params.id, input);
      await eventLogger.record({
        event: "user_updated",
        userId: updated.id,
        email: updated.email,
        ip: request.ip,
        userAgent: request.headers["user-agent"] ?? null,
        detail: { actorId: request.user?.id ?? null },
      });
      if (input.isActive === false) {
        await eventLogger.record({
          event: "session_revoked",
          userId: updated.id,
          email: updated.email,
          ip: request.ip,
          userAgent: request.headers["user-agent"] ?? null,
          detail: { reason: "user_deactivated", actorId: request.user?.id ?? null },
        });
      }
      return { data: updated };
    },
  );

  app.post<{ Params: { id: string } }>(
    "/admin/users/:id/reset-password",
    { preHandler: adminPreHandlers },
    async (request) => {
      const body = ResetPasswordBodySchema.parse(request.body);
      await users.resetPassword(request.params.id, body.newPassword);
      await eventLogger.record({
        event: "password_reset",
        userId: request.params.id,
        ip: request.ip,
        userAgent: request.headers["user-agent"] ?? null,
        detail: { actorId: request.user?.id ?? null },
      });
      return { ok: true };
    },
  );
}
