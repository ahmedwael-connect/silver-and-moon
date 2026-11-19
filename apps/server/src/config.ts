import { z } from "zod";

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
