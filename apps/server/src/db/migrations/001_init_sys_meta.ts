import { sql } from "kysely";
import type { Migration } from "kysely/migration";

export const initSysMetaMigration: Migration = {
  async up(db) {
    await db.schema
      .createTable("_sys_meta")
      .ifNotExists()
      .addColumn("key", "text", (col) => col.primaryKey())
      .addColumn("value", "text", (col) => col.notNull())
      .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .execute();

    await db
      .insertInto("_sys_meta")
      .values({ key: "schema_version", value: "1" })
      .onConflict((oc) => oc.column("key").doNothing())
      .execute();
  },

  async down(db) {
    await db.schema.dropTable("_sys_meta").ifExists().execute();
  },
};
