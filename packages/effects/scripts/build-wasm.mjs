/**
 * Builds src/effects.wasm from the C++ source. The result is committed, so that only those who
 * change the source need a compiler. Run it with `npx nx run effects:build-wasm`.
 */
import { appendFileSync } from "node:fs";
import path from "node:path";
import { SOURCE_SECTION, sourceFingerprint } from "../src/source-fingerprint.ts";
import { compile, sourceDirectory } from "./compiler.mjs";

const output = path.join(sourceDirectory, "effects.wasm");

compile([
  "--target=wasm32",
  "-nostdlib",
  "-mbulk-memory",
  "-fno-builtin-memset",
  "-fno-builtin-memcpy",
  "-Wl,--no-entry,--strip-all,--export=__heap_base",
  path.join(sourceDirectory, "effects.cpp"),
  path.join(sourceDirectory, "recipe.cpp"),
  "-o",
  output,
]);

// A test compares this with the source, so that nobody forgets to build.
const name = Buffer.from(SOURCE_SECTION);
const content = Buffer.concat([Buffer.from([name.length]), name, Buffer.from(sourceFingerprint())]);
appendFileSync(output, Buffer.concat([Buffer.from([0, content.length]), content]));
