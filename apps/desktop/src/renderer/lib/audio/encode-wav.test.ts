import { describe, expect, it } from "vitest";
import { encodeWavFromChannels } from "./encode-wav";

function readAscii(bytes: Uint8Array, start: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(start, start + length));
}

describe("encodeWavFromChannels", () => {
  it("writes standard RIFF/WAVE PCM header markers", () => {
    const wav = encodeWavFromChannels({
      sampleRate: 44_100,
      numberOfChannels: 1,
      channelData: [new Float32Array([0])],
    });

    expect(readAscii(wav, 0, 4)).toBe("RIFF");
    expect(readAscii(wav, 8, 4)).toBe("WAVE");
    expect(readAscii(wav, 12, 4)).toBe("fmt ");
    expect(readAscii(wav, 36, 4)).toBe("data");
  });

  it("keeps what is louder than full scale in a float file", () => {
    const wav = encodeWavFromChannels({
      sampleRate: 44_100,
      numberOfChannels: 1,
      channelData: [new Float32Array([1.5, -1.75])],
      sampleFormat: "float32",
    });
    const view = new DataView(wav.buffer);
    expect([view.getUint16(20, true), view.getUint16(34, true)]).toEqual([3, 32]);
    expect([view.getFloat32(44, true), view.getFloat32(48, true)]).toEqual([1.5, -1.75]);
  });

  it("produces the expected byte length for known sample counts", () => {
    const mono = encodeWavFromChannels({
      sampleRate: 48_000,
      numberOfChannels: 1,
      channelData: [new Float32Array(3)],
    });
    expect(mono.byteLength).toBe(44 + 3 * 2);

    const stereo = encodeWavFromChannels({
      sampleRate: 48_000,
      numberOfChannels: 2,
      channelData: [
        new Float32Array(2),
        new Float32Array(2),
      ],
    });
    expect(stereo.byteLength).toBe(44 + 2 * 2 * 2);
  });

  it("interleaves stereo samples as L0 R0 L1 R1", () => {
    const wav = encodeWavFromChannels({
      sampleRate: 44_100,
      numberOfChannels: 2,
      channelData: [
        new Float32Array([1, -1]),
        new Float32Array([0.5, 0]),
      ],
    });
    const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);

    expect(view.getInt16(44, true)).toBe(0x7fff);
    expect(view.getInt16(46, true)).toBe(0x4000);
    expect(view.getInt16(48, true)).toBe(-0x8000);
    expect(view.getInt16(50, true)).toBe(0);
  });

  it("clamps out-of-range samples before scaling", () => {
    const wav = encodeWavFromChannels({
      sampleRate: 44_100,
      numberOfChannels: 1,
      channelData: [new Float32Array([2, -2])],
    });
    const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);

    expect(view.getInt16(44, true)).toBe(0x7fff);
    expect(view.getInt16(46, true)).toBe(-0x8000);
  });
});
