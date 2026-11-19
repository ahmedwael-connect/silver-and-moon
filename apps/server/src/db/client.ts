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
  revision: Generated<number>;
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

export interface SysArchivesTable {
  id: string;
  kind: "field" | "model";
  model_id: string;
  field_id: string | null;
  physical_name: string;
  original_type: string | null;
  reason: string;
  revision: number;
  archived_at: Generated<Date>;
}

export interface SysChangeLogTable {
  id: string;
  app_id: string | null;
  model_id: string | null;
  revision_from: number;
  revision_to: number;
  plan_hash: string;
  highest_class: string;
  steps: unknown;
  applied_by: string | null;
  applied_at: Generated<Date>;
}

export interface SysPermissionsTable {
  role: string;
  model_id: string;
  can_read: boolean;
  can_create: boolean;
  can_update: boolean;
  can_delete: boolean;
}

export interface Database {
  _sys_meta: SysMetaTable;
  _sys_apps: SysAppsTable;
  _sys_models: SysModelsTable;
  _sys_fields: SysFieldsTable;
  _sys_relations: SysRelationsTable;
  _sys_archives: SysArchivesTable;
  _sys_change_log: SysChangeLogTable;
  _sys_permissions: SysPermissionsTable;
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
