import { type Kysely, sql } from "kysely";
import type { Migration } from "kysely/migration";

/**
 * M58: Email Templates, PDF Attachments & Chatter "Send by Email" Composer.
 * - Creates `_sys_email_templates` (model-scoped, optional linked print template).
 * - Adds `message_kind` and `email_meta` columns to `_sys_chatter_messages`.
 */
export const emailTemplatesMigration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await db.schema
      .createTable("_sys_email_templates")
      .addColumn("id", "text", (col) => col.primaryKey())
      .addColumn("app_id", "text", (col) =>
        col.notNull().references("_sys_apps.id").onDelete("cascade"),
      )
      .addColumn("model_id", "text", (col) =>
        col.notNull().references("_sys_models.id").onDelete("cascade"),
      )
      .addColumn("name", "text", (col) => col.notNull())
      .addColumn("label", "text", (col) => col.notNull())
      .addColumn("to_expr", "text", (col) => col.notNull().defaultTo(""))
      .addColumn("cc_expr", "text", (col) => col.notNull().defaultTo(""))
      .addColumn("reply_to_expr", "text", (col) => col.notNull().defaultTo(""))
      .addColumn("subject_template", "text", (col) => col.notNull().defaultTo(""))
      .addColumn("body_html", "text", (col) => col.notNull().defaultTo(""))
      .addColumn("print_template_id", "text", (col) =>
        col.references("_sys_print_templates.id").onDelete("set null"),
      )
      .addColumn("package_managed", "boolean", (col) => col.notNull().defaultTo(false))
      .addColumn("enabled", "boolean", (col) => col.notNull().defaultTo(true))
      .addColumn("revision", "integer", (col) => col.notNull().defaultTo(1))
      .addColumn("created_by", "text")
      .addColumn("updated_by", "text")
      .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .addColumn("updated_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .execute();

    await db.schema
      .createIndex("_sys_email_templates_model_name_uidx")
      .on("_sys_email_templates")
      .columns(["model_id", "name"])
      .unique()
      .execute();

    await db.schema
      .alterTable("_sys_chatter_messages")
      .addColumn("message_kind", "text", (col) => col.notNull().defaultTo("note"))
      .execute();

    await db.schema.alterTable("_sys_chatter_messages").addColumn("email_meta", "jsonb").execute();
  },

  async down(db: Kysely<unknown>): Promise<void> {
    await db.schema.alterTable("_sys_chatter_messages").dropColumn("email_meta").execute();
    await db.schema.alterTable("_sys_chatter_messages").dropColumn("message_kind").execute();
    await db.schema.dropTable("_sys_email_templates").ifExists().execute();
  },
};
