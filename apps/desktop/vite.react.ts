import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import babel from "@rolldown/plugin-babel";

/** React with React Compiler. The app and its tests both use this, so tests run what ships. */
export const reactPlugins = [react(), babel({ presets: [reactCompilerPreset()] })];
