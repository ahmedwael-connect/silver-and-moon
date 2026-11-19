import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { AuthError } from "./errors.js";

export const DEFAULT_SCRYPT_N = 131_072; // 2^17 per OWASP Password Storage Cheat Sheet
export const SCRYPT_R = 8;
export const SCRYPT_P = 1;
export const SCRYPT_SALT_BYTES = 16;
export const SCRYPT_KEY_BYTES = 64;
export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 128;

export const DEFAULT_SCRYPT_MAX_CONCURRENT = 4;
export const DEFAULT_SCRYPT_QUEUE_TIMEOUT_MS = 5000;

export interface PasswordHashLimiterOptions {
  maxConcurrent?: number;
  queueTimeoutMs?: number;
  onStart?: (activeCount: number) => void;
  onFinish?: (activeCount: number) => void;
}

/**
 * Bounds concurrent scrypt operations (~128 MiB each at N=2^17) to prevent OOM
 * under parallel login bursts, queuing excess callers up to queueTimeoutMs.
 */
export class PasswordHashLimiter {
  private readonly maxConcurrent: number;
  private readonly queueTimeoutMs: number;
  private readonly onStart?: (activeCount: number) => void;
  private readonly onFinish?: (activeCount: number) => void;
  private active = 0;
  private readonly waitQueue: Array<{
    resolve: () => void;
    timer: NodeJS.Timeout;
  }> = [];

  constructor(options?: PasswordHashLimiterOptions) {
    this.maxConcurrent = options?.maxConcurrent ?? DEFAULT_SCRYPT_MAX_CONCURRENT;
    this.queueTimeoutMs = options?.queueTimeoutMs ?? DEFAULT_SCRYPT_QUEUE_TIMEOUT_MS;
    if (options?.onStart) {
      this.onStart = options.onStart;
    }
    if (options?.onFinish) {
      this.onFinish = options.onFinish;
    }
  }

  get activeCount(): number {
    return this.active;
  }

  get queuedCount(): number {
    return this.waitQueue.length;
  }

  private async acquire(): Promise<void> {
    if (this.active < this.maxConcurrent) {
      this.active += 1;
      this.onStart?.(this.active);
      return;
    }

    await new Promise<void>((resolve, reject) => {
      const entry = {
        resolve: (): void => {
          clearTimeout(entry.timer);
          resolve();
        },
        timer: setTimeout(() => {
          const idx = this.waitQueue.indexOf(entry);
          if (idx !== -1) {
            this.waitQueue.splice(idx, 1);
          }
          const retryAfter = Math.max(1, Math.ceil(this.queueTimeoutMs / 1000));
          reject(
            new AuthError(
              "SERVER_BUSY",
              "Authentication service is busy; please try again shortly",
              retryAfter,
            ),
          );
        }, this.queueTimeoutMs),
      };
      this.waitQueue.push(entry);
    });
  }

  private release(): void {
    this.active = Math.max(0, this.active - 1);
    this.onFinish?.(this.active);
    const next = this.waitQueue.shift();
    if (next) {
      this.active += 1;
      this.onStart?.(this.active);
      next.resolve();
    }
  }

  async run<T>(fn: () => Promise<T>): Promise<T> {
    await this.acquire();
    try {
      return await fn();
    } finally {
      this.release();
    }
  }
}

export const defaultPasswordHashLimiter = new PasswordHashLimiter();

function scryptAsync(
  password: string,
  salt: Buffer,
  keylen: number,
  N: number,
  r: number,
  p: number,
  limiter: PasswordHashLimiter = defaultPasswordHashLimiter,
): Promise<Buffer> {
  const maxmem = Math.max(256 * 1024 * 1024, 256 * N * r * p);
  return limiter.run(
    () =>
      new Promise((resolve, reject) => {
        scrypt(password, salt, keylen, { N, r, p, maxmem }, (err, derivedKey) => {
          if (err) {
            reject(err);
          } else {
            resolve(derivedKey);
          }
        });
      }),
  );
}

export function validatePasswordPolicy(password: string, email: string): void {
  const normalized = password.normalize("NFKC");
  if (normalized.length < MIN_PASSWORD_LENGTH || normalized.length > MAX_PASSWORD_LENGTH) {
    throw new AuthError(
      "WEAK_PASSWORD",
      `Password must be between ${MIN_PASSWORD_LENGTH} and ${MAX_PASSWORD_LENGTH} characters`,
    );
  }
  if (normalized.toLowerCase() === email.trim().normalize("NFKC").toLowerCase()) {
    throw new AuthError("WEAK_PASSWORD", "Password must not be identical to your email");
  }
}

export async function hashPassword(
  password: string,
  N: number = DEFAULT_SCRYPT_N,
  limiter: PasswordHashLimiter = defaultPasswordHashLimiter,
): Promise<string> {
  const normalized = password.normalize("NFKC");
  const salt = randomBytes(SCRYPT_SALT_BYTES);
  const derived = await scryptAsync(
    normalized,
    salt,
    SCRYPT_KEY_BYTES,
    N,
    SCRYPT_R,
    SCRYPT_P,
    limiter,
  );
  return `scrypt$${N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString("base64")}$${derived.toString("base64")}`;
}

interface ParsedScryptHash {
  N: number;
  r: number;
  p: number;
  salt: Buffer;
  hash: Buffer;
}

function parseScryptHash(stored: string): ParsedScryptHash | null {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") {
    return null;
  }
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (
    !Number.isInteger(N) ||
    N < 1024 ||
    !Number.isInteger(r) ||
    r < 1 ||
    !Number.isInteger(p) ||
    p < 1
  ) {
    return null;
  }
  const salt = Buffer.from(parts[4] ?? "", "base64");
  const hash = Buffer.from(parts[5] ?? "", "base64");
  if (salt.length === 0 || hash.length === 0) {
    return null;
  }
  return { N, r, p, salt, hash };
}

export async function verifyPassword(
  password: string,
  storedHash: string,
  limiter: PasswordHashLimiter = defaultPasswordHashLimiter,
): Promise<boolean> {
  const parsed = parseScryptHash(storedHash);
  if (!parsed) {
    return false;
  }
  const normalized = password.normalize("NFKC");
  const derived = await scryptAsync(
    normalized,
    parsed.salt,
    parsed.hash.length,
    parsed.N,
    parsed.r,
    parsed.p,
    limiter,
  );
  return derived.length === parsed.hash.length && timingSafeEqual(derived, parsed.hash);
}

export function needsRehash(storedHash: string, targetN: number = DEFAULT_SCRYPT_N): boolean {
  const parsed = parseScryptHash(storedHash);
  if (!parsed) {
    return true;
  }
  return parsed.N < targetN || parsed.r < SCRYPT_R || parsed.p < SCRYPT_P;
}

export const passwordCrypto = {
  hashPassword,
  verifyPassword,
  needsRehash,
  validatePasswordPolicy,
};
