import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { offline } from "./scripts/offline.ts";

export default defineConfig({
  plugins: [react(), offline()],
  server: { port: 5173 },
  // MathLive and Compute Engine are ~2 MB together. The app is local-first
  // and cached by the service worker, so one big chunk is fine.
  build: { chunkSizeWarningLimit: 3000 },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
  },
});
