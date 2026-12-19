import { sql } from "kysely";
import type { DbExecutor } from "../metadata/repository.js";
import type { DbClient } from "./client.js";

export interface CompanyDbContextOptions {
  db: DbExecutor;
  /** Optional dedicated least-privilege `sm_app_user` pool (`DATABASE_APP_URL`). */
  dataDb?: DbClient | undefined;
  companyId: string | null;
}

/**
 * Executes `fn` inside a PostgreSQL transaction bound to the least-privilege
 * `sm_app_user` role and parameterized `app.current_company_id` session setting.
 *
 * - When `dataDb` is configured (`DATABASE_APP_URL`), the transaction runs on the
 *   dedicated `sm_app_user` connection pool.
 * - Otherwise, `SET LOCAL ROLE "sm_app_user"` is executed inside the transaction
 *   so `current_user` is still `sm_app_user` (`NOBYPASSRLS`) and automatically resets
 *   on commit/rollback.
 * - `companyId` is always passed as a bound parameter to `set_config(..., true)`.
 */
export async function withCompanyDbContext<T>(
  options: CompanyDbContextOptions,
  fn: (trx: DbExecutor) => Promise<T>,
): Promise<T> {
  const { db, dataDb, companyId } = options;
  const companySetting = companyId ?? "";

  if (db.isTransaction) {
    const prevRoleRes = await sql<{ r: string }>`SELECT current_user AS r`.execute(db);
    const prevRole = prevRoleRes.rows[0]?.r;
    await sql`SET LOCAL ROLE "sm_app_user"`.execute(db);
    await sql`SELECT set_config('app.current_company_id', ${companySetting}, true)`.execute(db);
    try {
      const result = await fn(db);
      if (prevRole && prevRole !== "sm_app_user") {
        await sql`RESET ROLE`.execute(db);
      }
      return result;
    } catch (err) {
      if (prevRole && prevRole !== "sm_app_user") {
        try {
          await sql`RESET ROLE`.execute(db);
        } catch {
          // Ignore 25P02 aborted-transaction errors so the original error propagates
        }
      }
      throw err;
    }
  }

  const targetDb = dataDb ?? db;
  return targetDb.transaction().execute(async (trx) => {
    if (!dataDb) {
      await sql`SET LOCAL ROLE "sm_app_user"`.execute(trx);
    }
    await sql`SELECT set_config('app.current_company_id', ${companySetting}, true)`.execute(trx);
    return fn(trx);
  });
}
