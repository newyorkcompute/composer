import { describe, expect, it } from "vitest";

import { MAX_IMPORT_FILE_BYTES } from "@composer/desktop/shared/import-limits";
import { MusicCancelledError } from "@composer/ai-music/errors";
import {
  MAX_STEM_ZIP_COMPRESSED_BYTES,
  MAX_STEM_ZIP_ENTRIES,
} from "@composer/desktop/shared/music-stem-separation-constants";
import {
  assertStemZipCompressedSize,
  extractStemZipEntries,
  MusicStemZipError,
  readStemZipEntryStreamForTesting,
} from "./music-stem-zip";
import {
  assertYauzlOpens,
  buildStoreOnlyZip,
  MP3_FRAME_BYTES,
} from "./music-stem-zip.test-helpers";
import yauzl from "yauzl";

function trackProcessErrors(): {
  uncaught: unknown[];
  unhandled: unknown[];
  restore: () => void;
} {
  const uncaught: unknown[] = [];
  const unhandled: unknown[] = [];
  const onUncaught = (error: unknown) => {
    uncaught.push(error);
  };
  const onUnhandled = (reason: unknown) => {
    unhandled.push(reason);
  };
  process.on("uncaughtException", onUncaught);
  process.on("unhandledRejection", onUnhandled);
  return {
    uncaught,
    unhandled,
    restore: () => {
      process.off("uncaughtException", onUncaught);
      process.off("unhandledRejection", onUnhandled);
    },
  };
}

function buildLargeMp3Payload(byteLength: number): Uint8Array {
  const payload = new Uint8Array(byteLength);
  payload.set(MP3_FRAME_BYTES, 0);
  return payload;
}

async function openFirstZipEntry(
  zipBytes: Uint8Array,
): Promise<{ zipfile: yauzl.ZipFile; entry: yauzl.Entry }> {
  await assertYauzlOpens(zipBytes);
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(
      Buffer.from(zipBytes),
      { lazyEntries: true, validateEntrySizes: true },
      (error, zipfile) => {
        if (error || !zipfile) {
          reject(new Error("failed to open zip"));
          return;
        }
        zipfile.once("entry", (entry) => {
          resolve({ zipfile, entry });
        });
        zipfile.once("error", () => {
          reject(new Error("zip entry read failed"));
        });
        zipfile.readEntry();
      },
    );
  });
}

async function abortAfterTicks(
  controller: AbortController,
  ticks: number,
): Promise<void> {
  for (let index = 0; index < ticks; index += 1) {
    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });
  }
  controller.abort();
}

describe("assertStemZipCompressedSize", () => {
  it("allows compressed sizes above the single-file import limit up to the stem cap", () => {
    expect(() => assertStemZipCompressedSize(MAX_IMPORT_FILE_BYTES + 1)).not.toThrow();
    expect(() =>
      assertStemZipCompressedSize(MAX_STEM_ZIP_COMPRESSED_BYTES),
    ).not.toThrow();
    expect(() =>
      assertStemZipCompressedSize(MAX_STEM_ZIP_COMPRESSED_BYTES + 1),
    ).toThrow(/compressed size limit/i);
  });
});

describe("extractStemZipEntries", () => {
  it("extracts valid two-stem and four-stem archives", async () => {
    const twoStemZip = buildStoreOnlyZip([
      { name: "vocals.mp3", data: MP3_FRAME_BYTES },
      { name: "instrumental.mp3", data: MP3_FRAME_BYTES },
    ]);
    const twoStems = await extractStemZipEntries(twoStemZip);
    expect(twoStems).toHaveLength(2);
    expect(twoStems.map((stem) => stem.stemLabel)).toEqual([
      "vocals",
      "instrumental",
    ]);

    const fourStemZip = buildStoreOnlyZip([
      { name: "drums.mp3", data: MP3_FRAME_BYTES },
      { name: "bass.mp3", data: MP3_FRAME_BYTES },
      { name: "vocals.mp3", data: MP3_FRAME_BYTES },
      { name: "other.mp3", data: MP3_FRAME_BYTES },
    ]);
    const fourStems = await extractStemZipEntries(fourStemZip);
    expect(fourStems).toHaveLength(4);
  });

  // yauzl refuses parent and absolute paths, and turns backslashes into slashes,
  // before our own checks see them.
  it("rejects parent traversal segments without blocking dotted filenames", async () => {
    await expect(
      extractStemZipEntries(
        buildStoreOnlyZip([{ name: "sub/../vocals.mp3", data: MP3_FRAME_BYTES }]),
      ),
    ).rejects.toMatchObject({
      name: "MusicStemZipError",
      message: expect.stringMatching(/malformed/i),
    });

    const dotted = await extractStemZipEntries(
      buildStoreOnlyZip([{ name: "..mp3", data: MP3_FRAME_BYTES }]),
    );
    expect(dotted).toHaveLength(1);
  });

  it("rejects absolute paths", async () => {
    await expect(
      extractStemZipEntries(
        buildStoreOnlyZip([{ name: "/etc/passwd.mp3", data: MP3_FRAME_BYTES }]),
      ),
    ).rejects.toMatchObject({
      name: "MusicStemZipError",
      message: expect.stringMatching(/malformed/i),
    });
  });

  it("rejects backslashes and nested paths", async () => {
    await expect(
      extractStemZipEntries(
        buildStoreOnlyZip([{ name: "dir\\vocals.mp3", data: MP3_FRAME_BYTES }]),
      ),
    ).rejects.toMatchObject({
      name: "MusicStemZipError",
      message: expect.stringMatching(/nested paths/i),
    });

    await expect(
      extractStemZipEntries(
        buildStoreOnlyZip([
          { name: "folder/vocals.mp3", data: MP3_FRAME_BYTES },
        ]),
      ),
    ).rejects.toMatchObject({
      name: "MusicStemZipError",
      message: expect.stringMatching(/nested paths/i),
    });
  });

  it("rejects duplicate case-normalized names and unsupported extensions", async () => {
    await expect(
      extractStemZipEntries(
        buildStoreOnlyZip([
          { name: "vocals.mp3", data: MP3_FRAME_BYTES },
          { name: "VOCALS.MP3", data: MP3_FRAME_BYTES },
        ]),
      ),
    ).rejects.toMatchObject({
      name: "MusicStemZipError",
      message: expect.stringMatching(/duplicate/i),
    });

    await expect(
      extractStemZipEntries(
        buildStoreOnlyZip([{ name: "readme.txt", data: new Uint8Array([1, 2, 3]) }]),
      ),
    ).rejects.toMatchObject({
      name: "MusicStemZipError",
      message: expect.stringMatching(/unsupported audio/i),
    });
  });

  it("rejects zip bombs, too many entries during enumeration, oversized archives, and malformed zips", async () => {
    const zipBombEntry = buildStoreOnlyZip([
      {
        name: "bomb.mp3",
        data: new Uint8Array(MAX_IMPORT_FILE_BYTES + 1).fill(0xff, 0, 4),
      },
    ]);
    await expect(extractStemZipEntries(zipBombEntry)).rejects.toMatchObject({
      name: "MusicStemZipError",
      message: expect.stringMatching(/per-file import limit/i),
    });

    const tooMany = Array.from({ length: MAX_STEM_ZIP_ENTRIES + 1 }, (_, index) => ({
      name: `stem-${index}.mp3`,
      data: MP3_FRAME_BYTES,
    }));
    await expect(extractStemZipEntries(buildStoreOnlyZip(tooMany))).rejects.toMatchObject({
      name: "MusicStemZipError",
      message: expect.stringMatching(/too many entries/i),
    });

    const oversizedZip = new Uint8Array(MAX_STEM_ZIP_COMPRESSED_BYTES + 1);
    await expect(extractStemZipEntries(oversizedZip)).rejects.toMatchObject({
      name: "MusicStemZipError",
      message: expect.stringMatching(/compressed size limit/i),
    });

    await expect(extractStemZipEntries(new Uint8Array([1, 2, 3, 4]))).rejects.toMatchObject({
      name: "MusicStemZipError",
      message: expect.stringMatching(/malformed/i),
    });
  });

  it("rejects invalid compression headers and CRC mismatches", async () => {
    await expect(
      extractStemZipEntries(
        buildStoreOnlyZip([
          {
            name: "bad-header.mp3",
            data: MP3_FRAME_BYTES,
            crcOverride: 0,
          },
        ]),
      ),
    ).rejects.toMatchObject({
      name: "MusicStemZipError",
      message: expect.stringMatching(/CRC validation/i),
    });
  });

  it("throws MusicCancelledError when aborted during extraction", async () => {
    const tracker = trackProcessErrors();
    try {
      const controller = new AbortController();
      const zip = buildStoreOnlyZip([
        { name: "vocals.mp3", data: MP3_FRAME_BYTES },
        { name: "drums.mp3", data: MP3_FRAME_BYTES },
      ]);
      controller.abort();
      await expect(
        extractStemZipEntries(zip, { signal: controller.signal }),
      ).rejects.toBeInstanceOf(MusicCancelledError);
      expect(tracker.uncaught).toEqual([]);
      expect(tracker.unhandled).toEqual([]);
    } finally {
      tracker.restore();
    }
  });

  it("rejects a pre-aborted signal during entry read without cleanup ReferenceError", async () => {
    const tracker = trackProcessErrors();
    const zip = buildStoreOnlyZip([
      { name: "vocals.mp3", data: MP3_FRAME_BYTES },
    ]);
    const { zipfile, entry } = await openFirstZipEntry(zip);
    const controller = new AbortController();
    controller.abort();

    try {
      await expect(
        readStemZipEntryStreamForTesting(
          zipfile,
          entry,
          MP3_FRAME_BYTES.byteLength,
          controller.signal,
        ),
      ).rejects.toBeInstanceOf(MusicCancelledError);
      expect(tracker.uncaught).toEqual([]);
      expect(tracker.unhandled).toEqual([]);
    } finally {
      zipfile.close();
      tracker.restore();
    }
  });

  it("rejects MusicCancelledError without uncaught exceptions when aborted during central-entry enumeration", async () => {
    const tracker = trackProcessErrors();
    try {
      const controller = new AbortController();
      const zip = buildStoreOnlyZip(
        Array.from({ length: 32 }, (_, index) => ({
          name: `stem-${index}.mp3`,
          data: MP3_FRAME_BYTES,
        })),
      );
      const promise = extractStemZipEntries(zip, { signal: controller.signal });
      await abortAfterTicks(controller, 1);
      await expect(promise).rejects.toBeInstanceOf(MusicCancelledError);
      expect(tracker.uncaught).toEqual([]);
      expect(tracker.unhandled).toEqual([]);
    } finally {
      tracker.restore();
    }
  });

  it("rejects MusicCancelledError without uncaught exceptions when aborted during entry data", async () => {
    const tracker = trackProcessErrors();
    try {
      const controller = new AbortController();
      const zip = buildStoreOnlyZip([
        {
          name: "large-vocals.mp3",
          data: buildLargeMp3Payload(512 * 1024),
        },
        { name: "drums.mp3", data: MP3_FRAME_BYTES },
      ]);
      const promise = extractStemZipEntries(zip, { signal: controller.signal });
      await abortAfterTicks(controller, 2);
      await expect(promise).rejects.toBeInstanceOf(MusicCancelledError);
      expect(tracker.uncaught).toEqual([]);
      expect(tracker.unhandled).toEqual([]);
    } finally {
      tracker.restore();
    }
  });

  it("rejects MusicCancelledError without uncaught exceptions when aborted immediately before entry end", async () => {
    const tracker = trackProcessErrors();
    try {
      const controller = new AbortController();
      const zip = buildStoreOnlyZip([
        {
          name: "large-vocals.mp3",
          data: buildLargeMp3Payload(512 * 1024),
        },
      ]);
      const promise = extractStemZipEntries(zip, { signal: controller.signal });
      await abortAfterTicks(controller, 3);
      await expect(promise).rejects.toBeInstanceOf(MusicCancelledError);
      expect(tracker.uncaught).toEqual([]);
      expect(tracker.unhandled).toEqual([]);
    } finally {
      tracker.restore();
    }
  });

  it("deduplicates sanitized stem labels", async () => {
    const zip = buildStoreOnlyZip([
      { name: "vocals.mp3", data: MP3_FRAME_BYTES },
      { name: "vocals (1).mp3", data: MP3_FRAME_BYTES },
    ]);
    const stems = await extractStemZipEntries(zip);
    expect(stems.map((stem) => stem.stemLabel)).toEqual(["vocals", "vocals 1"]);
  });

  it("rejects an empty archive", async () => {
    await expect(extractStemZipEntries(new Uint8Array())).rejects.toBeInstanceOf(
      MusicStemZipError,
    );
  });
});
