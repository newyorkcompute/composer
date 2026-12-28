// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { MusicCancelledError } from "@composer/ai-music/errors";
import { DEFAULT_AUDIO_CLIP_FIELDS, type AudioClip } from "@composer/song";
import { withEditorToolLock } from "@/lib/agent/editor-tool-lock";
import { useSampleProfile } from "./useSampleProfile";

const { executeChatTool, downloadStemModel } = vi.hoisted(() => ({
  executeChatTool: vi.fn(),
  downloadStemModel: vi.fn(),
}));
vi.mock("@/lib/agent/chat-tools", () => ({ executeChatTool }));
vi.mock("@/lib/stems/stem-model-download", () => ({ downloadStemModel }));
vi.mock("./useProjectStore", () => ({
  useProjectStore: () => ({ store: {}, dispatch: vi.fn(), projectGeneration: 1 }),
}));
vi.mock("./useStableChatToolDeps", () => ({ useStableChatToolDeps: () => ({}) }));

const clip: AudioClip = {
  id: "clip",
  trackId: "track",
  name: "Loop",
  assetPath: "assets/loop.wav",
  startBeat: 0,
  durationBeats: 8,
  locked: false,
  ...DEFAULT_AUDIO_CLIP_FIELDS,
};
const WAITING = { ok: true, problem: "Not yet.", needsStemModel: true };

beforeEach(() => {
  vi.clearAllMocks();
  executeChatTool.mockResolvedValueOnce(WAITING);
});

it("waits for the model without holding up the chat, then hears the bass and drums", async () => {
  executeChatTool.mockResolvedValueOnce({ ok: true });
  let finish: () => void = () => undefined;
  downloadStemModel.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)));
  const { result } = renderHook(() => useSampleProfile(clip));
  let listening: Promise<void> | undefined;
  act(() => {
    listening = result.current.listen();
  });
  await vi.waitFor(() => expect(downloadStemModel).toHaveBeenCalledOnce());
  await expect(withEditorToolLock(async () => "chat goes on")).resolves.toBe("chat goes on");
  expect(result.current.isListening).toBe(true);
  finish();
  await act(async () => listening);
  expect(executeChatTool).toHaveBeenCalledTimes(2);
  expect(result.current).toMatchObject({ isListening: false, problem: null });
});

it("says so when the download was stopped", async () => {
  downloadStemModel.mockRejectedValue(new MusicCancelledError());
  const { result } = renderHook(() => useSampleProfile(clip));
  await act(() => result.current.listen());
  expect(executeChatTool).toHaveBeenCalledOnce();
  expect(result.current).toMatchObject({
    isListening: false,
    problem: "Stopped before the bass and drums.",
  });
});
