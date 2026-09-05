import { describe, expect, it } from "vitest";
import {
  assertSupportedAudioBytes,
  assertSupportedAudioUpload,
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

describe("assertSupportedAudioUpload", () => {
  function asciiBytes(value: string): Uint8Array {
    return Uint8Array.from(value, (char) => char.charCodeAt(0));
  }

  it("returns MIME types for each supported audio signature", () => {
    expect(
      assertSupportedAudioUpload(asciiBytes("RIFF----WAVE"), "drums.wav"),
    ).toEqual({ signature: "wav", mimeType: "audio/wav" });
    expect(
      assertSupportedAudioUpload(asciiBytes("FORM----AIFF"), "keys.aiff"),
    ).toEqual({ signature: "aiff", mimeType: "audio/aiff" });
    expect(
      assertSupportedAudioUpload(
        Uint8Array.from([0xff, 0xfb, 0x90, 0x00]),
        "beat.mp3",
      ),
    ).toEqual({ signature: "mp3", mimeType: "audio/mpeg" });
    expect(
      assertSupportedAudioUpload(asciiBytes("fLaC"), "pad.flac"),
    ).toEqual({ signature: "flac", mimeType: "audio/flac" });
    expect(
      assertSupportedAudioUpload(asciiBytes("OggS"), "loop.ogg"),
    ).toEqual({ signature: "ogg", mimeType: "audio/ogg" });
    expect(
      assertSupportedAudioUpload(
        Uint8Array.from([0, 0, 0, 0, ...asciiBytes("ftyp")]),
        "hook.m4a",
      ),
    ).toEqual({ signature: "m4a", mimeType: "audio/mp4" });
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
