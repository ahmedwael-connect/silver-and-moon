import { defineConfig } from "vitest/config";

process.env.TZ = "Pacific/Auckland";

export default defineConfig({
  test: {
    environment: "node",
    include: ["test/**/*.test.ts"],
  },
});
