import { execFileSync } from "node:child_process";
import path from "node:path";

export const sourceDirectory = path.join(import.meta.dirname, "../src");

/** Without -ffp-contract=off, some processors round differently and the sound changes. */
const SHARED_FLAGS = ["-std=c++20", "-O3", "-Wall", "-Wextra", "-Werror", "-fno-exceptions", "-ffp-contract=off"];

/** Set CXX to use another clang. Apple's has no WebAssembly, but Homebrew's `llvm` with `lld` does. */
export function compile(flags) {
  execFileSync(process.env.CXX ?? "clang++", [...SHARED_FLAGS, ...flags], { stdio: "inherit" });
}
