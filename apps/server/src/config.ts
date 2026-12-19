import path from "node:path";
import {
  DEFAULT_ATTACHMENT_MAX_BYTES,
  FORBIDDEN_DEV_TOKENS,
  RoleNameSchema,
  TEST_DEV_TOKEN,
} from "@erp/shared";
import { z } from "zod";
import {
  DEFAULT_SCRYPT_MAX_CONCURRENT,
  DEFAULT_SCRYPT_N,
  DEFAULT_SCRYPT_QUEUE_TIMEOUT_MS,
} from "./auth/password.js";

export const DevUserSchema = z.object({
  token: z.string().min(1),
  id: z.string().min(1),
  roles: z.array(RoleNameSchema).min(1),
  companies: z.array(z.string().min(1)).optional(),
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

export const TrustedPublicKeySchema = z.object({
  keyId: z.string().trim().min(1),
  publisher: z.string().trim().min(1),
  publicKeyPem: z.string().trim().min(1),
});
export type TrustedPublicKey = z.infer<typeof TrustedPublicKeySchema>;

const trustedPublicKeysEnvSchema = z
  .string()
  .optional()
  .transform((raw, ctx): TrustedPublicKey[] => {
    if (raw === undefined || raw.trim() === "") {
      return [];
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "PACKAGE_TRUSTED_PUBLIC_KEYS must be valid JSON",
      });
      return z.NEVER;
    }
    const res = z.array(TrustedPublicKeySchema).safeParse(parsed);
    if (!res.success) {
      for (const issue of res.error.issues) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `PACKAGE_TRUSTED_PUBLIC_KEYS${issue.path.length > 0 ? `.${issue.path.join(".")}` : ""}: ${issue.message}`,
        });
      }
      return z.NEVER;
    }
    return res.data;
  });

const booleanEnvSchema = z
  .enum(["true", "false"])
  .optional()
  .transform((v) => v === "true");

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);

const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().min(1).max(65535).default(3001),
    HOST: z.string().trim().min(1).default("127.0.0.1"),
    LOG_LEVEL: z
      .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
      .default("info"),
    DATABASE_URL: z
      .string()
      .min(1, "DATABASE_URL is required")
      .refine(
        (val) => val.startsWith("postgres://") || val.startsWith("postgresql://"),
        "DATABASE_URL must be a valid PostgreSQL connection string",
      ),
    DATABASE_APP_URL: z
      .string()
      .optional()
      .transform((val) => (val === undefined || val.trim() === "" ? undefined : val.trim()))
      .refine(
        (val) =>
          val === undefined || val.startsWith("postgres://") || val.startsWith("postgresql://"),
        "DATABASE_APP_URL must be a valid PostgreSQL connection string",
      ),
    DEV_API_TOKEN: z.string().min(1).optional(),
    DEV_USERS: devUsersEnvSchema,
    ENABLE_DEV_AUTH: booleanEnvSchema,
    DEV_AUTH_ALLOW_REMOTE: booleanEnvSchema,
    APP_ORIGIN: z.string().url().optional(),
    COOKIE_SECURE: z.enum(["true", "false"]).optional(),
    SCRYPT_N: z.coerce.number().int().min(1024).default(DEFAULT_SCRYPT_N),
    TRUST_PROXY: booleanEnvSchema,
    SCRYPT_MAX_CONCURRENT: z.coerce
      .number()
      .int()
      .min(1)
      .max(128)
      .default(DEFAULT_SCRYPT_MAX_CONCURRENT),
    SCRYPT_QUEUE_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .min(50)
      .max(60000)
      .default(DEFAULT_SCRYPT_QUEUE_TIMEOUT_MS),
    SESSION_IDLE_HOURS: z.coerce.number().positive().default(12),
    SESSION_ABSOLUTE_DAYS: z.coerce.number().positive().default(14),
    LOGIN_MAX_FAILURES: z.coerce.number().int().min(1).default(5),
    LOGIN_WINDOW_MINUTES: z.coerce.number().positive().default(15),
    LOGIN_LOCK_MINUTES: z.coerce.number().positive().default(15),
    LOGIN_IP_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10000).default(30),
    LOGIN_IP_WINDOW_MINUTES: z.coerce.number().positive().max(1440).default(1),
    LOCK_TIMEOUT_MS: z.coerce.number().int().min(100).max(60000).default(5000),
    STATEMENT_TIMEOUT_MS: z.coerce.number().int().min(1000).max(600000).default(120000),
    JOB_WORKER_ENABLED: z.enum(["true", "false"]).optional(),
    JOB_POLL_INTERVAL_MS: z.coerce.number().int().min(100).max(300000).default(2000),
    JOB_LEASE_TIMEOUT_MS: z.coerce.number().int().min(1000).max(3600000).default(60000),
    SMTP_HOST: z.string().trim().min(1).optional(),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
    SMTP_SECURE: booleanEnvSchema,
    SMTP_USER: z.string().trim().min(1).optional(),
    SMTP_PASS: z.string().min(1).optional(),
    SMTP_FROM: z.string().trim().min(1).default("Silver & Moon <noreply@localhost>"),
    STORAGE_DRIVER: z.enum(["local", "s3"]).default("local"),
    STORAGE_LOCAL_DIR: z.string().trim().min(1).default("./data/attachments"),
    ATTACHMENT_MAX_BYTES: z.coerce
      .number()
      .int()
      .min(1)
      .max(100 * 1024 * 1024)
      .default(DEFAULT_ATTACHMENT_MAX_BYTES),
    ATTACHMENT_ALLOWED_MIMES: z
      .string()
      .optional()
      .transform((raw): string[] | undefined => {
        if (raw === undefined || raw.trim() === "") {
          return undefined;
        }
        const items = raw
          .split(",")
          .map((item) => item.trim().toLowerCase())
          .filter((item) => item.length > 0);
        return items.length > 0 ? items : undefined;
      }),
    S3_ENDPOINT: z.string().trim().min(1).optional(),
    S3_BUCKET: z.string().trim().min(1).optional(),
    S3_REGION: z.string().trim().min(1).default("us-east-1"),
    S3_ACCESS_KEY_ID: z.string().trim().min(1).optional(),
    S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
    S3_FORCE_PATH_STYLE: z
      .enum(["true", "false"])
      .optional()
      .transform((v) => (v === undefined ? true : v === "true")),
    PACKAGE_TRUSTED_PUBLIC_KEYS: trustedPublicKeysEnvSchema,
    APP_SECRETS_KEY: z
      .string()
      .optional()
      .transform((val) => (val === undefined || val.trim() === "" ? undefined : val.trim()))
      .refine(
        (val) => val === undefined || val.length >= 16,
        "APP_SECRETS_KEY must be at least 16 characters when set",
      ),
    APPS_PATHS: z
      .string()
      .optional()
      .transform((raw): string[] => {
        if (raw === undefined || raw.trim() === "") {
          return [];
        }
        const splitter = path.delimiter === ";" ? /[,;]/ : /[,:]/;
        return raw
          .split(splitter)
          .map((item) => item.trim())
          .filter((item) => item.length > 0);
      }),
    SILVERMOON_CONFIG_FILE: z
      .string()
      .optional()
      .transform((val) => (val === undefined || val.trim() === "" ? undefined : val.trim())),
    DB_MANAGER_ENABLED: booleanEnvSchema,
    DB_MASTER_PASSWORD: z
      .string()
      .optional()
      .transform((val) => (val === undefined || val === "" ? undefined : val)),
    DB_ADMIN_URL: z
      .string()
      .optional()
      .transform((val) => (val === undefined || val.trim() === "" ? undefined : val.trim()))
      .refine(
        (val) =>
          val === undefined || val.startsWith("postgres://") || val.startsWith("postgresql://"),
        "DB_ADMIN_URL must be a valid PostgreSQL connection string",
      ),
    DB_FILTER: z
      .string()
      .optional()
      .transform((val) => (val === undefined || val.trim() === "" ? undefined : val.trim())),
    DB_SUBDOMAIN_ROUTING: booleanEnvSchema,
    DB_POOL_MAX_TENANTS: z.coerce.number().int().min(1).max(256).default(16),
    SCRIPT_WORKER_POOL_SIZE: z.coerce.number().int().min(1).max(32).default(4),
  })
  .transform((data) => ({
    ...data,
    DEV_API_TOKEN: data.DEV_API_TOKEN ?? (data.NODE_ENV === "test" ? TEST_DEV_TOKEN : undefined),
    COOKIE_SECURE:
      data.COOKIE_SECURE !== undefined
        ? data.COOKIE_SECURE === "true"
        : data.NODE_ENV === "production",
    JOB_WORKER_ENABLED:
      data.JOB_WORKER_ENABLED !== undefined
        ? data.JOB_WORKER_ENABLED === "true"
        : data.NODE_ENV !== "test",
  }))
  .superRefine((data, ctx) => {
    if (data.ENABLE_DEV_AUTH) {
      if (!data.DEV_API_TOKEN) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["DEV_API_TOKEN"],
          message: "DEV_API_TOKEN is required when ENABLE_DEV_AUTH=true",
        });
      } else {
        if (data.DEV_API_TOKEN.length < 24) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["DEV_API_TOKEN"],
            message: "DEV_API_TOKEN must be at least 24 characters",
          });
        }
        if ((FORBIDDEN_DEV_TOKENS as readonly string[]).includes(data.DEV_API_TOKEN)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["DEV_API_TOKEN"],
            message: "DEV_API_TOKEN must not use a published or placeholder token",
          });
        }
      }

      if (!LOOPBACK_HOSTS.has(data.HOST) && !data.DEV_AUTH_ALLOW_REMOTE) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["HOST"],
          message:
            "ENABLE_DEV_AUTH=true on a non-loopback HOST requires DEV_AUTH_ALLOW_REMOTE=true",
        });
      }
    }

    if (data.STORAGE_DRIVER === "s3" && !data.S3_BUCKET) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["S3_BUCKET"],
        message: "S3_BUCKET is required when STORAGE_DRIVER=s3",
      });
    }

    if (data.DB_MANAGER_ENABLED) {
      if (!data.DB_MASTER_PASSWORD) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["DB_MASTER_PASSWORD"],
          message: "DB_MASTER_PASSWORD is required when DB_MANAGER_ENABLED=true",
        });
      } else if (data.DB_MASTER_PASSWORD.length < 12) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["DB_MASTER_PASSWORD"],
          message: "DB_MASTER_PASSWORD must be at least 12 characters when DB_MANAGER_ENABLED=true",
        });
      }
    }

    if (data.DB_FILTER !== undefined) {
      try {
        new RegExp(data.DB_FILTER);
      } catch {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["DB_FILTER"],
          message: "DB_FILTER must be a valid regular expression",
        });
      }
    }

    if (data.NODE_ENV === "production") {
      if (data.ENABLE_DEV_AUTH) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["ENABLE_DEV_AUTH"],
          message: "ENABLE_DEV_AUTH cannot be true in production",
        });
      }
      if (data.DEV_AUTH_ALLOW_REMOTE) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["DEV_AUTH_ALLOW_REMOTE"],
          message: "DEV_AUTH_ALLOW_REMOTE cannot be true in production",
        });
      }
      if (!data.APP_ORIGIN) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["APP_ORIGIN"],
          message: "APP_ORIGIN is required in production",
        });
      }
      if (data.SCRYPT_N < DEFAULT_SCRYPT_N) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["SCRYPT_N"],
          message: `SCRYPT_N must be at least ${DEFAULT_SCRYPT_N} in production`,
        });
      }
    }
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
