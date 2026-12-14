import path from "node:path";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { defineConfig } from "@playwright/test";

const E2E_TRUSTED_PUBLISHER_KEYS = JSON.stringify([
  {
    keyId: "pub_e2e_f0281bcd",
    publisher: "Silver & Moon E2E",
    publicKeyPem:
      "-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEA9pJBB6/mC7FLQnHnJ4+QviM4oH+JWmuOOd2mglUtiII=\n-----END PUBLIC KEY-----\n",
  },
]);

export default defineConfig({
  testDir: "./e2e",
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  failOnFlakyTests: Boolean(process.env.CI),
  use: {
    baseURL: "http://127.0.0.1:5173",
    headless: true,
    reducedMotion: "reduce",
  },
  webServer: [
    {
      command: "pnpm --filter @erp/server exec tsx src/index.ts",
      url: "http://127.0.0.1:3001/health",
      cwd: "../..",
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
      env: {
        ...process.env,
        APP_ORIGIN: "http://127.0.0.1:5173",
        ENABLE_DEV_AUTH: "true",
        DEV_API_TOKEN: TEST_DEV_TOKEN,
        SCRYPT_N: "1024",
        LOGIN_IP_MAX_ATTEMPTS: "200",
        JOB_WORKER_ENABLED: "true",
        JOB_POLL_INTERVAL_MS: "500",
        PACKAGE_TRUSTED_PUBLIC_KEYS:
          process.env.PACKAGE_TRUSTED_PUBLIC_KEYS ?? E2E_TRUSTED_PUBLISHER_KEYS,
        APPS_PATHS: process.env.APPS_PATHS ?? path.resolve("..", "..", "starter-apps"),
        DB_MANAGER_ENABLED: process.env.DB_MANAGER_ENABLED ?? "true",
        DB_MASTER_PASSWORD: process.env.DB_MASTER_PASSWORD ?? "e2e-db-master-password-1234",
      },
    },
    {
      command: "pnpm --filter web exec vite --host 127.0.0.1 --port 5173",
      url: "http://127.0.0.1:5173",
      cwd: "../..",
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
  ],
});
