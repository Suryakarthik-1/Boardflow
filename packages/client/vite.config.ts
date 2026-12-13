import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The dev server proxies /api and /ws to the Boardflow server so the client
// only ever talks to its own origin (no CORS surprises in development).
export default defineConfig({
  plugins: [react()],
  // Let Vite process the asset package's ?url imports directly in dev.
  optimizeDeps: { exclude: ["@tldraw/assets/imports.vite"] },
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8080",
        changeOrigin: true,
      },
      "/ws": {
        target: "ws://127.0.0.1:8080",
        ws: true,
      },
    },
  },
});
