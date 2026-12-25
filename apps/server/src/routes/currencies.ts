import type { FastifyInstance, FastifyRequest, preHandlerHookHandler } from "fastify";
import type { CurrencyService } from "../currencies/service.js";
import { type ActiveCompany, resolveActiveCompany } from "../data/company-context.js";
import { DataError } from "../data/errors.js";
import type { DbClient } from "../db/client.js";

async function requireActiveCompany(db: DbClient, request: FastifyRequest): Promise<ActiveCompany> {
  const activeCompany = await resolveActiveCompany(db, request);
  if (!activeCompany) {
    throw new DataError("NO_COMPANY_ACCESS", "No active company access for this user");
  }
  return activeCompany;
}

export async function registerCurrencyRoutes(
  app: FastifyInstance,
  db: DbClient,
  currencyService: CurrencyService,
  adminPreHandlers: preHandlerHookHandler[],
  authedCsrfPreHandlers: preHandlerHookHandler[],
): Promise<void> {
  // Admin currency CRUD
  app.get("/admin/currencies", { preHandler: adminPreHandlers }, async () => {
    const currencies = await currencyService.listCurrencies(false);
    return { data: currencies };
  });

  app.post("/admin/currencies", { preHandler: adminPreHandlers }, async (request, reply) => {
    const created = await currencyService.createCurrency(request.body);
    return reply.status(201).send({ data: created });
  });

  app.patch<{ Params: { code: string } }>(
    "/admin/currencies/:code",
    { preHandler: adminPreHandlers },
    async (request) => {
      const updated = await currencyService.updateCurrency(request.params.code, request.body);
      return { data: updated };
    },
  );

  // Admin per-company exchange rates
  app.get<{ Querystring: { currencyCode?: string } }>(
    "/admin/exchange-rates",
    { preHandler: adminPreHandlers },
    async (request) => {
      const activeCompany = await requireActiveCompany(db, request);
      const rates = await currencyService.listExchangeRates(
        activeCompany.id,
        request.query.currencyCode,
      );
      return { data: rates };
    },
  );

  app.post("/admin/exchange-rates", { preHandler: adminPreHandlers }, async (request, reply) => {
    const activeCompany = await requireActiveCompany(db, request);
    const actorId = request.user?.id ?? null;
    const rate = await currencyService.upsertExchangeRate(activeCompany.id, request.body, actorId);
    return reply.status(201).send({ data: rate });
  });

  app.delete<{ Params: { id: string } }>(
    "/admin/exchange-rates/:id",
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      const activeCompany = await requireActiveCompany(db, request);
      await currencyService.deleteExchangeRate(activeCompany.id, request.params.id);
      return reply.status(204).send();
    },
  );

  // Runtime endpoints (authenticated users)
  app.get("/currencies", { preHandler: authedCsrfPreHandlers }, async (request) => {
    const activeCompany = await requireActiveCompany(db, request);
    return currencyService.getRuntimeCurrencies(activeCompany.id);
  });

  app.post("/currencies/convert", { preHandler: authedCsrfPreHandlers }, async (request) => {
    const activeCompany = await requireActiveCompany(db, request);
    return currencyService.convert(activeCompany.id, request.body);
  });
}
