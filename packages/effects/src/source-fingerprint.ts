import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

/** Where effects.wasm says which source it was built from. */
export const SOURCE_SECTION = "source";

/** Changes with the C++ source. */
export function sourceFingerprint(): string {
  const hash = createHash("sha256");
  const sources = readdirSync(import.meta.dirname).filter((file) => /\.(h|cpp)$/.test(file));
  for (const file of sources.sort()) {
    hash.update(readFileSync(path.join(import.meta.dirname, file), "utf8").replaceAll("\r\n", "\n"));
  }
  return hash.digest("hex");
}
