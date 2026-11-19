import { RoleNameSchema } from "@erp/shared";
import { z } from "zod";

export const DevUserSchema = z.object({
  token: z.string().min(1),
  id: z.string().min(1),
  roles: z.array(RoleNameSchema).min(1),
});
export type DevUserConfig = z.infer<typeof DevUserSchema>;

const devUsersEnvSchema = z
  .string()
  .optional()
  .transform((raw, ctx): DevUserConfig[] => {
    if (raw === undefined || raw.trim() === "") {
      return [];
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "DEV_USERS must be valid JSON",
      });
      return z.NEVER;
    }
    const res = z.array(DevUserSchema).safeParse(parsed);
    if (!res.success) {
      for (const issue of res.error.issues) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `DEV_USERS${issue.path.length > 0 ? `.${issue.path.join(".")}` : ""}: ${issue.message}`,
        });
      }
      return z.NEVER;
    }
    return res.data;
  });

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  DATABASE_URL: z
    .string()
    .min(1, "DATABASE_URL is required")
    .refine(
      (val) => val.startsWith("postgres://") || val.startsWith("postgresql://"),
      "DATABASE_URL must be a valid PostgreSQL connection string",
    ),
  DEV_API_TOKEN: z.string().min(1, "DEV_API_TOKEN is required").default("dev-secret-token"),
  DEV_USERS: devUsersEnvSchema,
  LOCK_TIMEOUT_MS: z.coerce.number().int().min(100).max(60000).default(5000),
  STATEMENT_TIMEOUT_MS: z.coerce.number().int().min(1000).max(600000).default(120000),
});

export type AppConfig = z.infer<typeof envSchema>;

/**
 * Parses and validates environment variables using Zod.
 * Throws a readable error listing every invalid or missing field.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => {
        const path = issue.path.length > 0 ? issue.path.join(".") : "(root)";
        return `  - ${path}: ${issue.message}`;
      })
      .join("\n");
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return result.data;
}
