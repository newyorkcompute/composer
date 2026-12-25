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
      exclude: ["src/**/*.test.ts", "src/**/*.test-helpers.ts", "src/index.ts"],
      // Floor from the run that trimmed the ElevenLabs stream reader.
      thresholds: { lines: 89, statements: 89, functions: 95, branches: 78 },
    },
  },
});
