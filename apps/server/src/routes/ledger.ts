import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import { resolveActiveCompany } from "../data/company-context.js";
import { DataError } from "../data/errors.js";
import type { DbClient } from "../db/client.js";
import type { LedgerService } from "../ledger/service.js";

export async function registerLedgerRoutes(
  app: FastifyInstance,
  db: DbClient,
  ledgerService: LedgerService,
  authedCsrfPreHandlers: preHandlerHookHandler[],
): Promise<void> {
  app.get<{ Params: { app: string; model: string; id: string } }>(
    "/data/:app/:model/:id/reversal",
    { preHandler: authedCsrfPreHandlers },
    async (request) => {
      if (!request.user) {
        throw new DataError("PERMISSION_DENIED", "Authentication required");
      }
      const activeCompany = await resolveActiveCompany(db, request);
      const status = await ledgerService.getReversalStatus({
        app: request.params.app,
        model: request.params.model,
        recordId: request.params.id,
        companyId: activeCompany?.id ?? null,
        user: request.user,
      });
      return status;
    },
  );

  app.post<{ Params: { app: string; model: string; id: string } }>(
    "/data/:app/:model/:id/reverse",
    { preHandler: authedCsrfPreHandlers },
    async (request, reply) => {
      if (!request.user) {
        throw new DataError("PERMISSION_DENIED", "Authentication required");
      }
      const activeCompany = await resolveActiveCompany(db, request);
      const result = await ledgerService.reverseRecord({
        app: request.params.app,
        model: request.params.model,
        recordId: request.params.id,
        input: request.body ?? {},
        companyId: activeCompany?.id ?? null,
        user: request.user,
      });
      return reply.status(201).send(result);
    },
  );
}
