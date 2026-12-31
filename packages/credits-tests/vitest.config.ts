import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

const folder = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  root: import.meta.dirname,
  resolve: {
    alias: {
      "@composer/desktop": folder("../../apps/desktop/src"),
      "@": folder("../../apps/web"),
      // It stops server code from reaching the browser, by failing outside a Next.js build.
      "server-only": fileURLToPath(new URL("empty.js", import.meta.resolve("server-only"))),
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    setupFiles: ["src/server-stand-ins.ts"],
    // Postgres in memory starts in 3 seconds, but in over 10 on a busy computer.
    hookTimeout: 60_000,
  },
});
