import { defineConfig } from "vitest/config";

export default defineConfig({
  root: import.meta.dirname,
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    // Nothing here has state outside its own file, so the files share a worker.
    isolate: false,
    coverage: {
      provider: "v8",
      reportsDirectory: "./coverage",
      reporter: ["text", "text-summary", "html", "json-summary", "lcov"],
      include: ["src/**/*.ts"],
      exclude: ["src/**/*.test.ts", "src/**/*.test-helpers.ts"],
      // The website's tests cover the rest: they run this client against the real server code.
      thresholds: { lines: 80, statements: 79, functions: 74, branches: 65 },
    },
  },
});
