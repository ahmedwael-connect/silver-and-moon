import { API_PREFIXES, EXACT_API_ROUTES } from "@erp/shared/routes";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { defineConfig } from "vite";

const apiTarget = process.env.VITE_API_TARGET ?? "http://127.0.0.1:3001";

const proxyConfig = {
  target: apiTarget,
  changeOrigin: true,
};

const proxy = Object.fromEntries(
  [...API_PREFIXES, ...EXACT_API_ROUTES].map((prefix) => [prefix, proxyConfig]),
);

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
  server: {
    port: 5173,
    proxy,
  },
});
