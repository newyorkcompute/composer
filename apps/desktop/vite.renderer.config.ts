import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  root: path.join(__dirname, "src/renderer"),
  plugins: [react()],
  resolve: {
    alias: {
      "@composer/desktop": path.join(__dirname, "src"),
      "@": path.join(__dirname, "src/renderer"),
    },
  },
});
