import type { FieldType, OnDeleteAction } from "@erp/shared";
import { type Generated, Kysely, PostgresDialect } from "kysely";
import { Pool } from "pg";

export interface SysMetaTable {
  key: string;
  value: string;
  created_at: Generated<Date>;
}

export interface SysAppsTable {
  id: string;
  api_name: string;
  label: string;
  version: Generated<string>;
  created_at: Generated<Date>;
}

export interface SysModelsTable {
  id: string;
  app_id: string;
  api_name: string;
  label: string;
  status: Generated<string>;
  created_at: Generated<Date>;
}

export interface SysFieldsTable {
  id: string;
  model_id: string;
  api_name: string;
  label: string;
  type: FieldType;
  required: Generated<boolean>;
  is_unique: Generated<boolean>;
  config: Generated<Record<string, unknown>>;
  position: number;
  status: Generated<string>;
  created_at: Generated<Date>;
}

export interface SysRelationsTable {
  field_id: string;
  target_model_id: string;
  on_delete: OnDeleteAction;
}

export interface Database {
  _sys_meta: SysMetaTable;
  _sys_apps: SysAppsTable;
  _sys_models: SysModelsTable;
  _sys_fields: SysFieldsTable;
  _sys_relations: SysRelationsTable;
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
