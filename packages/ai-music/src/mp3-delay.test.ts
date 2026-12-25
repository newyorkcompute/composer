import { describe, expect, it } from "vitest";

import { markLameDelay, mp3DurationMs } from "./mp3-delay";

/** 128 kbit/s, 44.1 kHz, stereo: 417 bytes, or 418 with padding. */
const frame = (padded = false, text = "") => {
  const bytes = Buffer.alloc(padded ? 418 : 417);
  bytes.set([0xff, 0xfb, padded ? 0x92 : 0x90, 0x44]);
  bytes.write(text, 36, "latin1");
  return bytes;
};
const id3 = Buffer.from([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 3, 1, 2, 3]);

describe("markLameDelay", () => {
  it.each([
    ["after an ID3 tag", id3],
    ["without an ID3 tag", Buffer.alloc(0)],
  ])("adds a frame that tells decoders to skip the delay, %s", (_name, tag) => {
    const audio = Buffer.concat([frame(), frame(true), frame()]);
    const marked = Buffer.from(markLameDelay(Buffer.concat([tag, audio])));

    expect(marked.subarray(0, tag.length)).toEqual(tag);
    expect(marked.subarray(tag.length + 417)).toEqual(audio);
    const info = marked.subarray(tag.length, tag.length + 417);
    expect(info.subarray(0, 4)).toEqual(frame().subarray(0, 4));
    expect(info.toString("latin1", 36, 40)).toBe("Info");
    expect(info.readUInt32BE(44)).toBe(3);
    expect(info.toString("latin1", 48, 57)).toBe("LAME3.100");
    expect(info.readUIntBE(69, 3) >> 12).toBe(576);
  });

  it.each([
    ["an MP3 that already has the frame", Buffer.concat([frame(false, "Info"), frame()])],
    ["a WAV file", Buffer.from("RIFF....WAVEfmt ")],
    ["an empty file", Buffer.alloc(0)],
  ])("leaves %s as it is", (_name, bytes) => {
    expect(markLameDelay(bytes)).toBe(bytes);
  });
});

describe("mp3DurationMs", () => {
  it("adds up the frames after an ID3 tag", () => {
    const frames = Array.from({ length: 100 }, () => frame());
    expect(mp3DurationMs(Buffer.concat([id3, ...frames]))).toBe(2612);
  });

  it("does not guess for other files", () => {
    expect(mp3DurationMs(Buffer.from("RIFF....WAVEfmt "))).toBeNull();
  });
});
