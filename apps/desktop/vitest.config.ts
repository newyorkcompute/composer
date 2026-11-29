import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const desktopRoot = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react()],
  root: desktopRoot,
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}"],
    // Verify runs on 4-vCPU GitHub runners; use every core.
    maxWorkers: "100%",
    coverage: {
      provider: "v8",
      reportsDirectory: "./coverage",
      reporter: ["text", "text-summary", "html", "json-summary", "lcov"],
      // Floor from the 2026-11-29 run after the interaction-hook and shell
      // tests (lines 81.13, statements 78.98, functions 81.47, branches 67.69).
      thresholds: {
        lines: 81,
        statements: 78,
        functions: 81,
        branches: 67,
      },
      include: ["src/**/*.{ts,tsx}"],
      exclude: [
        "src/**/*.test.{ts,tsx}",
        "src/test/**",
        "src/**/test-fixtures.ts",
        "src/**/demo.ts",
        "src/**/types.ts",
        "src/**/index.ts",
      ],
    },
  },
  resolve: {
    alias: {
      "@composer/desktop": path.resolve(desktopRoot, "./src"),
      "@": path.resolve(desktopRoot, "./src/renderer"),
    },
  },
});
