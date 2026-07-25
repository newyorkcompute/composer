import { describe, expect, it } from "vitest";
import { MeterAnimationRunner } from "./meter-animation-runner";

function createQueuedRunner(idleFrames = 2) {
  let timestamp = 0;
  const scheduled: Array<(time: number) => void> = [];

  const runner = new MeterAnimationRunner({
    idleFrames,
    deps: {
      now: () => timestamp,
      requestAnimationFrame: (callback) => {
        scheduled.push(callback);
        return scheduled.length;
      },
      cancelAnimationFrame: () => {
        scheduled.length = 0;
      },
    },
  });

  const flushFrame = () => {
    const callback = scheduled.shift();
    if (!callback) return false;
    timestamp += 16;
    callback(timestamp);
    return true;
  };

  return { runner, flushFrame };
}

describe("MeterAnimationRunner", () => {
  it("samples every registered track once per frame", () => {
    const { runner, flushFrame } = createQueuedRunner();
    const a: number[] = [];
    const b: number[] = [];

    runner.register("a", (deltaMs) => {
      a.push(deltaMs);
      return false;
    });
    runner.register("b", (deltaMs) => {
      b.push(deltaMs);
      return false;
    });

    expect(flushFrame()).toBe(true);
    expect(a).toEqual([16]);
    expect(b).toEqual([16]);
  });

  it("keeps running briefly after all tracks go silent, then idles", () => {
    const { runner, flushFrame } = createQueuedRunner(2);
    let frameCount = 0;

    runner.register("a", () => {
      frameCount += 1;
      return frameCount === 1;
    });

    expect(flushFrame()).toBe(true);
    expect(flushFrame()).toBe(true);
    expect(flushFrame()).toBe(true);
    expect(frameCount).toBe(3);
    expect(runner.isRunning()).toBe(false);
    expect(flushFrame()).toBe(false);
  });

  it("stops immediately when the last track unregisters", () => {
    const { runner, flushFrame } = createQueuedRunner();
    runner.register("a", () => true);
    expect(flushFrame()).toBe(true);
    expect(runner.isRunning()).toBe(true);

    runner.unregister("a");
    expect(runner.isRunning()).toBe(false);
    expect(runner.getRegisteredTrackIds()).toEqual([]);
    expect(flushFrame()).toBe(false);
  });

  it("does not start its own RAF while delegated", () => {
    const { runner, flushFrame } = createQueuedRunner();
    runner.register("a", () => true);
    expect(flushFrame()).toBe(true);
    expect(runner.isRunning()).toBe(true);

    runner.setDelegated(true);
    expect(runner.isRunning()).toBe(false);
    expect(flushFrame()).toBe(false);
  });

  it("ticks registered tracks via tickFrame while delegated", () => {
    const { runner } = createQueuedRunner();
    const frames: number[] = [];

    runner.register("a", (deltaMs) => {
      frames.push(deltaMs);
      return true;
    });
    runner.setDelegated(true);

    runner.tickFrame(16);
    runner.tickFrame(32);

    expect(frames).toEqual([16, 16]);
    expect(runner.isRunning()).toBe(false);
  });

  it("resumes its own RAF after delegation ends", () => {
    const { runner, flushFrame } = createQueuedRunner();
    runner.register("a", () => true);

    runner.setDelegated(true);
    runner.setDelegated(false);

    expect(runner.isRunning()).toBe(true);
    expect(flushFrame()).toBe(true);
  });
});
