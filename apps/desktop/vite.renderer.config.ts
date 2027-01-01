import path from "node:path";
import { defineConfig } from "vite";

import { reactPlugins } from "./vite.react.ts";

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
    root: path.join(desktopRoot, "src/renderer"),
    build: {
      // Error reports then name the function that failed. Our code is public anyway.
      rolldownOptions: { output: { minify: { mangle: false, compress: true, codegen: true } } },
      outDir: path.join(desktopRoot, ".vite/renderer", name),
      emptyOutDir: true,
    },
    // Vite prepares packages when the dev app starts. One that it finds later, because only a worker
    // or a song's encoder uses it, makes it reload the window in the middle of what the person is doing.
    optimizeDeps: { entries: ["index.html", "**/*.worker.ts", "**/*.worklet.ts", "**/encode-song.ts"] },
    plugins: reactPlugins,
    resolve: {
      // Forge turns this on. Our own packages would then load from node_modules,
      // where Vite tells the window to cache files for a year, so the app would
      // break after a pull that changes one.
      preserveSymlinks: false,
      alias: {
        "@composer/desktop": path.join(desktopRoot, "src"),
        "@": path.join(desktopRoot, "src/renderer"),
      },
    },
  };
});
