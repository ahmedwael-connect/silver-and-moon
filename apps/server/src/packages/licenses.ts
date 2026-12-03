import crypto from "node:crypto";
import {
  SmappLicenseTokenSchema,
  UpsertAppLicenseInputSchema,
  type AppLicenseDto,
  type LicenseStatus,
  type SmappLicenseToken,
  type UpsertAppLicenseInput,
} from "@erp/shared";
import type { Kysely } from "kysely";
import type { TrustedPublicKey } from "../config.js";
import type { Database, DbClient } from "../db/client.js";
import { getTrustedPublicKeys, verifyLicenseToken } from "./crypto.js";
import { PackageError } from "./errors.js";

export async function countActiveCompanies(db: Kysely<Database>): Promise<number> {
  const row = await db
    .selectFrom("_sys_companies")
    .select((eb) => eb.fn.countAll<string>().as("cnt"))
    .where("is_active", "=", true)
    .executeTakeFirst();
  return Number.parseInt(row?.cnt ?? "0", 10) || 0;
}

export async function evaluateLicenseToken(
  db: Kysely<Database>,
  appApiName: string,
  token: SmappLicenseToken,
  trustedKeysOverride?: TrustedPublicKey[],
): Promise<{
  status: LicenseStatus;
  errorCode?: "PACKAGE_LICENSE_INVALID" | "PACKAGE_LICENSE_EXPIRED";
  message?: string;
}> {
  const trustedKeys = getTrustedPublicKeys(trustedKeysOverride);
  const activeCompanies = await countActiveCompanies(db);
  const res = verifyLicenseToken(token, appApiName, trustedKeys, activeCompanies);
  if (res.status === "valid") {
    return { status: "valid" };
  }
  return {
    status: res.status,
    errorCode:
      res.errorCode === "PACKAGE_LICENSE_EXPIRED"
        ? "PACKAGE_LICENSE_EXPIRED"
        : "PACKAGE_LICENSE_INVALID",
    ...(res.message !== undefined ? { message: res.message } : {}),
  };
}

export async function listAppLicenses(
  db: DbClient,
  trustedKeysOverride?: TrustedPublicKey[],
): Promise<AppLicenseDto[]> {
  const rows = await db
    .selectFrom("_sys_app_licenses as l")
    .innerJoin("_sys_apps as a", "a.id", "l.app_id")
    .select([
      "l.id",
      "l.app_id",
      "l.app_api_name",
      "a.label as app_label",
      "l.key_id",
      "l.licensee",
      "l.expires_at",
      "l.max_companies",
      "l.token_json",
      "l.installed_by",
      "l.updated_at",
    ])
    .orderBy("l.updated_at", "desc")
    .execute();

  const trustedKeys = getTrustedPublicKeys(trustedKeysOverride);
  const activeCompanies = await countActiveCompanies(db);

  return rows.map((row) => {
    const parsed = SmappLicenseTokenSchema.safeParse(row.token_json);
    const status: LicenseStatus = parsed.success
      ? verifyLicenseToken(parsed.data, row.app_api_name, trustedKeys, activeCompanies).status
      : "invalid";

    return {
      id: row.id,
      appId: row.app_id,
      appApiName: row.app_api_name,
      appLabel: row.app_label,
      keyId: row.key_id,
      licensee: row.licensee,
      ...(parsed.success ? { issuedAt: parsed.data.issuedAt } : {}),
      expiresAt: row.expires_at ? row.expires_at.toISOString() : null,
      maxCompanies: row.max_companies,
      status,
      installedBy: row.installed_by,
      updatedAt: row.updated_at.toISOString(),
    };
  });
}

export async function upsertAppLicense(
  db: Kysely<Database>,
  appId: string,
  input: UpsertAppLicenseInput,
  actorId: string | null,
  trustedKeysOverride?: TrustedPublicKey[],
): Promise<AppLicenseDto> {
  const parsedInput = UpsertAppLicenseInputSchema.safeParse(input);
  if (!parsedInput.success) {
    throw new PackageError("PACKAGE_LICENSE_INVALID", "Invalid offline license token format");
  }
  const token = parsedInput.data.licenseToken;

  const app = await db
    .selectFrom("_sys_apps")
    .select(["id", "api_name", "label"])
    .where("id", "=", appId)
    .executeTakeFirst();

  if (!app) {
    throw new PackageError("APP_NOT_FOUND", `App "${appId}" not found`);
  }

  const evalResult = await evaluateLicenseToken(db, app.api_name, token, trustedKeysOverride);
  if (evalResult.status !== "valid") {
    throw new PackageError(
      evalResult.errorCode ?? "PACKAGE_LICENSE_INVALID",
      evalResult.message ?? "Offline license verification failed",
    );
  }

  const id = `lic_${crypto.randomBytes(8).toString("hex")}`;
  const expiresAtDate = token.expiresAt ? new Date(token.expiresAt) : null;
  const now = new Date();

  await db
    .insertInto("_sys_app_licenses")
    .values({
      id,
      app_id: app.id,
      app_api_name: app.api_name,
      key_id: token.keyId,
      licensee: token.licensee,
      expires_at: expiresAtDate,
      max_companies: token.maxCompanies ?? null,
      token_json: token as unknown as Record<string, unknown>,
      installed_by: actorId,
      updated_at: now,
    })
    .onConflict((oc) =>
      oc.column("app_id").doUpdateSet({
        app_api_name: app.api_name,
        key_id: token.keyId,
        licensee: token.licensee,
        expires_at: expiresAtDate,
        max_companies: token.maxCompanies ?? null,
        token_json: token as unknown as Record<string, unknown>,
        installed_by: actorId,
        updated_at: now,
      }),
    )
    .execute();

  const saved = await db
    .selectFrom("_sys_app_licenses")
    .selectAll()
    .where("app_id", "=", app.id)
    .executeTakeFirstOrThrow();

  return {
    id: saved.id,
    appId: saved.app_id,
    appApiName: saved.app_api_name,
    appLabel: app.label,
    keyId: saved.key_id,
    licensee: saved.licensee,
    issuedAt: token.issuedAt,
    expiresAt: saved.expires_at ? saved.expires_at.toISOString() : null,
    maxCompanies: saved.max_companies,
    status: "valid",
    installedBy: saved.installed_by,
    updatedAt: saved.updated_at.toISOString(),
  };
}

export async function deleteAppLicense(db: DbClient, appId: string): Promise<void> {
  const app = await db
    .selectFrom("_sys_apps")
    .select(["id"])
    .where("id", "=", appId)
    .executeTakeFirst();

  if (!app) {
    throw new PackageError("APP_NOT_FOUND", `App "${appId}" not found`);
  }

  await db.deleteFrom("_sys_app_licenses").where("app_id", "=", appId).execute();
}
