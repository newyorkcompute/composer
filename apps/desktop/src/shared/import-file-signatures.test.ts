import { describe, expect, it } from "vitest";
import {
  assertSupportedAudioBytes,
  assertSupportedMidiBytes,
  detectAudioSignature,
  ImportSignatureError,
  isMidiSignature,
} from "./import-file-signatures";

function asciiBytes(value: string): Uint8Array {
  return Uint8Array.from(value, (char) => char.charCodeAt(0));
}

describe("detectAudioSignature", () => {
  it("detects wav, flac, ogg, and mp3 signatures", () => {
    expect(
      detectAudioSignature(
        asciiBytes("RIFF----WAVE"),
      ),
    ).toBe("wav");
    expect(detectAudioSignature(asciiBytes("fLaC"))).toBe("flac");
    expect(detectAudioSignature(asciiBytes("OggS"))).toBe("ogg");
    expect(detectAudioSignature(Uint8Array.from([0xff, 0xfb, 0x90, 0x00]))).toBe(
      "mp3",
    );
  });

  it("returns null for unknown signatures", () => {
    expect(detectAudioSignature(asciiBytes("NOT-AUDIO"))).toBeNull();
  });
});

describe("assertSupportedAudioBytes", () => {
  it("accepts matching extension and signature", () => {
    expect(() =>
      assertSupportedAudioBytes(asciiBytes("RIFF----WAVE"), "drums.wav"),
    ).not.toThrow();
  });

  it("rejects extension/signature mismatches", () => {
    expect(() =>
      assertSupportedAudioBytes(asciiBytes("RIFF----WAVE"), "fake.mp3"),
    ).toThrow(ImportSignatureError);
  });

  it("rejects unsupported signatures", () => {
    expect(() =>
      assertSupportedAudioBytes(asciiBytes("NOT-AUDIO"), "mystery.wav"),
    ).toThrow(/not a supported audio file/i);
  });
});

describe("assertSupportedMidiBytes", () => {
  it("accepts valid MIDI headers", () => {
    expect(() =>
      assertSupportedMidiBytes(asciiBytes("MThd"), "lead.mid"),
    ).not.toThrow();
    expect(isMidiSignature(asciiBytes("MThd"))).toBe(true);
  });

  it("rejects invalid MIDI headers", () => {
    expect(() =>
      assertSupportedMidiBytes(asciiBytes("BAD!"), "broken.mid"),
    ).toThrow(/not a valid MIDI file/i);
  });
});
