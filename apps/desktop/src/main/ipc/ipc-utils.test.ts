import { describe, expect, it } from "vitest";
import {
  parseEditHistoryState,
  parseImportContext,
  parseProjectDirtyState,
  parseSyncPreviewManifestInput,
  toUint8Array,
} from "./ipc-utils";

describe("toUint8Array", () => {
  it("accepts Uint8Array, ArrayBuffer, and typed array views", () => {
    const bytes = new Uint8Array([1, 2, 3]);
    expect(toUint8Array(bytes)).toBe(bytes);

    const buffer = bytes.buffer;
    expect(toUint8Array(buffer)).toEqual(bytes);

    const view = new Uint16Array([0x0201, 0x0403]);
    expect(toUint8Array(view)).toEqual(new Uint8Array([1, 2, 3, 4]));
  });

  it("returns null for unsupported values", () => {
    expect(toUint8Array("not-bytes")).toBeNull();
    expect(toUint8Array(null)).toBeNull();
    expect(toUint8Array(42)).toBeNull();
  });
});

describe("parseImportContext", () => {
  it("returns projectGeneration for valid context objects", () => {
    expect(parseImportContext({ projectGeneration: 3 })).toBe(3);
    expect(parseImportContext({ projectGeneration: 0 })).toBe(0);
  });

  it("rejects invalid context shapes", () => {
    expect(() => parseImportContext(null)).toThrow(/Invalid import context/i);
    expect(() => parseImportContext({ projectGeneration: 1.5 })).toThrow(
      /Invalid import context/i,
    );
    expect(() => parseImportContext({})).toThrow(/Invalid import context/i);
  });
});

describe("parseEditHistoryState", () => {
  it("accepts valid edit history state", () => {
    expect(parseEditHistoryState({ canUndo: true, canRedo: false })).toEqual({
      canUndo: true,
      canRedo: false,
    });
  });

  it("rejects invalid edit history state", () => {
    expect(() => parseEditHistoryState(null)).toThrow(
      /Invalid edit history state/i,
    );
    expect(() => parseEditHistoryState({ canUndo: true })).toThrow(
      /Invalid edit history state/i,
    );
    expect(() =>
      parseEditHistoryState({ canUndo: "yes", canRedo: false }),
    ).toThrow(/Invalid edit history state/i);
  });
});

describe("parseSyncPreviewManifestInput", () => {
  it("validates asset count, string length, and relative paths", () => {
    expect(
      parseSyncPreviewManifestInput({
        projectGeneration: 1,
        assets: ["assets/a.wav"],
      }),
    ).toEqual({
      projectGeneration: 1,
      assets: ["assets/a.wav"],
    });

    expect(() =>
      parseSyncPreviewManifestInput({
        projectGeneration: 1,
        assets: ["../escape.wav"],
      }),
    ).toThrow(/assets directory/i);

    expect(() =>
      parseSyncPreviewManifestInput({
        projectGeneration: 1,
        assets: ["".padEnd(513, "a")],
      }),
    ).toThrow(/Invalid preview manifest/i);
  });
});

describe("parseProjectDirtyState", () => {
  it("accepts generation and monotonic sequence", () => {
    expect(
      parseProjectDirtyState({
        contentDirty: false,
        previewActive: true,
        projectGeneration: 4,
        sequence: 2,
      }),
    ).toEqual({
      contentDirty: false,
      previewActive: true,
      projectGeneration: 4,
      sequence: 2,
    });
  });
});
