import fs from "node:fs";
import { DRUM_KIT_IDS, isRecordedKitId } from "@composer/song/instrument-ids";
import { ALL_FORMATS, BufferSource, Input } from "mediabunny";
import { afterEach, describe, expect, it, vi } from "vitest";
import { instrumentSamples } from "./instrument-samples";
import { kitDrumName, loadRecordedDrums, recordedHit, recordedKit } from "./recorded-drums";

const KITS = DRUM_KIT_IDS.filter(isRecordedKitId);
const FILES = {
  "studio-kit": "studio",
  "rock-kit": "rock",
  "room-kit": "room",
  "seventies-kit": "seventies",
  "vintage-jazz-kit": "vintage-jazz",
  "808-kit": "808",
};

describe("recordedHit", () => {
  it("moves to a harder hit as the drum is played harder", () => {
    const starts = [1, 48, 49, 79, 80, 108, 109, 127].map(
      (velocity) => recordedHit("rock-kit", 36, velocity / 127).takeSeconds[0],
    );
    expect(starts).toEqual([0, 0, 2.04, 2.04, 4.08, 4.08, 6.12, 6.12].map((start) => expect.closeTo(start, 6)));
  });

  it("borrows from the 808 what a played kit lacks", () => {
    expect(recordedHit("vintage-jazz-kit", 39, 1)).toEqual(recordedHit("808-kit", 39, 1));
    expect(recordedHit("vintage-jazz-kit", 38, 1).kit).toBe("vintage-jazz-kit");
  });

  it.each(KITS)("finds every key of %s inside its file", async (kit) => {
    const lengths = new Map<string, number>();
    for (const name of [kit, "808-kit"] as const) {
      const bytes = fs.readFileSync(new URL(`../../assets/drums/${FILES[name]}.ogg`, import.meta.url));
      const input = new Input({ formats: ALL_FORMATS, source: new BufferSource(new Uint8Array(bytes)) });
      lengths.set(name, await input.computeDuration());
    }
    const ends = Array.from({ length: 128 }, (_, pitch) => [0, 1].map((velocity) => {
      const hit = recordedHit(kit, pitch, velocity);
      const end = hit.takeSeconds.at(-1)! + hit.durationSeconds;
      expect(end).toBeLessThanOrEqual(lengths.get(hit.kit)!);
      return hit.kit === kit ? end : 0;
    })).flat();
    // The last hit ends where the file does, so none of the lengths before it is off.
    const last = kit === "808-kit" ? recordedHit(kit, 37, 1) : recordedHit(kit, 51, 1);
    expect(Math.max(...ends)).toBeCloseTo(last.takeSeconds.at(-1)! + last.durationSeconds);
    expect(lengths.get(kit)! - Math.max(...ends)).toBeLessThan(0.05);
  });
});

it("names the drums of a kit", () => {
  expect(kitDrumName("rock-kit", 49)).toBe("Crash");
  expect(kitDrumName("drum-kit", 49)).toBeNull();
  expect(kitDrumName("rock-kit", 20)).toBeNull();
});

it("gives the native engine both takes, and one choke group for the hi-hat", () => {
  const samples = instrumentSamples(
    { instrumentId: "rock-kit" },
    [{ pitch: 36, velocity: 100 }, { pitch: 42, velocity: 100 }, { pitch: 46, velocity: 100 }],
    44_100,
  )!;
  expect([...samples.values()].map(({ pitch, chokeGroup }) => [pitch, chokeGroup])).toEqual([
    [36, undefined], [36, undefined], [42, 1], [42, 1], [46, 1], [46, 1],
  ]);
});

describe("loadRecordedDrums", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("can be tried again after a failure, then decodes each file only once", async () => {
    const decodeAudioData = vi.fn(async () => ({}));
    vi.stubGlobal("OfflineAudioContext", class {
      decodeAudioData = decodeAudioData;
    });
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 404 })));
    await expect(loadRecordedDrums("room-kit")).rejects.toThrow("404");
    expect(recordedKit("room-kit")).toBeUndefined();

    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) })));
    await loadRecordedDrums("room-kit");
    await loadRecordedDrums("room-kit");
    await loadRecordedDrums("piano");
    expect(recordedKit("room-kit")).toBeDefined();
    expect(decodeAudioData).toHaveBeenCalledTimes(2);
  });
});
