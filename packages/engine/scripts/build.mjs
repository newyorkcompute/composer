import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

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

/** Compiles one file per processor core at a time, and returns the compiled files. */
async function compile(sources, flags, folder) {
  const waiting = sources.map((source, index) => ({
    source,
    compiled: path.join(folder, `${index}.o`),
  }));
  const compiled = waiting.map((file) => file.compiled);
  const compileWaiting = async () => {
    for (let next = waiting.shift(); next; next = waiting.shift()) {
      await run("c++", [...flags, "-c", next.source, "-o", next.compiled]);
    }
  };
  const workers = Array.from({ length: os.availableParallelism() }, compileWaiting);
  try {
    await Promise.all(workers);
  } catch (error) {
    // The folder is deleted next, so nothing may still write to it.
    waiting.length = 0;
    await Promise.allSettled(workers);
    throw error;
  }
  return compiled;
}

/**
 * Compiles the engine with the computer's own C++ compiler, unless it is up to date. Only macOS
 * has a real output so far. Elsewhere it can render and keep time, which is enough for tests.
 */
export async function buildEngine({ arch = process.arch } = {}) {
  const isMac = process.platform === "darwin";
  const stampPath = `${enginePath}.arch`;
  const isBuilt =
    fs.existsSync(enginePath) &&
    fs.existsSync(stampPath) &&
    fs.readFileSync(stampPath, "utf8") === arch &&
    fs.statSync(enginePath).mtimeMs > newestSourceMs();
  if (isBuilt) return enginePath;

  const otherPlatform = isMac
    ? ["input-none.cpp", "output-none.cpp", "platform-other.cpp"]
    : ["hardware-mac.cpp", "input-mac.cpp", "output-mac.cpp", "platform-mac.mm"];
  const sources = fs
    .readdirSync(nativeDir)
    .filter((name) => /\.(cpp|mm)$/.test(name) && !otherPlatform.includes(name))
    .map((name) => path.join(nativeDir, name))
    .concat(effectsSources);
  const archFlags = isMac
    ? ["-arch", arch === "x64" ? "x86_64" : arch, "-mmacosx-version-min=12.0"]
    : ["-pthread"];
  const flags = [
    "-std=c++20",
    "-O2",
    "-Wall",
    "-Wextra",
    "-Werror",
    // Keeps the arithmetic, and so the sound, the same on every machine.
    "-ffp-contract=off",
    ...archFlags,
    ...(isMac ? ["-fobjc-arc"] : []),
  ];
  const libraries = isMac
    ? ["AudioToolbox", "CoreAudio", "Cocoa"].flatMap((name) => ["-framework", name])
    : ["-ldl"];

  fs.mkdirSync(path.dirname(enginePath), { recursive: true });
  // In a folder of its own first, so that a build that fails or overlaps leaves no broken program.
  const unfinished = fs.mkdtempSync(`${enginePath}-`);
  try {
    const compiled = await compile(sources, flags, unfinished);
    const program = path.join(unfinished, "composer-engine");
    await run("c++", [...archFlags, ...compiled, ...libraries, "-o", program]);
    fs.renameSync(program, enginePath);
  } catch (error) {
    throw new Error(`Could not compile Composer's audio engine.\n${error.stderr ?? ""}`, { cause: error });
  } finally {
    fs.rmSync(unfinished, { recursive: true, force: true });
  }
  fs.writeFileSync(stampPath, arch);
  return enginePath;
}

if (process.argv[1] === import.meta.filename) await buildEngine();
