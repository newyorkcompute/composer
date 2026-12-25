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
    // Electron opens localhost as 127.0.0.1. Vite's default listen is ::1
    // only, which leaves the window blank with ERR_CONNECTION_REFUSED.
    server: {
      host: "127.0.0.1",
    },
    // Vite would keep a stale copy of our own packages, and a new export in one
    // then leaves the window blank.
    optimizeDeps: { exclude: ["@composer/ai-music", "@composer/effects", "@composer/engine", "@composer/listen", "@composer/song", "@composer/ui"] },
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
