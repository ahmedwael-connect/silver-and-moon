import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { defineConfig } from "vite";

const apiTarget = process.env.VITE_API_TARGET ?? "http://127.0.0.1:3001";

const proxyConfig = {
  target: apiTarget,
  changeOrigin: true,
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/auth": proxyConfig,
      "/data": proxyConfig,
      "/catalog": proxyConfig,
      "/meta": proxyConfig,
      "/admin": proxyConfig,
      "/health": proxyConfig,
      "/me": proxyConfig,
    },
  },
});
