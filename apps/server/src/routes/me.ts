import type { AuthUser } from "@erp/shared";
import type { FastifyInstance, preHandlerHookHandler } from "fastify";

export async function registerMeRoutes(
  app: FastifyInstance,
  authPreHandler: preHandlerHookHandler,
): Promise<void> {
  app.get("/me", { preHandler: authPreHandler }, async (request): Promise<AuthUser> => {
    if (!request.user) {
      throw new Error("Authenticated user missing on request");
    }
    return request.user;
  });
}
