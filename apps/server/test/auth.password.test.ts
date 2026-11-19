import { describe, expect, it } from "vitest";
import { AuthError } from "../src/auth/errors.js";
import {
  DEFAULT_SCRYPT_N,
  hashPassword,
  needsRehash,
  validatePasswordPolicy,
  verifyPassword,
} from "../src/auth/password.js";

describe("password hashing & policy (unit)", () => {
  it("A01: hashes with salt, verifies, embeds params, matches OWASP production default, and detects rehash", async () => {
    expect(DEFAULT_SCRYPT_N).toBe(131_072);

    const h1 = await hashPassword("correct-horse-battery", 1024);
    const h2 = await hashPassword("correct-horse-battery", 1024);

    expect(h1).not.toBe(h2);
    expect(h1.startsWith("scrypt$1024$8$1$")).toBe(true);
    expect(await verifyPassword("correct-horse-battery", h1)).toBe(true);
    expect(await verifyPassword("wrong-password-1234", h1)).toBe(false);

    expect(needsRehash(h1, 1024)).toBe(false);
    expect(needsRehash(h1, 2048)).toBe(true);
    expect(needsRehash(h1, DEFAULT_SCRYPT_N)).toBe(true);

    // Production default cost round-trip
    const prodHash = await hashPassword("production-cost-password", DEFAULT_SCRYPT_N);
    expect(prodHash.startsWith(`scrypt$${DEFAULT_SCRYPT_N}$8$1$`)).toBe(true);
    expect(await verifyPassword("production-cost-password", prodHash)).toBe(true);
    expect(needsRehash(prodHash, DEFAULT_SCRYPT_N)).toBe(false);
  });

  it("A02: enforces 12-128 char policy, rejects password==email, accepts unicode and NFKC equivalence", async () => {
    expect(() => validatePasswordPolicy("short-11-ch", "a@b.com")).toThrowError(AuthError);
    expect(() => validatePasswordPolicy("x".repeat(129), "a@b.com")).toThrowError(AuthError);
    expect(() => validatePasswordPolicy("alice@example.com", "Alice@Example.com")).toThrowError(
      AuthError,
    );

    // Unicode and NFKC equivalence (fullwidth "Ａ" == ASCII "A")
    const compatA = "\uFF21bcd12345678";
    const asciiA = "Abcd12345678";
    expect(() => validatePasswordPolicy(compatA, "u@example.com")).not.toThrow();

    const hash = await hashPassword(compatA, 1024);
    expect(await verifyPassword(asciiA, hash)).toBe(true);
  });
});
