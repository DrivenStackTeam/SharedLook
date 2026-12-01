import { defineConfig } from "vitest/config";

// Standalone on purpose: tests cover pure functions only, so they skip
// vite.config.ts and its React/Tailwind plugins.
export default defineConfig({
  test: {
    environment: "node",
  },
});
