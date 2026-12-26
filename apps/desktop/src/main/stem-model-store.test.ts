import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MusicCancelledError } from "@composer/ai-music/errors";
import { tempDirMaker } from "../test/temp-dirs";
import { StemModelStore } from "./stem-model-store";

const MODEL = Buffer.from("model");

vi.mock("../shared/stem-model", () => ({
  STEM_MODEL_REVISION: "0123456789abcdef",
  STEM_MODEL_FILES: [
    { name: "a.onnx", bytes: 5, sha256: createHash("sha256").update("model").digest("hex") },
  ],
}));

const makeTempDir = tempDirMaker();
const { signal } = new AbortController();

describe("StemModelStore", () => {
  let directory: string;
  const fetchFile = vi.fn<typeof fetch>();

  beforeEach(async () => {
    directory = await makeTempDir();
    fetchFile.mockReset();
    fetchFile.mockImplementation(async () => new Response(MODEL));
  });

  it("downloads a file once and keeps it", async () => {
    expect(Buffer.from(await new StemModelStore(directory, fetchFile).read(0, signal))).toEqual(MODEL);
    expect(Buffer.from(await new StemModelStore(directory, fetchFile).read(0, signal))).toEqual(MODEL);
    expect(fetchFile).toHaveBeenCalledOnce();
    expect(fetchFile.mock.calls[0]![0]).toContain("/resolve/0123456789abcdef/a.onnx");
  });

  it("tries again when an error page or a failure comes back", async () => {
    fetchFile
      .mockResolvedValueOnce(new Response("<html>Busy</html>"))
      .mockRejectedValueOnce(new TypeError("fetch failed"));
    expect(Buffer.from(await new StemModelStore(directory, fetchFile).read(0, signal))).toEqual(MODEL);
  });

  it("tries again when a download stops moving", async () => {
    vi.useFakeTimers();
    try {
      fetchFile.mockImplementationOnce(async (_url, init) => {
        const body = new ReadableStream({
          start(controller) {
            controller.enqueue(MODEL.subarray(0, 2));
            init!.signal!.addEventListener("abort", () => controller.error(init!.signal!.reason));
          },
        });
        return new Response(body);
      });
      const reading = new StemModelStore(directory, fetchFile).read(0, signal);
      await vi.waitFor(() => expect(fetchFile).toHaveBeenCalledOnce());
      await vi.advanceTimersByTimeAsync(20_000);
      expect(Buffer.from(await reading)).toEqual(MODEL);
    } finally {
      vi.useRealTimers();
    }
  });

  it("replaces a damaged file", async () => {
    const store = new StemModelStore(directory, fetchFile);
    await store.read(0, signal);
    const file = path.join(directory, "models", "htdemucs-01234567", "a.onnx");
    await writeFile(file, "mod");
    await store.read(0, signal);
    expect(await readFile(file)).toEqual(MODEL);
  });

  it("keeps nothing and says what to do when the download never works", async () => {
    fetchFile.mockImplementation(async () => new Response("no", { status: 503 }));
    await expect(new StemModelStore(directory, fetchFile).read(0, signal)).rejects.toThrow(
      "Check your internet connection",
    );
    expect(await readdir(directory)).toEqual([]);
  });

  it("does not try again once it was cancelled", async () => {
    const controller = new AbortController();
    fetchFile.mockImplementation(async () => {
      controller.abort();
      throw new DOMException("Aborted", "AbortError");
    });
    await expect(
      new StemModelStore(directory, fetchFile).read(0, controller.signal),
    ).rejects.toThrow(MusicCancelledError);
    expect(fetchFile).toHaveBeenCalledOnce();
  });
});
