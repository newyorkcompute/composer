import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NativeEngineService } from "./native-engine-service";

const STATUS = {
  position: { play: 1, revision: 1, isPlaying: true, startFrame: 0, startsAtMs: 5 },
  isResting: false,
};

/** Stands in for the engine: answers any message with a status, and "crash" with an exit. */
const FAKE_ENGINE = `#!${process.execPath}
process.stdin.on("data", (data) => {
  if (data.toString() === "crash") process.exit(1);
  console.log(data.toString() === "nonsense" ? "{}" : ${JSON.stringify(JSON.stringify(STATUS))});
});
`;

describe("NativeEngineService", () => {
  let directory: string;
  let service: NativeEngineService;
  const onStatus = vi.fn();
  const onPlugin = vi.fn();
  const onExit = vi.fn();
  const send = (text: string) => service.send(new TextEncoder().encode(text));

  beforeEach(async () => {
    vi.clearAllMocks();
    directory = await mkdtemp(path.join(os.tmpdir(), "composer-engine-"));
    const enginePath = path.join(directory, "engine");
    await writeFile(enginePath, FAKE_ENGINE);
    await chmod(enginePath, 0o755);
    service = new NativeEngineService({ userDataDirectory: directory, enginePath });
  });
  afterEach(async () => {
    service.stop();
    await rm(directory, { recursive: true, force: true });
  });

  it("is off until it is turned on, and stays on after a restart", async () => {
    expect(await service.getSetting()).toEqual({ isAvailable: true, isEnabled: false });
    await service.setEnabled(true);
    const restarted = new NativeEngineService({
      userDataDirectory: directory,
      enginePath: path.join(directory, "engine"),
    });
    expect(await restarted.getSetting()).toEqual({ isAvailable: true, isEnabled: true });
  });

  it("stays off on a computer without the engine", async () => {
    await service.setEnabled(true);
    const without = new NativeEngineService({
      userDataDirectory: directory,
      enginePath: path.join(directory, "missing"),
    });
    expect(await without.getSetting()).toEqual({ isAvailable: false, isEnabled: false });
  });

  it("passes messages to the engine and its reports back", async () => {
    service.start({ onStatus, onPlugin, onExit });
    send("hello");
    await vi.waitFor(() => expect(onStatus).toHaveBeenCalledWith(STATUS), 5000);
  });

  it("says when the engine crashes, but not when it is stopped", async () => {
    service.start({ onStatus, onPlugin, onExit });
    send("crash");
    await vi.waitFor(() => expect(onExit).toHaveBeenCalledOnce(), 5000);
    send("ignored");

    service.start({ onStatus, onPlugin, onExit });
    send("hello");
    await vi.waitFor(() => expect(onStatus).toHaveBeenCalled(), 5000);
    service.stop();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(onExit).toHaveBeenCalledOnce();
  });

  it("ends an engine that stops answering", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      service.start({ onStatus, onPlugin, onExit });
      vi.advanceTimersByTime(15_000);
      send("hello");
      await vi.waitUntil(() => onStatus.mock.calls.length > 0, 5000);
      vi.advanceTimersByTime(15_000);
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(onExit).not.toHaveBeenCalled();
      vi.advanceTimersByTime(5000);
    } finally {
      vi.useRealTimers();
    }
    await vi.waitFor(() => expect(onExit).toHaveBeenCalledOnce(), 5000);
  });

  it("ends an engine whose reports make no sense", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    service.start({ onStatus, onPlugin, onExit });
    send("nonsense");
    await vi.waitFor(() => expect(onExit).toHaveBeenCalledOnce(), 5000);
    expect(onStatus).not.toHaveBeenCalled();
  });

  it("reports an engine that can't start", async () => {
    service = new NativeEngineService({
      userDataDirectory: directory,
      enginePath: path.join(directory, "missing"),
    });
    service.start({ onStatus, onPlugin, onExit });
    await vi.waitFor(() => expect(onExit).toHaveBeenCalledOnce(), 5000);
  });
});
