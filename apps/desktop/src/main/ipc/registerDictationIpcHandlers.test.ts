import { beforeEach, describe, expect, it, vi } from "vitest";

import { DICTATION_MAX_SECONDS, DICTATION_SAMPLE_RATE } from "@composer/assistant/dictation";
import { IPC_CHANNELS } from "../../shared/ipc";
import { fakeProjectWindow, handlers, invoke, rejectUntrusted } from "../../test/ipc-handlers";
import { registerDictationIpcHandlers } from "./registerDictationIpcHandlers";

vi.mock("electron", async () => ({
  ipcMain: (await import("../../test/ipc-handlers")).ipcMain,
}));

const trustedWindow = vi.fn();
const transcribe = vi.fn();
const count = vi.fn();
const send = async (request: unknown) => invoke(IPC_CHANNELS.dictationTranscribe, request);

describe("registerDictationIpcHandlers", () => {
  beforeEach(() => {
    handlers.clear();
    trustedWindow.mockReset().mockReturnValue(fakeProjectWindow({ dictation: { transcribe } }).window);
    count.mockReset();
    transcribe.mockReset().mockResolvedValue("Add drums");
    registerDictationIpcHandlers(trustedWindow, count);
  });

  it("passes on the longest recording the chat makes", async () => {
    const wav = new Uint8Array(44 + DICTATION_MAX_SECONDS * DICTATION_SAMPLE_RATE * 2);
    await expect(send({ wav, names: ["Keys"] })).resolves.toBe("Add drums");
  });

  it("counts a dictation, but not one without words", async () => {
    const request = { wav: new Uint8Array(44), names: [] };
    await send(request);
    transcribe.mockResolvedValue("");
    await send(request);
    expect(count).toHaveBeenCalledExactlyOnceWith("feature used", { feature: "dictation" });
  });

  it("uploads nothing that is too long or from another page", async () => {
    await expect(send({ wav: new Uint8Array(20_000_000), names: [] })).rejects.toThrow(/too long/);
    rejectUntrusted(trustedWindow);
    await expect(send({ wav: new Uint8Array(1), names: [] })).rejects.toThrow(/untrusted/);
    expect(transcribe).not.toHaveBeenCalled();
  });
});
