import { beforeEach, describe, expect, it, vi } from "vitest";

const decodeMonoBytes = vi.hoisted(() => vi.fn());
vi.mock("./decode-mono", () => ({ decodeMonoBytes }));

import { toSpeechWav } from "./speech-wav";

const heard = (peak: number) =>
  decodeMonoBytes.mockResolvedValue({ mono: new Float32Array([0, -peak]), sampleRate: 16_000 });

describe("toSpeechWav", () => {
  beforeEach(() => decodeMonoBytes.mockReset());

  it("writes speech as mono at the lower rate", async () => {
    heard(0.1);
    const wav = await toSpeechWav(new Uint8Array([1, 2]));
    const view = new DataView(wav!.buffer);
    expect(decodeMonoBytes.mock.calls[0]![1]).toBe(16_000);
    expect([view.getUint16(22, true), view.getUint32(24, true)]).toEqual([1, 16_000]);
    expect(wav).toHaveLength(44 + 4);
  });

  it("has nothing to send for a silent microphone", async () => {
    heard(0.001);
    await expect(toSpeechWav(new Uint8Array([1]))).resolves.toBeNull();
  });
});
