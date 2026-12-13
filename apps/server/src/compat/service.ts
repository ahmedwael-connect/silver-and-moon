import {
  type AppCompatibilityReport,
  type AppCompatibilityStatus,
  type CompatNoticeDto,
  type CompatNoticeSeverity,
  LATEST_SDK_VERSION,
  type ManifestMigrationStep,
  PLATFORM_VERSION,
  type SdkVersion,
  SUPPORTED_SDK_VERSIONS,
  UpdateAppCompatibilityInputSchema,
} from "@erp/shared";
import { sql } from "kysely";
import type { DbExecutor } from "../metadata/repository.js";

export interface SandboxCompatNotice {
  code: string;
  message: string;
  severity: CompatNoticeSeverity;
}

export class CompatError extends Error {
  readonly code: string;
  readonly statusCode: number;

  constructor(code: string, message: string, statusCode: number) {
    super(message);
    this.name = "CompatError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

export async function recordCompatNotices(
  db: DbExecutor,
  params: {
    appId: string;
    scriptId: string | null;
    notices: readonly SandboxCompatNotice[];
  },
): Promise<void> {
  if (params.notices.length === 0) return;

  for (const notice of params.notices) {
    await sql`
      INSERT INTO "public"."_sys_compat_notices" (
        "app_id", "script_id", "code", "message", "severity", "hit_count", "last_seen_at"
      )
      VALUES (
        ${params.appId},
        ${params.scriptId},
        ${notice.code},
        ${notice.message},
        ${notice.severity},
        1,
        now()
      )
      ON CONFLICT ("app_id", COALESCE("script_id", ''), "code")
      DO UPDATE SET
        "hit_count" = "_sys_compat_notices"."hit_count" + 1,
        "last_seen_at" = now(),
        "message" = EXCLUDED."message",
        "severity" = EXCLUDED."severity"
    `.execute(db);
  }
}

export async function getAppCompatibilityReport(
  db: DbExecutor,
  appId: string,
): Promise<AppCompatibilityReport> {
  const app = await db
    .selectFrom("_sys_apps")
    .select(["id", "api_name", "sdk_version", "source_format_version", "compat_migrations_json"])
    .where("id", "=", appId)
    .executeTakeFirst();

  if (!app) {
    throw new CompatError("APP_NOT_FOUND", `App "${appId}" not found`, 404);
  }

  const noticeRows = await db
    .selectFrom("_sys_compat_notices as n")
    .leftJoin("_sys_scripts as s", "s.id", "n.script_id")
    .select([
      "n.id",
      "n.app_id",
      "n.script_id",
      "s.name as script_name",
      "n.code",
      "n.message",
      "n.severity",
      "n.hit_count",
      "n.last_seen_at",
    ])
    .where("n.app_id", "=", appId)
    .orderBy("n.last_seen_at", "desc")
    .execute();

  const notices: CompatNoticeDto[] = noticeRows.map((row) => ({
    id: row.id,
    appId: row.app_id,
    scriptId: row.script_id,
    scriptName: row.script_name ?? null,
    code: row.code,
    message: row.message,
    severity: row.severity,
    hitCount: row.hit_count,
    lastSeenAt:
      row.last_seen_at instanceof Date ? row.last_seen_at.toISOString() : String(row.last_seen_at),
  }));

  const appliedMigrations: ManifestMigrationStep[] = Array.isArray(app.compat_migrations_json)
    ? app.compat_migrations_json
    : [];

  let status: AppCompatibilityStatus = "native";
  if (notices.length > 0) {
    status = "deprecation_hints";
  } else if (app.sdk_version !== LATEST_SDK_VERSION) {
    status = "compat_shim";
  }

  return {
    appId: app.id,
    appApiName: app.api_name,
    platformVersion: PLATFORM_VERSION,
    sdkVersion: app.sdk_version,
    latestSdkVersion: LATEST_SDK_VERSION,
    sourceFormatVersion: app.source_format_version,
    status,
    appliedMigrations,
    notices,
  };
}

export async function updateAppCompatibility(
  db: DbExecutor,
  appId: string,
  rawInput: unknown,
): Promise<AppCompatibilityReport> {
  if (
    typeof rawInput === "object" &&
    rawInput !== null &&
    "sdkVersion" in rawInput &&
    rawInput.sdkVersion !== undefined
  ) {
    const candidate = rawInput.sdkVersion;
    if (
      typeof candidate !== "string" ||
      !(SUPPORTED_SDK_VERSIONS as readonly string[]).includes(candidate)
    ) {
      throw new CompatError(
        "UNSUPPORTED_SDK_VERSION",
        `Unsupported SDK version "${String(candidate)}". Supported: ${SUPPORTED_SDK_VERSIONS.join(", ")}`,
        422,
      );
    }
  }

  const parsed = UpdateAppCompatibilityInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new CompatError(
      "INVALID_INPUT",
      parsed.error.issues.map((i) => i.message).join("; "),
      400,
    );
  }

  const existing = await db
    .selectFrom("_sys_apps")
    .select(["id"])
    .where("id", "=", appId)
    .executeTakeFirst();

  if (!existing) {
    throw new CompatError("APP_NOT_FOUND", `App "${appId}" not found`, 404);
  }

  const input = parsed.data;
  if (input.sdkVersion !== undefined) {
    await db
      .updateTable("_sys_apps")
      .set({ sdk_version: input.sdkVersion as SdkVersion })
      .where("id", "=", appId)
      .execute();
  }

  if (input.clearNotices === true) {
    await db.deleteFrom("_sys_compat_notices").where("app_id", "=", appId).execute();
  }

  return getAppCompatibilityReport(db, appId);
}
