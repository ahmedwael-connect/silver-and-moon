import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["test/**/*.test.ts"],
    globalSetup: ["./test/helpers/global-setup.ts"],
    env: {
      TZ: "Pacific/Auckland",
      ENABLE_DEV_AUTH: "true",
      SCRYPT_N: "1024",
    },
  },
});
