import { globSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const desktopRoot = path.dirname(fileURLToPath(import.meta.url));

const testFiles = globSync("src/**/*.test.{ts,tsx}", { cwd: desktopRoot });

// Starting every test file afresh is slow, so files that leave nothing behind
// share a worker. A file that uses a DOM, mocks, or changes globals still gets
// its own. Files that share must restore any module state they change.
const LEAVES_STATE =
  /@vitest-environment|\bvi\.(mock|doMock|hoisted|stubGlobal|stubEnv|useFakeTimers|setSystemTime|resetModules|spyOn)\b|\bglobalThis\.|\bprocess\./;
const isolatedFiles = testFiles.filter((file) =>
  LEAVES_STATE.test(readFileSync(path.join(desktopRoot, file), "utf8")),
);

export default defineConfig({
  plugins: [react()],
  root: desktopRoot,
  test: {
    environment: "node",
    projects: [
      {
        extends: true,
        test: { name: "isolated", include: isolatedFiles },
      },
      {
        extends: true,
        test: {
          name: "shared",
          include: testFiles.filter((file) => !isolatedFiles.includes(file)),
          isolate: false,
        },
      },
    ],
    // GitHub gives private repos 2 CPUs; use both.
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
