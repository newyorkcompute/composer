import { globSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

import { reactPlugins } from "./vite.react.ts";

const desktopRoot = path.dirname(fileURLToPath(import.meta.url));

const testFiles = globSync("src/**/*.test.{ts,tsx}", { cwd: desktopRoot });

// Starting every test file afresh is slow, so files that leave nothing behind
// share a worker. A file that uses mocks or changes globals still gets its own.
// Files that share must restore any module state they change; one that can't
// says `@vitest-environment node`.
const MOCKS =
  /\bvi\.(mock|doMock|hoisted|stubGlobal|stubEnv|useFakeTimers|setSystemTime|resetModules|spyOn)\b/;
const NEEDS_OWN_WORKER = /@vitest-environment node|\bglobalThis\.|\bprocess\./;
const USES_DOM = /@vitest-environment jsdom/;

const isolatedFiles: string[] = [];
// These share a window as well, which setup-shared-dom.ts clears after each file.
const domFiles: string[] = [];
const sharedFiles: string[] = [];
for (const file of testFiles) {
  const source = readFileSync(path.join(desktopRoot, file), "utf8");
  if (MOCKS.test(source)) isolatedFiles.push(file);
  else if (USES_DOM.test(source)) domFiles.push(file);
  else if (NEEDS_OWN_WORKER.test(source)) isolatedFiles.push(file);
  else sharedFiles.push(file);
}

export default defineConfig({
  plugins: reactPlugins,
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
          include: sharedFiles,
          isolate: false,
        },
      },
      {
        extends: true,
        test: {
          name: "dom",
          include: domFiles,
          environment: "jsdom",
          isolate: false,
          // Vitest runs these for every file, while an import runs once a worker.
          setupFiles: ["./src/test/setup-react.ts", "./src/test/setup-shared-dom.ts"],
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
