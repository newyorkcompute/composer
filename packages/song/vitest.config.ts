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
      exclude: [
        "src/**/*.test.ts",
        "src/globals.d.ts",
        "src/test-fixtures.ts",
        "src/demo.ts",
        "src/types.ts",
        "src/index.ts",
      ],
      // Floor from the first run of this package on its own. The app's tests cover more of it.
      thresholds: {
        lines: 87,
        statements: 83,
        functions: 84,
        branches: 71,
      },
    },
  },
});
