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
  "/health",
  "/me",
] as const;

export type ApiPrefix = (typeof API_PREFIXES)[number];
