import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const nativeDir = path.join(root, "native");

/** Where the program is after a build. */
export const enginePath = path.join(root, "build/composer-engine");

function newestSourceMs() {
  const files = fs.readdirSync(nativeDir).map((name) => path.join(nativeDir, name));
  return Math.max(...[...files, import.meta.filename].map((file) => fs.statSync(file).mtimeMs));
}

/**
 * Compiles the engine with the computer's own C++ compiler, unless it is up to date. Only macOS
 * has a real output so far. Elsewhere it can render and keep time, which is enough for tests.
 */
export function buildEngine({ arch = process.arch } = {}) {
  const isMac = process.platform === "darwin";
  const stampPath = `${enginePath}.arch`;
  const isBuilt =
    fs.existsSync(enginePath) &&
    fs.existsSync(stampPath) &&
    fs.readFileSync(stampPath, "utf8") === arch &&
    fs.statSync(enginePath).mtimeMs > newestSourceMs();
  if (isBuilt) return enginePath;

  const otherOutput = isMac ? "output-none.cpp" : "output-mac.cpp";
  const sources = fs
    .readdirSync(nativeDir)
    .filter((name) => name.endsWith(".cpp") && name !== otherOutput)
    .map((name) => path.join(nativeDir, name));
  const platformFlags = isMac
    ? ["-arch", arch === "x64" ? "x86_64" : arch, "-mmacosx-version-min=12.0"]
    : ["-pthread"];
  const libraries = isMac ? ["-framework", "AudioToolbox", "-framework", "CoreAudio"] : [];

  fs.mkdirSync(path.dirname(enginePath), { recursive: true });
  // Under another name first, so that a build that fails or overlaps leaves no broken program.
  const unfinishedPath = `${enginePath}.${process.pid}`;
  const { status, error } = spawnSync(
    "c++",
    [
      "-std=c++20",
      "-O2",
      "-Wall",
      "-Wextra",
      "-Werror",
      // Keeps the arithmetic, and so the sound, the same on every machine.
      "-ffp-contract=off",
      ...platformFlags,
      ...sources,
      ...libraries,
      "-o",
      unfinishedPath,
    ],
    { stdio: "inherit" },
  );
  if (status !== 0) {
    throw new Error("Could not compile Composer's audio engine.", { cause: error });
  }
  fs.renameSync(unfinishedPath, enginePath);
  fs.writeFileSync(stampPath, arch);
  return enginePath;
}

if (process.argv[1] === import.meta.filename) buildEngine();
