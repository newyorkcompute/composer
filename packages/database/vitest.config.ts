import { defineConfig } from "vitest/config";

export default defineConfig({
  root: import.meta.dirname,
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    // The migrations are SQL, so tests can't tell from imports that they changed.
    forceRerunTriggers: ["**/supabase/migrations/*.sql"],
    coverage: {
      provider: "v8",
      reportsDirectory: "./coverage",
      reporter: ["text", "text-summary", "html", "json-summary", "lcov"],
      include: ["src/**/*.ts"],
      exclude: ["src/**/*.test.ts"],
      thresholds: { lines: 90, statements: 90, functions: 90, branches: 80 },
    },
  },
});
