export const BRAND_NAME = "Silver & Moon";

/**
 * Single source of truth for all top-level HTTP API route prefixes.
 * Consumed by:
 * - Vite dev proxy (`apps/web/vite.config.ts`)
 * - Browser route collision check (`X01`)
 * - Server registered route audit (`X03`)
 */
export const API_PREFIXES = [
  "/auth",
  "/data",
  "/catalog",
  "/meta",
  "/admin",
  "/currencies",
  "/health",
  "/me",
  "/public",
] as const;

export type ApiPrefix = (typeof API_PREFIXES)[number];

/**
 * Exact API endpoint paths that live under a top-level segment shared with a
 * browser route (e.g. `/db/manager` SPA vs `/db/list` & `/db/manager/*` API).
 */
export const EXACT_API_ROUTES = [
  "/db/list",
  "/db/manager/list",
  "/db/manager/create",
  "/db/manager/delete",
] as const;

export type ExactApiRoute = (typeof EXACT_API_ROUTES)[number];

/**
 * Shared test-only dev auth token (>= 24 chars, never used outside NODE_ENV=test / E2E).
 */
export const TEST_DEV_TOKEN = "test-only-dev-api-token-silver-and-moon-01";

/**
 * Published or placeholder tokens that are forbidden whenever ENABLE_DEV_AUTH=true.
 */
export const FORBIDDEN_DEV_TOKENS = [
  "dev-secret-token",
  "change-me-to-a-random-32-char-local-dev-token",
] as const;
