import { z } from "zod";
import { PASSWORD_MIN_LENGTH } from "./admin.js";

export const DB_NAME_PATTERN = /^[a-z][a-z0-9_]{1,40}$/;

export const RESERVED_DB_NAMES = ["postgres", "template0", "template1"] as const;

export const DbNameSchema = z
  .string()
  .trim()
  .regex(DB_NAME_PATTERN, "Invalid database name")
  .refine(
    (val) => !(RESERVED_DB_NAMES as readonly string[]).includes(val),
    "Reserved database name",
  );

export const DatabaseSummarySchema = z.object({
  name: z.string(),
  isDefault: z.boolean(),
  platformVersion: z.string().nullable(),
  companyCount: z.number().int().min(0),
  userCount: z.number().int().min(0),
});
export type DatabaseSummaryDto = z.infer<typeof DatabaseSummarySchema>;

export const DatabasePublicListResponseSchema = z.object({
  databases: z.array(z.string()),
  defaultDatabase: z.string().nullable(),
  enabled: z.boolean(),
});
export type DatabasePublicListResponseDto = z.infer<typeof DatabasePublicListResponseSchema>;

export const DbManagerListInputSchema = z.object({
  masterPassword: z.string().min(1, "Master password is required"),
});
export type DbManagerListInput = z.infer<typeof DbManagerListInputSchema>;

export const DbManagerListResponseSchema = z.object({
  databases: z.array(DatabaseSummarySchema),
});
export type DbManagerListResponseDto = z.infer<typeof DbManagerListResponseSchema>;

export const CreateDatabaseInputSchema = z.object({
  masterPassword: z.string().min(1, "Master password is required"),
  dbName: DbNameSchema,
  adminEmail: z.string().trim().email("Valid admin email is required").max(320),
  adminPassword: z
    .string()
    .min(PASSWORD_MIN_LENGTH, `Admin password must be at least ${PASSWORD_MIN_LENGTH} characters`),
  adminDisplayName: z.string().trim().min(1).max(120).optional(),
  companyCode: z
    .string()
    .trim()
    .regex(/^[a-z0-9_-]{2,24}$/i, "Invalid company code")
    .optional(),
  companyName: z.string().trim().min(1).max(120).optional(),
  lang: z.enum(["en", "ar"]).optional(),
});
export type CreateDatabaseInput = z.infer<typeof CreateDatabaseInputSchema>;

export const CreateDatabaseResponseSchema = z.object({
  database: DatabaseSummarySchema,
});
export type CreateDatabaseResponseDto = z.infer<typeof CreateDatabaseResponseSchema>;

export const DeleteDatabaseInputSchema = z.object({
  masterPassword: z.string().min(1, "Master password is required"),
  dbName: DbNameSchema,
  confirmDbName: z.string().trim().min(1, "Database confirmation is required"),
});
export type DeleteDatabaseInput = z.infer<typeof DeleteDatabaseInputSchema>;

export const DeleteDatabaseResponseSchema = z.object({
  deleted: z.string(),
});
export type DeleteDatabaseResponseDto = z.infer<typeof DeleteDatabaseResponseSchema>;
