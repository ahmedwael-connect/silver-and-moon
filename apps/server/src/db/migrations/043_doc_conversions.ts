import { type Kysely, sql } from "kysely";
import type { Migration } from "kysely/migration";

/**
 * M61: Document-to-Document Flow & Traceability.
 * - Creates `_sys_doc_conversions` for admin-defined conversion rules.
 * - Creates `_sys_doc_links` for header-level traceability links.
 * - Creates `_sys_doc_line_links` for line-level partial conversion tracking with CHECK (converted_qty > 0).
 */
export const docConversionsMigration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await db.schema
      .createTable("_sys_doc_conversions")
      .addColumn("id", "text", (col) => col.primaryKey())
      .addColumn("app_id", "text", (col) =>
        col.notNull().references("_sys_apps.id").onDelete("cascade"),
      )
      .addColumn("source_model_id", "text", (col) =>
        col.notNull().references("_sys_models.id").onDelete("cascade"),
      )
      .addColumn("target_model_id", "text", (col) =>
        col.notNull().references("_sys_models.id").onDelete("cascade"),
      )
      .addColumn("name", "text", (col) => col.notNull())
      .addColumn("label", "text", (col) => col.notNull())
      .addColumn("state_field", "text")
      .addColumn("allowed_states", "jsonb", (col) => col.notNull().defaultTo(sql`'[]'::jsonb`))
      .addColumn("header_mappings", "jsonb", (col) => col.notNull().defaultTo(sql`'[]'::jsonb`))
      .addColumn("line_mapping", "jsonb")
      .addColumn("allow_partial", "boolean", (col) => col.notNull().defaultTo(true))
      .addColumn("allow_multiple", "boolean", (col) => col.notNull().defaultTo(true))
      .addColumn("package_managed", "boolean", (col) => col.notNull().defaultTo(false))
      .addColumn("enabled", "boolean", (col) => col.notNull().defaultTo(true))
      .addColumn("revision", "integer", (col) => col.notNull().defaultTo(1))
      .addColumn("created_by", "text")
      .addColumn("updated_by", "text")
      .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .addColumn("updated_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .addUniqueConstraint("_sys_doc_conversions_source_model_name_uniq", [
        "source_model_id",
        "name",
      ])
      .execute();

    await db.schema
      .createTable("_sys_doc_links")
      .addColumn("id", "text", (col) => col.primaryKey())
      .addColumn("conversion_id", "text", (col) =>
        col.references("_sys_doc_conversions.id").onDelete("set null"),
      )
      .addColumn("conversion_name", "text", (col) => col.notNull())
      .addColumn("conversion_label", "text", (col) => col.notNull())
      .addColumn("company_id", "uuid", (col) =>
        col.references("_sys_companies.id").onDelete("cascade"),
      )
      .addColumn("source_model_id", "text", (col) =>
        col.notNull().references("_sys_models.id").onDelete("cascade"),
      )
      .addColumn("source_record_id", "uuid", (col) => col.notNull())
      .addColumn("target_model_id", "text", (col) =>
        col.notNull().references("_sys_models.id").onDelete("cascade"),
      )
      .addColumn("target_record_id", "uuid", (col) => col.notNull())
      .addColumn("created_by", "text")
      .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .execute();

    await db.schema
      .createIndex("_sys_doc_links_source_idx")
      .on("_sys_doc_links")
      .columns(["source_model_id", "source_record_id"])
      .execute();

    await db.schema
      .createIndex("_sys_doc_links_target_idx")
      .on("_sys_doc_links")
      .columns(["target_model_id", "target_record_id"])
      .execute();

    await db.schema
      .createTable("_sys_doc_line_links")
      .addColumn("id", "text", (col) => col.primaryKey())
      .addColumn("doc_link_id", "text", (col) =>
        col.notNull().references("_sys_doc_links.id").onDelete("cascade"),
      )
      .addColumn("conversion_id", "text", (col) =>
        col.references("_sys_doc_conversions.id").onDelete("set null"),
      )
      .addColumn("company_id", "uuid", (col) =>
        col.references("_sys_companies.id").onDelete("cascade"),
      )
      .addColumn("source_line_id", "uuid", (col) => col.notNull())
      .addColumn("target_line_id", "uuid", (col) => col.notNull())
      .addColumn("converted_qty", sql`numeric(18, 6)`, (col) => col.notNull())
      .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .addCheckConstraint("_sys_doc_line_links_qty_pos_chk", sql`converted_qty > 0`)
      .execute();

    await db.schema
      .createIndex("_sys_doc_line_links_conversion_source_idx")
      .on("_sys_doc_line_links")
      .columns(["conversion_id", "source_line_id"])
      .execute();
  },

  async down(db: Kysely<unknown>): Promise<void> {
    await db.schema.dropTable("_sys_doc_line_links").ifExists().execute();
    await db.schema.dropTable("_sys_doc_links").ifExists().execute();
    await db.schema.dropTable("_sys_doc_conversions").ifExists().execute();
  },
};
