import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import type { CompanyService } from "../auth/companies.js";
import type { AuthEventLogger } from "../auth/events.js";

export async function registerAdminCompanyRoutes(
  app: FastifyInstance,
  adminPreHandlers: preHandlerHookHandler[],
  companies: CompanyService,
  eventLogger: AuthEventLogger,
): Promise<void> {
  app.get("/admin/companies", { preHandler: adminPreHandlers }, async () => {
    const list = await companies.listCompanies();
    return { data: list };
  });

  app.get<{ Params: { id: string } }>(
    "/admin/companies/:id/members",
    { preHandler: adminPreHandlers },
    async (request) => {
      return companies.listCompanyMembers(request.params.id, request.query);
    },
  );

  app.post("/admin/companies", { preHandler: adminPreHandlers }, async (request, reply) => {
    const created = await companies.createCompany(request.body);
    await eventLogger.record({
      event: "company_created",
      userId: request.isDevUser ? null : (request.user?.id ?? null),
      email: request.user?.email ?? null,
      ip: request.ip,
      userAgent: request.headers["user-agent"] ?? null,
      detail: {
        actorId: request.user?.id ?? null,
        companyId: created.id,
        code: created.code,
        name: created.name,
      },
    });
    return reply.status(201).send({ data: created });
  });

  app.patch<{ Params: { id: string } }>(
    "/admin/companies/:id",
    { preHandler: adminPreHandlers },
    async (request) => {
      const updated = await companies.updateCompany(request.params.id, request.body);
      await eventLogger.record({
        event: "company_updated",
        userId: request.isDevUser ? null : (request.user?.id ?? null),
        email: request.user?.email ?? null,
        ip: request.ip,
        userAgent: request.headers["user-agent"] ?? null,
        detail: {
          actorId: request.user?.id ?? null,
          companyId: updated.id,
          code: updated.code,
          isActive: updated.isActive,
        },
      });
      return { data: updated };
    },
  );

  app.put<{ Params: { id: string } }>(
    "/admin/users/:id/companies",
    { preHandler: adminPreHandlers },
    async (request) => {
      const memberships = await companies.setUserCompanies(request.params.id, request.body);
      await eventLogger.record({
        event: "membership_changed",
        userId: request.params.id,
        ip: request.ip,
        userAgent: request.headers["user-agent"] ?? null,
        detail: {
          actorId: request.user?.id ?? null,
          companyIds: memberships.map((m) => m.id),
        },
      });
      return { data: memberships };
    },
  );
}
