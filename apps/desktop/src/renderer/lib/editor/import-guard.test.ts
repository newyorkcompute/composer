import { describe, expect, it } from "vitest";
import {
  beginImportBatch,
  bumpProjectGeneration,
  createImportGuard,
  isImportStale,
} from "./import-guard";

describe("import guard", () => {
  it("invalidates imports after project replacement", () => {
    let guard = createImportGuard();
    guard = bumpProjectGeneration(guard, 1);
    const { token } = beginImportBatch(guard);

    guard = bumpProjectGeneration(guard, 2);
    expect(isImportStale(guard, token)).toBe(true);
  });

  it("invalidates imports after a newer batch starts", () => {
    let guard = bumpProjectGeneration(createImportGuard(), 1);
    const first = beginImportBatch(guard);
    guard = first.guard;
    const second = beginImportBatch(guard);

    expect(isImportStale(second.guard, first.token)).toBe(true);
    expect(isImportStale(second.guard, second.token)).toBe(false);
  });
});
