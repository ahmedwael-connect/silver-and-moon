import type { DbClient } from "../db/client.js";
import { AuthError } from "./errors.js";

export interface ThrottleOptions {
  now?: () => Date;
  maxFailures?: number;
  windowMs?: number;
  lockMs?: number;
  ipMaxAttempts?: number;
  ipWindowMs?: number;
}

export function makeThrottleKey(email: string, ip: string): string {
  return `${email.trim().toLowerCase()}|${ip}`;
}

export function makeIpThrottleKey(ip: string): string {
  return `ip|${ip}`;
}

export class LoginThrottleService {
  private readonly now: () => Date;
  private readonly maxFailures: number;
  private readonly windowMs: number;
  private readonly lockMs: number;
  private readonly ipMaxAttempts: number;
  private readonly ipWindowMs: number;

  constructor(
    private readonly db: DbClient,
    options?: ThrottleOptions,
  ) {
    this.now = options?.now ?? ((): Date => new Date());
    this.maxFailures = options?.maxFailures ?? 5;
    this.windowMs = options?.windowMs ?? 15 * 60 * 1000;
    this.lockMs = options?.lockMs ?? 15 * 60 * 1000;
    this.ipMaxAttempts = options?.ipMaxAttempts ?? 30;
    this.ipWindowMs = options?.ipWindowMs ?? 60 * 1000;
  }

  async checkAndRecordIpAttempt(ip: string): Promise<void> {
    const key = makeIpThrottleKey(ip);
    const current = this.now();
    const nowMs = current.getTime();

    await this.db.transaction().execute(async (trx) => {
      const row = await trx
        .selectFrom("_sys_login_attempts")
        .select(["failures", "first_failure_at"])
        .where("key", "=", key)
        .forUpdate()
        .executeTakeFirst();

      const windowActive =
        row !== undefined && nowMs - row.first_failure_at.getTime() <= this.ipWindowMs;
      if (windowActive && row.failures >= this.ipMaxAttempts) {
        const retryAfter = Math.max(
          1,
          Math.ceil((row.first_failure_at.getTime() + this.ipWindowMs - nowMs) / 1000),
        );
        throw new AuthError(
          "TOO_MANY_ATTEMPTS",
          "Too many login attempts from this IP",
          retryAfter,
        );
      }

      const nextFailures = windowActive ? row.failures + 1 : 1;
      const nextFirstFailure = windowActive ? row.first_failure_at : current;

      await trx
        .insertInto("_sys_login_attempts")
        .values({
          key,
          failures: nextFailures,
          first_failure_at: nextFirstFailure,
          locked_until: null,
        })
        .onConflict((oc) =>
          oc.column("key").doUpdateSet({
            failures: nextFailures,
            first_failure_at: nextFirstFailure,
            locked_until: null,
          }),
        )
        .execute();
    });
  }

  async assertNotLocked(email: string, ip: string): Promise<void> {
    const key = makeThrottleKey(email, ip);
    const row = await this.db
      .selectFrom("_sys_login_attempts")
      .select(["locked_until"])
      .where("key", "=", key)
      .executeTakeFirst();

    if (!row?.locked_until) {
      return;
    }

    const nowMs = this.now().getTime();
    const lockedUntilMs = row.locked_until.getTime();
    if (lockedUntilMs > nowMs) {
      const retryAfter = Math.max(1, Math.ceil((lockedUntilMs - nowMs) / 1000));
      throw new AuthError("TOO_MANY_ATTEMPTS", "Too many failed login attempts", retryAfter);
    }
  }

  async recordFailure(email: string, ip: string): Promise<{ locked: boolean }> {
    const key = makeThrottleKey(email, ip);
    const current = this.now();
    const nowMs = current.getTime();

    return this.db.transaction().execute(async (trx) => {
      const row = await trx
        .selectFrom("_sys_login_attempts")
        .select(["failures", "first_failure_at", "locked_until"])
        .where("key", "=", key)
        .forUpdate()
        .executeTakeFirst();

      const windowExpired =
        !row ||
        nowMs - row.first_failure_at.getTime() > this.windowMs ||
        (row.locked_until !== null && row.locked_until.getTime() <= nowMs);

      const nextFailures = windowExpired ? 1 : row.failures + 1;
      const nextFirstFailure = windowExpired ? current : row.first_failure_at;
      const locked = nextFailures >= this.maxFailures;
      const nextLockedUntil = locked ? new Date(nowMs + this.lockMs) : null;

      await trx
        .insertInto("_sys_login_attempts")
        .values({
          key,
          failures: nextFailures,
          first_failure_at: nextFirstFailure,
          locked_until: nextLockedUntil,
        })
        .onConflict((oc) =>
          oc.column("key").doUpdateSet({
            failures: nextFailures,
            first_failure_at: nextFirstFailure,
            locked_until: nextLockedUntil,
          }),
        )
        .execute();

      return { locked };
    });
  }

  async reset(email: string, ip: string): Promise<void> {
    const key = makeThrottleKey(email, ip);
    await this.db.deleteFrom("_sys_login_attempts").where("key", "=", key).execute();
  }
}
