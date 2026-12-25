import { describe, expect, it } from "vitest";

import {
  MAX_STEM_BYTES,
  MAX_STEM_COUNT,
  MAX_STEM_LABEL_LENGTH,
  MAX_STEM_ZIP_BYTES,
} from "./elevenlabs-stem-limits";
import { readStemZip } from "./elevenlabs-stem-zip";
import { buildStoreOnlyZip, MP3_FRAME_BYTES } from "./elevenlabs-stem-zip.test-helpers";
import { MusicCancelledError, MusicGenerationError } from "./errors";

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

describe("readStemZip", () => {
  it("extracts valid two-stem and four-stem archives", async () => {
    const twoStemZip = buildStoreOnlyZip([
      { name: "vocals.mp3", data: MP3_FRAME_BYTES },
      { name: "instrumental.mp3", data: MP3_FRAME_BYTES },
    ]);
    const twoStems = await readStemZip(twoStemZip);
    expect(twoStems).toHaveLength(2);
    expect(twoStems.map((stem) => stem.label)).toEqual([
      "vocals",
      "instrumental",
    ]);

    const fourStemZip = buildStoreOnlyZip([
      { name: "drums.mp3", data: MP3_FRAME_BYTES },
      { name: "bass.mp3", data: MP3_FRAME_BYTES },
      { name: "vocals.mp3", data: MP3_FRAME_BYTES },
      { name: "other.mp3", data: MP3_FRAME_BYTES },
    ]);
    const fourStems = await readStemZip(fourStemZip);
    expect(fourStems).toHaveLength(4);
  });

  // yauzl refuses parent and absolute paths, and turns backslashes into slashes,
  // before our own checks see them.
  it("rejects parent traversal segments without blocking dotted filenames", async () => {
    await expect(
      readStemZip(
        buildStoreOnlyZip([{ name: "sub/../vocals.mp3", data: MP3_FRAME_BYTES }]),
      ),
    ).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: expect.stringMatching(/malformed/i),
    });

    const dotted = await readStemZip(
      buildStoreOnlyZip([{ name: "..mp3", data: MP3_FRAME_BYTES }]),
    );
    expect(dotted).toHaveLength(1);
  });

  it("rejects absolute paths", async () => {
    await expect(
      readStemZip(
        buildStoreOnlyZip([{ name: "/etc/passwd.mp3", data: MP3_FRAME_BYTES }]),
      ),
    ).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: expect.stringMatching(/malformed/i),
    });
  });

  it("rejects backslashes and nested paths", async () => {
    await expect(
      readStemZip(
        buildStoreOnlyZip([{ name: "dir\\vocals.mp3", data: MP3_FRAME_BYTES }]),
      ),
    ).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: expect.stringMatching(/nested paths/i),
    });

    await expect(
      readStemZip(
        buildStoreOnlyZip([
          { name: "folder/vocals.mp3", data: MP3_FRAME_BYTES },
        ]),
      ),
    ).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: expect.stringMatching(/nested paths/i),
    });
  });

  it("rejects duplicate case-normalized names and unsupported extensions", async () => {
    await expect(
      readStemZip(
        buildStoreOnlyZip([
          { name: "vocals.mp3", data: MP3_FRAME_BYTES },
          { name: "VOCALS.MP3", data: MP3_FRAME_BYTES },
        ]),
      ),
    ).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: expect.stringMatching(/duplicate/i),
    });

    await expect(
      readStemZip(
        buildStoreOnlyZip([{ name: "readme.txt", data: new Uint8Array([1, 2, 3]) }]),
      ),
    ).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: expect.stringMatching(/unsupported audio/i),
    });
  });

  it("rejects zip bombs, too many entries during enumeration, oversized archives, and malformed zips", async () => {
    const zipBombEntry = buildStoreOnlyZip([
      {
        name: "bomb.mp3",
        data: new Uint8Array(MAX_STEM_BYTES + 1).fill(0xff, 0, 4),
      },
    ]);
    await expect(readStemZip(zipBombEntry)).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: expect.stringMatching(/too large/i),
    });

    const tooMany = Array.from({ length: MAX_STEM_COUNT + 1 }, (_, index) => ({
      name: `stem-${index}.mp3`,
      data: MP3_FRAME_BYTES,
    }));
    await expect(readStemZip(buildStoreOnlyZip(tooMany))).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: expect.stringMatching(/too many entries/i),
    });

    const oversizedZip = new Uint8Array(MAX_STEM_ZIP_BYTES + 1);
    await expect(readStemZip(oversizedZip)).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: expect.stringMatching(/compressed size limit/i),
    });

    await expect(readStemZip(new Uint8Array([1, 2, 3, 4]))).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: expect.stringMatching(/malformed/i),
    });
  });

  it("rejects invalid compression headers and CRC mismatches", async () => {
    await expect(
      readStemZip(
        buildStoreOnlyZip([
          {
            name: "bad-header.mp3",
            data: MP3_FRAME_BYTES,
            crcOverride: 0,
          },
        ]),
      ),
    ).rejects.toMatchObject({
      name: "MusicGenerationError",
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
        readStemZip(zip, controller.signal),
      ).rejects.toBeInstanceOf(MusicCancelledError);
      expect(tracker.uncaught).toEqual([]);
      expect(tracker.unhandled).toEqual([]);
    } finally {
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
      const promise = readStemZip(zip, controller.signal);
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
      const promise = readStemZip(zip, controller.signal);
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
      const promise = readStemZip(zip, controller.signal);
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
    const stems = await readStemZip(zip);
    expect(stems.map((stem) => stem.label)).toEqual(["vocals", "vocals 1"]);
  });

  it("keeps labels apart after shortening them", async () => {
    const long = "a".repeat(MAX_STEM_LABEL_LENGTH);
    const stems = await readStemZip(
      buildStoreOnlyZip([
        { name: `${long}b.mp3`, data: MP3_FRAME_BYTES },
        { name: `${long}c.mp3`, data: MP3_FRAME_BYTES },
      ]),
    );
    expect(stems.map(({ label }) => label)).toEqual([long, `${long.slice(3)} 2`]);
  });

  it("rejects an empty archive", async () => {
    await expect(readStemZip(new Uint8Array())).rejects.toBeInstanceOf(
      MusicGenerationError,
    );
  });
});
