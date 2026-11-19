import type { AuthUser } from "@erp/shared";
import type { DbClient } from "../db/client.js";
import { AuthError } from "./errors.js";
import type { AuthEventLogger } from "./events.js";
import {
  DEFAULT_SCRYPT_N,
  defaultPasswordHashLimiter,
  type PasswordHashLimiter,
  passwordCrypto,
} from "./password.js";
import type { SessionService } from "./sessions.js";
import type { LoginThrottleService } from "./throttle.js";

// Valid scrypt format used for constant-work verification when an account does not exist.
const DUMMY_SCRYPT_BASE =
  "scrypt$1024$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==";

export interface LoginResult {
  token: string;
  user: AuthUser;
}

export class AuthLoginService {
  private readonly dummyHashes = new Map<number, string>();

  constructor(
    private readonly db: DbClient,
    private readonly sessions: SessionService,
    private readonly throttle: LoginThrottleService,
    private readonly events: AuthEventLogger,
    private readonly scryptN: number = DEFAULT_SCRYPT_N,
    private readonly limiter: PasswordHashLimiter = defaultPasswordHashLimiter,
  ) {}

  private async getDummyHash(): Promise<string> {
    const cached = this.dummyHashes.get(this.scryptN);
    if (cached) {
      return cached;
    }
    if (this.scryptN === 1024) {
      this.dummyHashes.set(1024, DUMMY_SCRYPT_BASE);
      return DUMMY_SCRYPT_BASE;
    }
    const generated = await passwordCrypto.hashPassword(
      "dummy-constant-time-password",
      this.scryptN,
      this.limiter,
    );
    this.dummyHashes.set(this.scryptN, generated);
    return generated;
  }

  async login(
    rawEmail: string,
    password: string,
    meta: { ip: string; userAgent?: string | null },
  ): Promise<LoginResult> {
    const email = rawEmail.trim().toLowerCase();
    await this.throttle.checkAndRecordIpAttempt(meta.ip);
    await this.throttle.assertNotLocked(email, meta.ip);

    const userRow = await this.db
      .selectFrom("_sys_users")
      .select(["id", "email", "display_name", "password_hash", "is_active"])
      .where("email", "=", email)
      .executeTakeFirst();

    if (!userRow || !userRow.is_active) {
      const dummy = await this.getDummyHash();
      await passwordCrypto.verifyPassword(password, dummy, this.limiter);
      const { locked } = await this.throttle.recordFailure(email, meta.ip);
      await this.events.record({
        event: locked ? "login_locked" : "login_failed",
        userId: userRow?.id ?? null,
        email,
        ip: meta.ip,
        userAgent: meta.userAgent ?? null,
      });
      throw new AuthError("INVALID_CREDENTIALS", "Invalid email or password");
    }

    const ok = await passwordCrypto.verifyPassword(password, userRow.password_hash, this.limiter);
    if (!ok) {
      const { locked } = await this.throttle.recordFailure(email, meta.ip);
      await this.events.record({
        event: locked ? "login_locked" : "login_failed",
        userId: userRow.id,
        email,
        ip: meta.ip,
        userAgent: meta.userAgent ?? null,
      });
      throw new AuthError("INVALID_CREDENTIALS", "Invalid email or password");
    }

    await this.throttle.reset(email, meta.ip);

    if (passwordCrypto.needsRehash(userRow.password_hash, this.scryptN)) {
      const upgraded = await passwordCrypto.hashPassword(password, this.scryptN, this.limiter);
      await this.db
        .updateTable("_sys_users")
        .set({ password_hash: upgraded, updated_at: new Date() })
        .where("id", "=", userRow.id)
        .execute();
    }

    await this.db
      .updateTable("_sys_users")
      .set({ last_login_at: new Date() })
      .where("id", "=", userRow.id)
      .execute();

    const roleRows = await this.db
      .selectFrom("_sys_user_roles")
      .select("role")
      .where("user_id", "=", userRow.id)
      .execute();

    const session = await this.sessions.createSession(userRow.id, {
      ip: meta.ip,
      userAgent: meta.userAgent ?? null,
    });

    await this.events.record({
      event: "login_ok",
      userId: userRow.id,
      email,
      ip: meta.ip,
      userAgent: meta.userAgent ?? null,
    });

    return {
      token: session.token,
      user: {
        id: userRow.id,
        email: userRow.email,
        displayName: userRow.display_name,
        roles: roleRows.map((r) => r.role).sort(),
      },
    };
  }
}
