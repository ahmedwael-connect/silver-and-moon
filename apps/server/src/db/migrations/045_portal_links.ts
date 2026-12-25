import { type Kysely, sql } from "kysely";
import type { Migration } from "kysely/migration";

/**
 * M65: External Customer/Supplier Portal Links.
 * - Creates `_sys_portal_links` storing only the SHA-256 hex digest (`token_hash`)
 *   of each 32-byte URL-safe bearer token, never the raw secret token.
 */
export const portalLinksMigration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await db.schema
      .createTable("_sys_portal_links")
      .addColumn("id", "text", (col) => col.primaryKey())
      .addColumn("token_hash", "text", (col) => col.notNull().unique())
      .addColumn("token_prefix", "text", (col) => col.notNull())
      .addColumn("app_id", "text", (col) =>
        col.notNull().references("_sys_apps.id").onDelete("cascade"),
      )
      .addColumn("model_id", "text", (col) =>
        col.notNull().references("_sys_models.id").onDelete("cascade"),
      )
      .addColumn("record_id", "uuid", (col) => col.notNull())
      .addColumn("company_id", "uuid", (col) =>
        col.references("_sys_companies.id").onDelete("cascade"),
      )
      .addColumn("print_template_name", "text", (col) => col.notNull())
      .addColumn("lang", "text", (col) => col.notNull().defaultTo("en"))
      .addColumn("expires_at", "timestamptz", (col) => col.notNull())
      .addColumn("revoked_at", "timestamptz")
      .addColumn("allow_action", "boolean", (col) => col.notNull().defaultTo(false))
      .addColumn("approve_transition", "text")
      .addColumn("reject_transition", "text")
      .addColumn("decision", "text")
      .addColumn("signer_name", "text")
      .addColumn("decision_comment", "text")
      .addColumn("decided_at", "timestamptz")
      .addColumn("decision_ip", "text")
      .addColumn("view_count", "integer", (col) => col.notNull().defaultTo(0))
      .addColumn("last_viewed_at", "timestamptz")
      .addColumn("created_by", "text")
      .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .execute();

    await db.schema
      .createIndex("_sys_portal_links_model_record_created_idx")
      .on("_sys_portal_links")
      .columns(["model_id", "record_id", "created_at desc"])
      .execute();
  },

  async down(db: Kysely<unknown>): Promise<void> {
    await db.schema.dropTable("_sys_portal_links").ifExists().execute();
  },
};
