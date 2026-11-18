import { Kysely, PostgresDialect } from "kysely";
import { Pool } from "pg";

export interface SysMetaTable {
  key: string;
  value: string;
  created_at: Date;
}

export interface Database {
  _sys_meta: SysMetaTable;
}

export type DbClient = Kysely<Database>;

export function createDb(connectionString: string): DbClient {
  const pool = new Pool({
    connectionString,
    connectionTimeoutMillis: 3000,
  });

  // Prevent unhandled pool error events from crashing the process on transient DB outages.
  pool.on("error", () => {
    // Individual queries surface connection errors to their callers.
  });

  return new Kysely<Database>({
    dialect: new PostgresDialect({ pool }),
  });
}
