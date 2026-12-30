import path from "node:path";
import { defineConfig } from "vite";

const desktopRoot = import.meta.dirname;

// A packaged app has no settings of its own, so it keeps the address that was set when it was built.
const { COMPOSER_SERVER_URL, COMPOSER_SIGNING_IDENTITY, COMPOSER_RELEASE } = process.env;

export default defineConfig({
  // As in vite.renderer.config.ts.
  build: { rolldownOptions: { output: { minify: { mangle: false, compress: true, codegen: true } } } },
  define: {
    "process.env.COMPOSER_IS_SIGNED": JSON.stringify(String(Boolean(COMPOSER_SIGNING_IDENTITY))),
    ...(COMPOSER_SERVER_URL && { "process.env.COMPOSER_SERVER_URL": JSON.stringify(COMPOSER_SERVER_URL) }),
    // Set by `npm run package:mac`. Other builds report nothing, so tests don't count as people.
    "process.env.COMPOSER_RELEASE": JSON.stringify(COMPOSER_RELEASE ?? ""),
  },
  resolve: {
    alias: {
      "@composer/desktop": path.join(desktopRoot, "src"),
      "@": path.join(desktopRoot, "src/renderer"),
    },
  },
});
