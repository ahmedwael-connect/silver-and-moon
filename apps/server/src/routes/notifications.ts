import { SendTestEmailInputSchema } from "@erp/shared";
import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import { z } from "zod";
import { NotificationError } from "../notifications/errors.js";
import type { NotificationService } from "../notifications/service.js";

const ListNotificationsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(30),
  unreadOnly: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
});

const NotificationIdParamSchema = z.object({
  notificationId: z.string().uuid(),
});

export async function registerNotificationRoutes(
  app: FastifyInstance,
  notificationService: NotificationService,
  authPreHandler: preHandlerHookHandler,
  authedCsrfPreHandlers: preHandlerHookHandler[],
  adminPreHandlers: preHandlerHookHandler[],
): Promise<void> {
  app.get("/me/notifications", { preHandler: authPreHandler }, async (request) => {
    if (!request.user) {
      throw new NotificationError("UNAUTHORIZED", "Authentication required", 401);
    }
    const query = ListNotificationsQuerySchema.parse(request.query);
    return notificationService.listForUser(request.user.id, {
      limit: query.limit,
      unreadOnly: query.unreadOnly,
    });
  });

  app.get("/me/notifications/unread-count", { preHandler: authPreHandler }, async (request) => {
    if (!request.user) {
      throw new NotificationError("UNAUTHORIZED", "Authentication required", 401);
    }
    const unreadCount = await notificationService.countUnread(request.user.id);
    return { unreadCount };
  });

  app.post<{ Params: { notificationId: string } }>(
    "/me/notifications/:notificationId/read",
    { preHandler: authedCsrfPreHandlers },
    async (request) => {
      if (!request.user) {
        throw new NotificationError("UNAUTHORIZED", "Authentication required", 401);
      }
      const { notificationId } = NotificationIdParamSchema.parse(request.params);
      const notification = await notificationService.markRead(request.user.id, notificationId);
      return { notification };
    },
  );

  app.post("/me/notifications/read-all", { preHandler: authedCsrfPreHandlers }, async (request) => {
    if (!request.user) {
      throw new NotificationError("UNAUTHORIZED", "Authentication required", 401);
    }
    return notificationService.markAllRead(request.user.id);
  });

  app.get("/admin/notifications/status", { preHandler: adminPreHandlers }, async () => {
    return notificationService.getSmtpStatus();
  });

  app.post("/admin/notifications/test-email", { preHandler: adminPreHandlers }, async (request) => {
    const input = SendTestEmailInputSchema.parse(request.body);
    return notificationService.sendTestEmail(request.user?.id ?? null, input);
  });
}
