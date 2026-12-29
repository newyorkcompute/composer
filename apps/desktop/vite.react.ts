import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import babel from "@rolldown/plugin-babel";

/** React with React Compiler. The app and its tests both use this, so tests run what ships. */
// Keep @babel/core on 7. With 8, React Compiler 1.0 skips more components and says nothing.
export const reactPlugins = [react(), babel({ presets: [reactCompilerPreset()] })];
