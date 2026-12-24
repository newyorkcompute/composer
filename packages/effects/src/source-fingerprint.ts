import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

/** Where effects.wasm says which source it was built from. */
export const SOURCE_SECTION = "source";

/** Changes with the C++ source. */
export function sourceFingerprint(): string {
  const hash = createHash("sha256");
  for (const file of ["effects.h", "effects.cpp"]) {
    hash.update(readFileSync(path.join(import.meta.dirname, file), "utf8").replaceAll("\r\n", "\n"));
  }
  return hash.digest("hex");
}
