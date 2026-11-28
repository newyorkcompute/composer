import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const desktopRoot = import.meta.dirname;

export default defineConfig((env) => {
  const name =
    env.forgeConfigSelf &&
    "name" in env.forgeConfigSelf &&
    env.forgeConfigSelf.name
      ? env.forgeConfigSelf.name
      : "main_window";

  return {
    root: path.join(desktopRoot, "src/renderer"),
    build: {
      outDir: path.join(desktopRoot, ".vite/renderer", name),
      emptyOutDir: true,
    },
    plugins: [react()],
    resolve: {
      alias: {
        "@composer/desktop": path.join(desktopRoot, "src"),
        "@": path.join(desktopRoot, "src/renderer"),
      },
    },
  };
});
