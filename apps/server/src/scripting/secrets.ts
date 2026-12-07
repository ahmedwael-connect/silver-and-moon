import crypto from "node:crypto";
import net from "node:net";
import type {
  AddAppHttpAllowlistInput,
  AppHttpAllowlistEntryDto,
  AppSecretDto,
  UpsertAppSecretInput,
} from "@erp/shared";
import type { DbClient } from "../db/client.js";
import { ScriptError } from "./errors.js";

const DEV_FALLBACK_KEY_SEED = "silver-and-moon-dev-secrets-key-v1";
const HOSTNAME_REGEX =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

export function resolveSecretsMasterKey(configuredKey?: string): Buffer {
  const raw = configuredKey ?? process.env.APP_SECRETS_KEY;
  if (raw !== undefined && raw.trim().length > 0) {
    return crypto.createHash("sha256").update(raw.trim(), "utf8").digest();
  }
  if (process.env.NODE_ENV === "production") {
    throw new ScriptError(
      "INTERNAL_ERROR",
      "APP_SECRETS_KEY must be configured in production to use App Secrets",
      500,
    );
  }
  return crypto.createHash("sha256").update(DEV_FALLBACK_KEY_SEED, "utf8").digest();
}

export interface EncryptedSecretPayload {
  ciphertext: string;
  iv: string;
  authTag: string;
}

export function encryptSecretValue(plaintext: string, key: Buffer): EncryptedSecretPayload {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    ciphertext: encrypted.toString("base64"),
    iv: iv.toString("base64"),
    authTag: authTag.toString("base64"),
  };
}

export function decryptSecretValue(payload: EncryptedSecretPayload, key: Buffer): string {
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(payload.iv, "base64"));
  decipher.setAuthTag(Buffer.from(payload.authTag, "base64"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(payload.ciphertext, "base64")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

export function normalizeAndValidateAllowlistHostname(raw: string): string {
  const normalized = raw.trim().toLowerCase().replace(/\.+$/, "");
  if (
    normalized.length === 0 ||
    normalized.length > 253 ||
    normalized.includes("://") ||
    normalized.includes("/") ||
    normalized.includes(":") ||
    normalized.includes("?") ||
    normalized.includes("#") ||
    normalized.includes("*") ||
    normalized.includes("@") ||
    /\s/.test(normalized)
  ) {
    throw new ScriptError(
      "INVALID_INPUT",
      `Invalid allowlist hostname "${raw}": expected a bare DNS hostname without scheme, port, or path`,
      400,
    );
  }

  if (
    normalized === "localhost" ||
    normalized.endsWith(".localhost") ||
    normalized.endsWith(".local") ||
    normalized.endsWith(".internal") ||
    net.isIP(normalized) !== 0
  ) {
    throw new ScriptError(
      "INVALID_INPUT",
      `Allowlist hostname "${normalized}" cannot be localhost, internal, or a raw IP address`,
      400,
    );
  }

  if (!HOSTNAME_REGEX.test(normalized)) {
    throw new ScriptError(
      "INVALID_INPUT",
      `Invalid allowlist hostname "${raw}": must be a valid public DNS hostname`,
      400,
    );
  }

  return normalized;
}

export class AppSecretsService {
  constructor(
    private readonly db: DbClient,
    private readonly configuredKey?: string,
  ) {}

  private async assertAppExists(appId: string): Promise<void> {
    const app = await this.db
      .selectFrom("_sys_apps")
      .select("id")
      .where("id", "=", appId)
      .executeTakeFirst();
    if (!app) {
      throw new ScriptError("APP_NOT_FOUND", `App "${appId}" not found`, 404);
    }
  }

  async listSecrets(appId: string): Promise<AppSecretDto[]> {
    await this.assertAppExists(appId);
    const rows = await this.db
      .selectFrom("_sys_app_secrets")
      .select(["id", "app_id", "name", "created_by", "updated_by", "created_at", "updated_at"])
      .where("app_id", "=", appId)
      .orderBy("name", "asc")
      .execute();

    return rows.map((row) => ({
      id: row.id,
      appId: row.app_id,
      name: row.name,
      createdBy: row.created_by,
      updatedBy: row.updated_by,
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
    }));
  }

  async upsertSecret(
    appId: string,
    input: UpsertAppSecretInput,
    actorId: string | null,
  ): Promise<AppSecretDto> {
    await this.assertAppExists(appId);
    const key = resolveSecretsMasterKey(this.configuredKey);
    const encrypted = encryptSecretValue(input.value, key);
    const now = new Date();

    const row = await this.db
      .insertInto("_sys_app_secrets")
      .values({
        app_id: appId,
        name: input.name,
        ciphertext: encrypted.ciphertext,
        iv: encrypted.iv,
        auth_tag: encrypted.authTag,
        created_by: actorId,
        updated_by: actorId,
        created_at: now,
        updated_at: now,
      })
      .onConflict((oc) =>
        oc.columns(["app_id", "name"]).doUpdateSet({
          ciphertext: encrypted.ciphertext,
          iv: encrypted.iv,
          auth_tag: encrypted.authTag,
          updated_by: actorId,
          updated_at: now,
        }),
      )
      .returning(["id", "app_id", "name", "created_by", "updated_by", "created_at", "updated_at"])
      .executeTakeFirstOrThrow();

    return {
      id: row.id,
      appId: row.app_id,
      name: row.name,
      createdBy: row.created_by,
      updatedBy: row.updated_by,
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
    };
  }

  async deleteSecret(appId: string, name: string): Promise<void> {
    await this.assertAppExists(appId);
    const res = await this.db
      .deleteFrom("_sys_app_secrets")
      .where("app_id", "=", appId)
      .where("name", "=", name)
      .executeTakeFirst();

    if (res.numDeletedRows === 0n) {
      throw new ScriptError("SECRET_NOT_FOUND", `Secret "${name}" not found`, 404);
    }
  }

  async getDecryptedSecret(appId: string, name: string): Promise<string | null> {
    const row = await this.db
      .selectFrom("_sys_app_secrets")
      .select(["ciphertext", "iv", "auth_tag"])
      .where("app_id", "=", appId)
      .where("name", "=", name)
      .executeTakeFirst();

    if (!row) {
      return null;
    }

    const key = resolveSecretsMasterKey(this.configuredKey);
    return decryptSecretValue(
      {
        ciphertext: row.ciphertext,
        iv: row.iv,
        authTag: row.auth_tag,
      },
      key,
    );
  }

  async listHttpAllowlist(appId: string): Promise<AppHttpAllowlistEntryDto[]> {
    await this.assertAppExists(appId);
    const rows = await this.db
      .selectFrom("_sys_app_http_allowlist")
      .select(["id", "app_id", "hostname", "description", "created_by", "created_at"])
      .where("app_id", "=", appId)
      .orderBy("hostname", "asc")
      .execute();

    return rows.map((row) => ({
      id: row.id,
      appId: row.app_id,
      hostname: row.hostname,
      description: row.description,
      createdBy: row.created_by,
      createdAt: row.created_at.toISOString(),
    }));
  }

  async addHttpAllowlistEntry(
    appId: string,
    input: AddAppHttpAllowlistInput,
    actorId: string | null,
  ): Promise<AppHttpAllowlistEntryDto> {
    await this.assertAppExists(appId);
    const hostname = normalizeAndValidateAllowlistHostname(input.hostname);

    const existing = await this.db
      .selectFrom("_sys_app_http_allowlist")
      .select("id")
      .where("app_id", "=", appId)
      .where("hostname", "=", hostname)
      .executeTakeFirst();

    if (existing) {
      throw new ScriptError(
        "INVALID_INPUT",
        `Hostname "${hostname}" is already allowlisted for this app`,
        409,
      );
    }

    const row = await this.db
      .insertInto("_sys_app_http_allowlist")
      .values({
        app_id: appId,
        hostname,
        description: input.description ?? null,
        created_by: actorId,
      })
      .returning(["id", "app_id", "hostname", "description", "created_by", "created_at"])
      .executeTakeFirstOrThrow();

    return {
      id: row.id,
      appId: row.app_id,
      hostname: row.hostname,
      description: row.description,
      createdBy: row.created_by,
      createdAt: row.created_at.toISOString(),
    };
  }

  async deleteHttpAllowlistEntry(appId: string, entryId: string): Promise<void> {
    await this.assertAppExists(appId);
    const res = await this.db
      .deleteFrom("_sys_app_http_allowlist")
      .where("id", "=", entryId)
      .where("app_id", "=", appId)
      .executeTakeFirst();

    if (res.numDeletedRows === 0n) {
      throw new ScriptError(
        "HTTP_ALLOWLIST_ENTRY_NOT_FOUND",
        `HTTP allowlist entry "${entryId}" not found`,
        404,
      );
    }
  }

  async isHostnameAllowlisted(appId: string, hostname: string): Promise<boolean> {
    const normalized = hostname.trim().toLowerCase().replace(/\.+$/, "");
    const row = await this.db
      .selectFrom("_sys_app_http_allowlist")
      .select("id")
      .where("app_id", "=", appId)
      .where("hostname", "=", normalized)
      .executeTakeFirst();
    return row !== undefined;
  }
}
