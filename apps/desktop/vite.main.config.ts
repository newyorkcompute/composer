import path from "node:path";
import { defineConfig } from "vite";

const desktopRoot = import.meta.dirname;

// A packaged app has no settings of its own, so it keeps the address that was set when it was built.
const { COMPOSER_SERVER_URL } = process.env;

export default defineConfig({
  define: COMPOSER_SERVER_URL
    ? { "process.env.COMPOSER_SERVER_URL": JSON.stringify(COMPOSER_SERVER_URL) }
    : {},
  resolve: {
    alias: {
      "@composer/desktop": path.join(desktopRoot, "src"),
      "@": path.join(desktopRoot, "src/renderer"),
    },
  },
});
