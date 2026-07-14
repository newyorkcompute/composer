import path from "node:path";
import { defineConfig } from "vite";

export default defineConfig({
  resolve: {
    alias: {
      "@composer/desktop": path.join(__dirname, "src"),
      "@": path.join(__dirname, "src/renderer"),
    },
  },
});
