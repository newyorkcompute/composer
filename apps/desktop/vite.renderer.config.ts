import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig((env) => {
  const name =
    env.forgeConfigSelf &&
    "name" in env.forgeConfigSelf &&
    env.forgeConfigSelf.name
      ? env.forgeConfigSelf.name
      : "main_window";

  return {
    root: path.join(__dirname, "src/renderer"),
    build: {
      outDir: path.join(__dirname, ".vite/renderer", name),
      emptyOutDir: true,
    },
    plugins: [react()],
    resolve: {
      alias: {
        "@composer/desktop": path.join(__dirname, "src"),
        "@": path.join(__dirname, "src/renderer"),
      },
    },
  };
});
