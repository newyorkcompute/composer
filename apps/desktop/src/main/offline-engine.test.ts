import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { NativeEngineService } from "./native-engine-service";

/** Stands in for the engine: answers any message with two samples, and ends after "last". */
const FAKE_ENGINE = `#!${process.execPath}
const samples = Buffer.from(Float32Array.of(0.25, -0.5).buffer);
const answer = Buffer.concat([Buffer.from('{"plugins":[],"frames":1}\\n'), samples]);
process.stdin.on("data", (data) => {
  const text = data.toString();
  process.stdout.write(text === "nonsense" ? "{}\\n" : answer, () => text === "last" && process.exit(1));
});
`;

let directory: string;
let service: NativeEngineService;
let id: number;
const send = (text: string) => service.sendOffline(id, new TextEncoder().encode(text));
const answer = { plugins: [], samples: Float32Array.of(0.25, -0.5) };

beforeEach(async () => {
  directory = await mkdtemp(path.join(os.tmpdir(), "composer-offline-"));
  const enginePath = path.join(directory, "engine");
  await writeFile(enginePath, FAKE_ENGINE);
  await chmod(enginePath, 0o755);
  service = new NativeEngineService({ userDataDirectory: directory, enginePath });
  id = service.startOffline();
});
afterEach(async () => {
  service.stop();
  await rm(directory, { recursive: true, force: true });
});

it("gets the answer to each message", async () => {
  expect(await send("one")).toEqual(answer);
  expect(await send("two")).toEqual(answer);
});

it("still gives its last answer when it ends, and fails after that", async () => {
  expect(await send("last")).toEqual(answer);
  await expect(send("more")).rejects.toThrow("The audio engine has ended.");
});

it("ends an engine whose answer makes no sense", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  await expect(send("nonsense")).rejects.toThrow("The audio engine has ended.");
});

it("fails what is under way when it is stopped", async () => {
  const waiting = send("one");
  service.stop();
  await expect(waiting).rejects.toThrow("The audio engine has ended.");
  await expect(send("two")).rejects.toThrow("That audio engine has been stopped.");
});
