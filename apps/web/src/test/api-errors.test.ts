import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { ERROR_CODES } from "@erp/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { apiRequest } from "@/lib/api/client";
import {
  ApiError,
  ContractError,
  ERROR_MESSAGE_KEYS,
  getErrorMessage,
  NetworkError,
  NonJsonResponseError,
  TimeoutError,
} from "@/lib/errors";
import { i18n } from "@/lib/i18n";
import { queryKeys } from "@/lib/query-keys";

function walkSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...walkSourceFiles(full));
    } else if (entry.endsWith(".ts") || entry.endsWith(".tsx")) {
      out.push(full);
    }
  }
  return out;
}

describe("M4.1 API Client & Error Model (W01–W03, W07, W08, W10)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("W01: X-Company-Id is sent on /data and /catalog requests from companyId and omitted on /auth/*", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );

    const companyUuid = "11111111-1111-1111-1111-111111111111";

    await apiRequest("/catalog", { companyId: companyUuid });
    expect((fetchSpy.mock.calls[0]?.[1]?.headers as Record<string, string>)["X-Company-Id"]).toBe(
      companyUuid,
    );

    await apiRequest("/data/sales/invoice", { companyId: companyUuid });
    expect((fetchSpy.mock.calls[1]?.[1]?.headers as Record<string, string>)["X-Company-Id"]).toBe(
      companyUuid,
    );

    await apiRequest("/auth/me", { companyId: companyUuid });
    expect(
      (fetchSpy.mock.calls[2]?.[1]?.headers as Record<string, string>)["X-Company-Id"],
    ).toBeUndefined();
  });

  it("W02: error envelope becomes ApiError and captures Retry-After", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: "TOO_MANY_ATTEMPTS",
            message: "Slow down",
            details: [{ field: "email", code: "LOCKED", message: "Locked" }],
          },
        }),
        {
          status: 429,
          headers: {
            "Content-Type": "application/json",
            "Retry-After": "42",
          },
        },
      ),
    );

    await expect(apiRequest("/auth/login", { method: "POST" })).rejects.toSatisfy(
      (err: unknown) => {
        expect(err).toBeInstanceOf(ApiError);
        const apiErr = err as ApiError;
        expect(apiErr.status).toBe(429);
        expect(apiErr.code).toBe("TOO_MANY_ATTEMPTS");
        expect(apiErr.retryAfter).toBe(42);
        expect(apiErr.details).toHaveLength(1);
        return true;
      },
    );
  });

  it("W03: network failure, timeout, non-JSON body, and contract mismatch become distinct typed errors", async () => {
    // 1. NetworkError
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(apiRequest("/auth/me")).rejects.toBeInstanceOf(NetworkError);

    // 2. TimeoutError
    vi.spyOn(globalThis, "fetch").mockImplementationOnce((_input, init) => {
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("Aborted", "AbortError"));
        });
      });
    });
    await expect(apiRequest("/auth/me", { timeoutMs: 20 })).rejects.toBeInstanceOf(TimeoutError);

    // 3. NonJsonResponseError
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("<html>502 Bad Gateway</html>", { status: 502 }),
    );
    await expect(apiRequest("/auth/me")).rejects.toBeInstanceOf(NonJsonResponseError);

    // 4. ContractError
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ unexpected: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    await expect(
      apiRequest("/auth/me", { schema: z.object({ id: z.string() }) }),
    ).rejects.toBeInstanceOf(ContractError);
  });

  it("W07: every code in ERROR_CODES has a message key and a non-empty English string", () => {
    for (const code of ERROR_CODES) {
      const key = ERROR_MESSAGE_KEYS[code];
      expect(key).toBe(`errors.${code}`);
      const translated = i18n.t(key);
      expect(translated).not.toBe(key);
      expect(translated.length).toBeGreaterThan(0);
    }

    const retryMsg = getErrorMessage(
      i18n.t.bind(i18n),
      new ApiError(429, "TOO_MANY_ATTEMPTS", "raw", undefined, 15),
    );
    expect(retryMsg).toContain("15");
  });

  it("W08: query keys that depend on company contain the company code", () => {
    expect(queryKeys.catalog.byCompany("CAIRO")).toContain("CAIRO");
    expect(queryKeys.data.list("DUBAI", "sales", "invoice")).toContain("DUBAI");
    expect(queryKeys.data.detail("MAIN", "sales", "invoice", "123")).toContain("MAIN");
  });

  it("W10: fetch is never called outside lib/api and no physical Tailwind utilities are used", () => {
    const srcRoot = path.resolve(import.meta.dirname, "..");
    const files = walkSourceFiles(srcRoot);
    const fetchViolations: string[] = [];
    const rtlViolations: string[] = [];

    for (const file of files) {
      const rel = path.relative(srcRoot, file).replace(/\\/g, "/");
      if (rel.startsWith("test/")) {
        continue;
      }
      const text = readFileSync(file, "utf8");
      if (!rel.startsWith("lib/api/") && /\bfetch\s*\(/.test(text)) {
        fetchViolations.push(rel);
      }
      if (/\b(?:ml|mr|pl|pr|left|right)-\d/.test(text)) {
        rtlViolations.push(rel);
      }
    }

    expect(fetchViolations).toEqual([]);
    expect(rtlViolations).toEqual([]);
  });
});
