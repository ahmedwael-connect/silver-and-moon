import { createHash, randomBytes } from "node:crypto";
import type {
  ApiKeyDto,
  ApiKeyScope,
  AuthUser,
  CreateApiKeyResponse,
  ParsedCreateApiKeyInput,
} from "@erp/shared";
import { AuthEventLogger } from "../auth/events.js";
import type { DbClient } from "../db/client.js";
import { IntegrationError } from "./errors.js";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function hashApiKey(plainKey: string): string {
  return createHash("sha256").update(plainKey, "utf8").digest("hex");
}

function normalizeScopes(raw: unknown): ApiKeyScope[] {
  if (!Array.isArray(raw)) return ["read", "write"];
  const valid = raw.filter((s): s is ApiKeyScope => s === "read" || s === "write");
  return valid.length > 0 ? Array.from(new Set(valid)) : ["read"];
}

export class ApiKeyService {
  private readonly eventLogger: AuthEventLogger;

  constructor(private readonly db: DbClient) {
    this.eventLogger = new AuthEventLogger(db);
  }

  async listApiKeys(): Promise<ApiKeyDto[]> {
    const rows = await this.db
      .selectFrom("_sys_api_keys as k")
      .leftJoin("_sys_users as u", "u.id", "k.user_id")
      .select([
        "k.id",
        "k.user_id",
        "u.email as user_email",
        "u.display_name as user_display_name",
        "k.name",
        "k.key_prefix",
        "k.scopes",
        "k.expires_at",
        "k.revoked_at",
        "k.last_used_at",
        "k.created_by",
        "k.created_at",
      ])
      .orderBy("k.created_at", "desc")
      .execute();

    return rows.map((row) => ({
      id: row.id,
      userId: row.user_id,
      ...(row.user_email !== null ? { userEmail: row.user_email } : {}),
      ...(row.user_display_name !== null ? { userDisplayName: row.user_display_name } : {}),
      name: row.name,
      keyPrefix: row.key_prefix,
      scopes: normalizeScopes(row.scopes),
      expiresAt: row.expires_at ? row.expires_at.toISOString() : null,
      revokedAt: row.revoked_at ? row.revoked_at.toISOString() : null,
      lastUsedAt: row.last_used_at ? row.last_used_at.toISOString() : null,
      createdBy: row.created_by,
      createdAt: row.created_at.toISOString(),
    }));
  }

  async createApiKey(
    input: ParsedCreateApiKeyInput,
    actor: { actorId: string | null },
  ): Promise<CreateApiKeyResponse> {
    const user = await this.db
      .selectFrom("_sys_users")
      .select(["id", "email", "display_name"])
      .where("id", "=", input.userId)
      .executeTakeFirst();

    if (!user) {
      throw new IntegrationError("USER_NOT_FOUND", `User "${input.userId}" not found`);
    }

    const plainKey = `smk_${randomBytes(24).toString("base64url")}`;
    const keyHash = hashApiKey(plainKey);
    const keyPrefix = plainKey.slice(0, 12);
    const scopes = Array.from(new Set(input.scopes));
    const expiresAt = input.expiresAt ? new Date(input.expiresAt) : null;

    const inserted = await this.db
      .insertInto("_sys_api_keys")
      .values({
        user_id: user.id,
        name: input.name,
        key_prefix: keyPrefix,
        key_hash: keyHash,
        scopes: JSON.stringify(scopes) as unknown as ApiKeyScope[],
        expires_at: expiresAt,
        revoked_at: null,
        last_used_at: null,
        created_by: actor.actorId,
      })
      .returning([
        "id",
        "user_id",
        "name",
        "key_prefix",
        "scopes",
        "expires_at",
        "revoked_at",
        "last_used_at",
        "created_by",
        "created_at",
      ])
      .executeTakeFirstOrThrow();

    await this.eventLogger.record({
      event: "api_key_created",
      userId: user.id,
      email: user.email,
      detail: {
        actorId: actor.actorId,
        keyId: inserted.id,
        keyPrefix: inserted.key_prefix,
        keyName: inserted.name,
      },
    });

    return {
      apiKey: {
        id: inserted.id,
        userId: inserted.user_id,
        userEmail: user.email,
        userDisplayName: user.display_name,
        name: inserted.name,
        keyPrefix: inserted.key_prefix,
        scopes: normalizeScopes(inserted.scopes),
        expiresAt: inserted.expires_at ? inserted.expires_at.toISOString() : null,
        revokedAt: inserted.revoked_at ? inserted.revoked_at.toISOString() : null,
        lastUsedAt: inserted.last_used_at ? inserted.last_used_at.toISOString() : null,
        createdBy: inserted.created_by,
        createdAt: inserted.created_at.toISOString(),
      },
      plainKey,
    };
  }

  async revokeApiKey(keyId: string, actor: { actorId: string | null }): Promise<ApiKeyDto> {
    if (!UUID_REGEX.test(keyId)) {
      throw new IntegrationError("API_KEY_NOT_FOUND", `API key "${keyId}" not found`);
    }

    const existing = await this.db
      .selectFrom("_sys_api_keys as k")
      .leftJoin("_sys_users as u", "u.id", "k.user_id")
      .select([
        "k.id",
        "k.user_id",
        "u.email as user_email",
        "u.display_name as user_display_name",
        "k.name",
        "k.key_prefix",
        "k.scopes",
        "k.expires_at",
        "k.revoked_at",
        "k.last_used_at",
        "k.created_by",
        "k.created_at",
      ])
      .where("k.id", "=", keyId)
      .executeTakeFirst();

    if (!existing) {
      throw new IntegrationError("API_KEY_NOT_FOUND", `API key "${keyId}" not found`);
    }

    let revokedAt = existing.revoked_at;
    if (!revokedAt) {
      const now = new Date();
      await this.db
        .updateTable("_sys_api_keys")
        .set({ revoked_at: now })
        .where("id", "=", keyId)
        .execute();
      revokedAt = now;

      await this.eventLogger.record({
        event: "api_key_revoked",
        userId: existing.user_id,
        email: existing.user_email,
        detail: {
          actorId: actor.actorId,
          keyId: existing.id,
          keyPrefix: existing.key_prefix,
          keyName: existing.name,
        },
      });
    }

    return {
      id: existing.id,
      userId: existing.user_id,
      ...(existing.user_email !== null ? { userEmail: existing.user_email } : {}),
      ...(existing.user_display_name !== null
        ? { userDisplayName: existing.user_display_name }
        : {}),
      name: existing.name,
      keyPrefix: existing.key_prefix,
      scopes: normalizeScopes(existing.scopes),
      expiresAt: existing.expires_at ? existing.expires_at.toISOString() : null,
      revokedAt: revokedAt.toISOString(),
      lastUsedAt: existing.last_used_at ? existing.last_used_at.toISOString() : null,
      createdBy: existing.created_by,
      createdAt: existing.created_at.toISOString(),
    };
  }

  async verifyApiKey(
    plainKey: string,
  ): Promise<{ user: AuthUser; scopes: ApiKeyScope[]; keyId: string } | null> {
    if (!plainKey.startsWith("smk_") || plainKey.length < 16) {
      return null;
    }

    const keyHash = hashApiKey(plainKey);
    const row = await this.db
      .selectFrom("_sys_api_keys as k")
      .innerJoin("_sys_users as u", "u.id", "k.user_id")
      .select([
        "k.id as key_id",
        "k.user_id",
        "k.scopes",
        "k.expires_at",
        "k.revoked_at",
        "u.email",
        "u.display_name",
        "u.is_active",
      ])
      .where("k.key_hash", "=", keyHash)
      .executeTakeFirst();

    if (!row) return null;
    if (row.revoked_at !== null) return null;
    if (row.expires_at !== null && row.expires_at.getTime() <= Date.now()) return null;
    if (!row.is_active) return null;

    const roleRows = await this.db
      .selectFrom("_sys_user_roles")
      .select(["role"])
      .where("user_id", "=", row.user_id)
      .execute();

    await this.db
      .updateTable("_sys_api_keys")
      .set({ last_used_at: new Date() })
      .where("id", "=", row.key_id)
      .execute();

    return {
      keyId: row.key_id,
      scopes: normalizeScopes(row.scopes),
      user: {
        id: row.user_id,
        roles: roleRows.map((r) => r.role),
        email: row.email,
        displayName: row.display_name,
      },
    };
  }
}
