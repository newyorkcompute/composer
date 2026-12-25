import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const toneMock = vi.hoisted(() => {
  const players: MockPlayer[] = [];
  const loadResolvers: Array<() => void> = [];
  let now = 0;

  class MockPlayer {
    volume = { value: 0 };
    onstop = () => {};
    disposed = false;
    started = false;
    startOffset = 0;
    buffer = { duration: 2 };

    constructor(options: { volume?: number } = {}) {
      this.volume.value = options.volume ?? 0;
      players.push(this);
    }

    toDestination(): this {
      return this;
    }

    load(): Promise<void> {
      return new Promise((resolve) => loadResolvers.push(resolve));
    }

    start(_time?: number, offset?: number): void {
      this.started = true;
      this.startOffset = offset ?? 0;
    }

    stop(): void {
      // Like Tone, tells late.
      setTimeout(() => this.onstop(), 0);
    }

    dispose(): void {
      this.disposed = true;
    }
  }

  return {
    players,
    loadResolvers,
    MockPlayer,
    now: () => now,
    setNow: (value: number) => {
      now = value;
    },
  };
});

vi.mock("tone", () => ({
  gainToDb: (value: number) => value,
  start: vi.fn(() => Promise.resolve()),
  now: () => toneMock.now(),
  Player: toneMock.MockPlayer,
}));

import { samplePreviewPlayer } from "./sample-preview";

describe("samplePreviewPlayer", () => {
  beforeEach(() => {
    samplePreviewPlayer.stop();
    toneMock.players.length = 0;
    toneMock.loadResolvers.length = 0;
    vi.stubGlobal("URL", {
      createObjectURL: vi.fn(() => `blob:sample-${toneMock.players.length}`),
      revokeObjectURL: vi.fn(),
    });
  });

  afterEach(() => {
    samplePreviewPlayer.stop();
    vi.unstubAllGlobals();
  });

  it("keeps only the latest overlapping preview request", async () => {
    const first = samplePreviewPlayer.play(
      "first",
      new Uint8Array([1]),
      "audio/wav",
    );
    await vi.waitFor(() => expect(toneMock.players).toHaveLength(1));

    const second = samplePreviewPlayer.play(
      "second",
      new Uint8Array([2]),
      "audio/wav",
    );
    await vi.waitFor(() => expect(toneMock.players).toHaveLength(2));

    toneMock.loadResolvers[1]();
    await second;
    toneMock.loadResolvers[0]();
    await first;

    expect(toneMock.players[0].started).toBe(false);
    expect(toneMock.players[0].disposed).toBe(true);
    expect(toneMock.players[1].started).toBe(true);
    expect(samplePreviewPlayer.activeEntryId).toBe("second");
  });

  it("cancels a preview that is still loading", async () => {
    const pending = samplePreviewPlayer.play(
      "pending",
      new Uint8Array([1]),
      "audio/wav",
    );
    await vi.waitFor(() => expect(toneMock.players).toHaveLength(1));

    samplePreviewPlayer.stop();
    toneMock.loadResolvers[0]();
    await pending;

    expect(toneMock.players[0].started).toBe(false);
    expect(toneMock.players[0].disposed).toBe(true);
    expect(samplePreviewPlayer.activeEntryId).toBeNull();
  });

  it("pauses, seeks, and resumes the loaded sample", async () => {
    const pending = samplePreviewPlayer.play(
      "kick",
      new Uint8Array([1]),
      "audio/wav",
    );
    await vi.waitFor(() => expect(toneMock.players).toHaveLength(1));
    toneMock.loadResolvers[0]();
    await pending;

    toneMock.setNow(0.4);
    samplePreviewPlayer.pause();
    await new Promise((resolve) => setTimeout(resolve, 1));
    expect(samplePreviewPlayer.snapshot).toMatchObject({
      entryId: "kick",
      playing: false,
      currentTime: 0.4,
      duration: 2,
    });

    samplePreviewPlayer.seek(1.25);
    expect(samplePreviewPlayer.snapshot.currentTime).toBe(1.25);
    expect(toneMock.players[0].startOffset).toBe(0);

    samplePreviewPlayer.resume();
    expect(toneMock.players[0].startOffset).toBe(1.25);
    expect(samplePreviewPlayer.snapshot.playing).toBe(true);

    samplePreviewPlayer.seek(0.5);
    await new Promise((resolve) => setTimeout(resolve, 1));
    expect(samplePreviewPlayer.snapshot).toMatchObject({ playing: true, currentTime: 0.5 });

    toneMock.setNow(1.9);
    toneMock.players[0].onstop();
    expect(samplePreviewPlayer.snapshot).toMatchObject({
      entryId: "kick",
      playing: false,
      currentTime: 2,
    });

    samplePreviewPlayer.resume();
    expect(toneMock.players[0].startOffset).toBe(0);
  });
});
