export const PLATFORM_VERSION = "0.0.1";

export interface HealthResponse {
  status: "ok";
  db: "up" | "down";
  version: string;
}

export interface ErrorResponse {
  error: {
    code: string;
    message: string;
  };
}

export interface AuthUser {
  id: string;
  roles: string[];
}

export * from "./metadata.js";
export * from "./rebuild.js";
