import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const toneMock = vi.hoisted(() => {
  const players: MockPlayer[] = [];
  const loadResolvers: Array<() => void> = [];

  class MockPlayer {
    volume = { value: 0 };
    onstop = () => {};
    disposed = false;
    started = false;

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

    start(): void {
      this.started = true;
    }

    stop(): void {
      this.onstop();
    }

    dispose(): void {
      this.disposed = true;
    }
  }

  return { players, loadResolvers, MockPlayer };
});

vi.mock("tone", () => ({
  gainToDb: (value: number) => value,
  start: vi.fn(() => Promise.resolve()),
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
});
