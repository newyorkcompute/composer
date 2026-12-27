import { fileURLToPath } from "node:url";

import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  root: import.meta.dirname,
  resolve: {
    alias: {
      "@": import.meta.dirname,
      // It stops server code from reaching the browser, by failing outside a Next.js build.
      "server-only": fileURLToPath(new URL("empty.js", import.meta.resolve("server-only"))),
    },
  },
  test: {
    environment: "node",
    include: ["**/*.test.{ts,tsx}"],
    // Postgres in memory starts in 3 seconds, but in over 10 on a busy computer.
    hookTimeout: 60_000,
    exclude: ["node_modules", ".next"],
    coverage: {
      provider: "v8",
      reportsDirectory: "./coverage",
      reporter: ["text", "text-summary", "html", "json-summary", "lcov"],
      include: ["{app,components,lib}/**/*.{ts,tsx}"],
      exclude: ["**/*.test.{ts,tsx}", "**/*.test-helpers.ts"],
    },
  },
});
