import path from "node:path";
import { defineConfig } from "vite";

const desktopRoot = import.meta.dirname;

export default defineConfig({
  resolve: {
    alias: {
      "@composer/desktop": path.join(desktopRoot, "src"),
      "@": path.join(desktopRoot, "src/renderer"),
    },
  },
});
