import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const nativeDir = path.join(root, "native");
/** Our own effects are written once, for this engine and the browser's. */
const effectsDir = path.join(root, "../effects/src");
const effectsSources = ["effects.cpp", "recipe.cpp"].map((name) => path.join(effectsDir, name));

/** Where the program is after a build. */
export const enginePath = path.join(root, "build/composer-engine");

function newestSourceMs() {
  const files = [nativeDir, effectsDir].flatMap((folder) =>
    fs.readdirSync(folder).map((name) => path.join(folder, name)),
  );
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

  const otherPlatform = isMac
    ? ["output-none.cpp", "platform-other.cpp"]
    : ["output-mac.cpp", "platform-mac.mm"];
  const sources = fs
    .readdirSync(nativeDir)
    .filter((name) => /\.(cpp|mm)$/.test(name) && !otherPlatform.includes(name))
    .map((name) => path.join(nativeDir, name))
    .concat(effectsSources);
  const platformFlags = isMac
    ? ["-arch", arch === "x64" ? "x86_64" : arch, "-mmacosx-version-min=12.0", "-fobjc-arc"]
    : ["-pthread"];
  const libraries = isMac
    ? ["AudioToolbox", "CoreAudio", "Cocoa"].flatMap((name) => ["-framework", name])
    : ["-ldl"];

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
