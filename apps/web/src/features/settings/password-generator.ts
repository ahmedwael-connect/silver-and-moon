import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@erp/shared";

export const DEFAULT_GENERATED_PASSWORD_LENGTH = 20;

// Exclude visually ambiguous characters: 0, O, o, 1, l, I
export const PASSWORD_LOWERCASE = "abcdefghijkmnpqrstuvwxyz";
export const PASSWORD_UPPERCASE = "ABCDEFGHJKLMNPQRSTUVWXYZ";
export const PASSWORD_DIGITS = "23456789";
export const PASSWORD_SYMBOLS = "!@#$%^&*()-_=+[]{}?";
export const PASSWORD_ALL_CHARS =
  PASSWORD_LOWERCASE + PASSWORD_UPPERCASE + PASSWORD_DIGITS + PASSWORD_SYMBOLS;

export type RandomValuesProvider = (array: Uint32Array) => Uint32Array;

export interface GeneratePasswordOptions {
  length?: number;
  email?: string;
  getRandomValues?: RandomValuesProvider;
}

const UINT32_RANGE = 0x1_0000_0000;

function defaultGetRandomValues(array: Uint32Array): Uint32Array {
  return globalThis.crypto.getRandomValues(array);
}

/**
 * Uniformly samples an integer in [0, max) using rejection sampling over uint32
 * so there is zero modulo bias.
 */
export function uniformRandomIndex(
  max: number,
  getRandomValues: RandomValuesProvider = defaultGetRandomValues,
): number {
  if (!Number.isInteger(max) || max <= 0) {
    throw new RangeError("max must be a positive integer");
  }
  const limit = Math.floor(UINT32_RANGE / max) * max;
  const buf = new Uint32Array(1);
  for (;;) {
    getRandomValues(buf);
    const value = buf[0] ?? 0;
    if (value < limit) {
      return value % max;
    }
  }
}

function pickChar(alphabet: string, getRandomValues: RandomValuesProvider): string {
  const index = uniformRandomIndex(alphabet.length, getRandomValues);
  return alphabet[index] ?? alphabet[0] ?? "a";
}

function generateCandidate(length: number, getRandomValues: RandomValuesProvider): string {
  const chars: string[] = [
    pickChar(PASSWORD_LOWERCASE, getRandomValues),
    pickChar(PASSWORD_UPPERCASE, getRandomValues),
    pickChar(PASSWORD_DIGITS, getRandomValues),
    pickChar(PASSWORD_SYMBOLS, getRandomValues),
  ];

  while (chars.length < length) {
    chars.push(pickChar(PASSWORD_ALL_CHARS, getRandomValues));
  }

  // Fisher-Yates shuffle using rejection-sampled indices
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = uniformRandomIndex(i + 1, getRandomValues);
    const tmp = chars[i];
    const swap = chars[j];
    if (tmp !== undefined && swap !== undefined) {
      chars[i] = swap;
      chars[j] = tmp;
    }
  }

  return chars.join("");
}

/**
 * Generates a cryptographically strong password guaranteed to satisfy the
 * platform password policy (12-128 chars, all 4 unambiguous classes, never
 * equal to the user's email).
 */
export function generateSecurePassword(options: GeneratePasswordOptions = {}): string {
  const rawLength = options.length ?? DEFAULT_GENERATED_PASSWORD_LENGTH;
  const length = Math.max(
    PASSWORD_MIN_LENGTH,
    Math.min(PASSWORD_MAX_LENGTH, Math.floor(rawLength)),
  );
  const getRandomValues = options.getRandomValues ?? defaultGetRandomValues;
  const normalizedEmail = options.email?.trim().toLowerCase() ?? "";

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const candidate = generateCandidate(length, getRandomValues);
    if (!normalizedEmail || candidate.toLowerCase() !== normalizedEmail) {
      return candidate;
    }
  }

  return generateCandidate(length, getRandomValues);
}
