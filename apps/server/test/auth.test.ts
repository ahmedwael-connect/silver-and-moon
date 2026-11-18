import { afterAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createDb } from "../src/db/client.js";

describe("auth stub and /me", () => {
  const db = createDb("postgresql://erp:erp@127.0.0.1:59999/erp_dev");

  afterAll(async () => {
    await db.destroy();
  });

  it("returns 401 when Authorization header is missing", async () => {
    const app = await buildApp({ db, logLevel: "silent", devApiToken: "test-token" });
    try {
      const response = await app.inject({ method: "GET", url: "/me" });
      expect(response.statusCode).toBe(401);
      expect(response.json()).toEqual({
        error: {
          code: "UNAUTHORIZED",
          message: "Invalid or missing bearer token",
        },
      });
    } finally {
      await app.close();
    }
  });

  it("returns 401 when bearer token is wrong", async () => {
    const app = await buildApp({ db, logLevel: "silent", devApiToken: "test-token" });
    try {
      const response = await app.inject({
        method: "GET",
        url: "/me",
        headers: { authorization: "Bearer wrong-token" },
      });
      expect(response.statusCode).toBe(401);
      expect(response.json()).toEqual({
        error: {
          code: "UNAUTHORIZED",
          message: "Invalid or missing bearer token",
        },
      });
    } finally {
      await app.close();
    }
  });

  it("returns 200 with stub user when bearer token matches DEV_API_TOKEN", async () => {
    const app = await buildApp({ db, logLevel: "silent", devApiToken: "test-token" });
    try {
      const response = await app.inject({
        method: "GET",
        url: "/me",
        headers: { authorization: "Bearer test-token" },
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({
        id: "dev-admin",
        roles: ["admin"],
      });
    } finally {
      await app.close();
    }
  });

  it("keeps /health public without an Authorization header", async () => {
    const app = await buildApp({ db, logLevel: "silent", devApiToken: "test-token" });
    try {
      const response = await app.inject({ method: "GET", url: "/health" });
      expect(response.statusCode).toBe(200);
    } finally {
      await app.close();
    }
  });
});
