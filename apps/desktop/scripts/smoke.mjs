/* global console, process */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const desktopRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const workspaceRoot = path.resolve(desktopRoot, "../..");

const requiredFiles = [
  "forge.config.ts",
  "vite.main.config.ts",
  "vite.preload.config.ts",
  "vite.renderer.config.ts",
  "src/main.ts",
  "src/preload.ts",
  "src/renderer/index.html",
  "src/renderer/main.tsx",
  "src/app-metadata.ts",
  "project.json",
];

const failures = [];

for (const relativePath of requiredFiles) {
  const absolutePath = path.join(desktopRoot, relativePath);
  if (!fs.existsSync(absolutePath)) {
    failures.push(`Missing required file: ${relativePath}`);
  }
}

const nxConfigPath = path.join(workspaceRoot, "nx.json");
if (!fs.existsSync(nxConfigPath)) {
  failures.push("Missing workspace file: nx.json");
}

const indexHtml = fs.readFileSync(
  path.join(desktopRoot, "src/renderer/index.html"),
  "utf8",
);

if (!indexHtml.includes("Content-Security-Policy")) {
  failures.push("Renderer index.html is missing a Content-Security-Policy meta tag");
}
if (!indexHtml.includes("worker-src 'self' blob:")) {
  failures.push("Renderer CSP does not allow Tone.js's blob timing worker");
}

if (!indexHtml.includes('./main.tsx')) {
  failures.push("Renderer index.html does not reference main.tsx entry");
}

const preloadSource = fs.readFileSync(
  path.join(desktopRoot, "src/preload.ts"),
  "utf8",
);
if (!preloadSource.includes('exposeInMainWorld("composer"')) {
  failures.push("Preload does not expose the typed Composer API");
}
if (!preloadSource.includes("settingsGetOpenAi")) {
  failures.push("Preload is missing OpenAI settings IPC channels");
}
if (!preloadSource.includes("getOpenAi")) {
  failures.push("Preload does not expose OpenAI settings methods");
}
if (preloadSource.includes("ipcRenderer:")) {
  failures.push("Preload exposes raw ipcRenderer access");
}

const mainSource = fs.readFileSync(path.join(desktopRoot, "src/main.ts"), "utf8");

for (const secureDefault of [
  "contextIsolation: true",
  "nodeIntegration: false",
  "sandbox: true",
  "webSecurity: true",
]) {
  if (!mainSource.includes(secureDefault)) {
    failures.push(`main.ts missing secure default: ${secureDefault}`);
  }
}

const playbackSource = fs.readFileSync(
  path.join(desktopRoot, "src/renderer/lib/audio/playback-engine.ts"),
  "utf8",
);
if (playbackSource.includes("Tone.Transport")) {
  failures.push(
    "Playback uses the legacy Tone.Transport singleton instead of the context-current transport",
  );
}
if (!playbackSource.includes("Tone.getTransport()")) {
  failures.push("Playback does not use Tone.getTransport()");
}

if (failures.length > 0) {
  console.error("Desktop smoke checks failed:\n");
  for (const failure of failures) {
    console.error(`- ${failure}`);
  }
  process.exit(1);
}

console.log("Desktop smoke checks passed.");
