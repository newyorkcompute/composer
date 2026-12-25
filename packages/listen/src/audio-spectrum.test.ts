import { expect, it, vi } from "vitest";
import { processFramesWithYield } from "./audio-spectrum";

it("gets through a long recording without a pause", async () => {
  const processFrame = vi.fn();
  await processFramesWithYield(100_000, undefined, processFrame);
  expect(processFrame).toHaveBeenCalledTimes(100_000);
});

it("pauses every 32 frames when it can", async () => {
  const scheduleYield = vi.fn().mockResolvedValue(undefined);
  await processFramesWithYield(100, { scheduleYield }, vi.fn());
  expect(scheduleYield).toHaveBeenCalledTimes(3);
});
