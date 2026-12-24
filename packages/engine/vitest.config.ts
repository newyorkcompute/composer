import { defineConfig } from "vitest/config";

export default defineConfig({
  root: import.meta.dirname,
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    globalSetup: ["./scripts/build-for-tests.mjs"],
    // Real time passes in the tests that run the engine live.
    testTimeout: 20_000,
    coverage: {
      provider: "v8",
      reportsDirectory: "./coverage",
      reporter: ["text", "text-summary", "html", "json-summary", "lcov"],
      include: ["src/**/*.ts"],
      exclude: ["src/**/*.test.ts", "src/test-engine.ts", "src/index.ts"],
      thresholds: { lines: 90, statements: 90, functions: 90, branches: 75 },
    },
  },
});
