import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createEmptyAudioTrack,
  DEFAULT_AUDIO_CLIP_FIELDS,
  DEMO_PROJECT,
} from "@/lib/project";
import { createInitialStore, resolveProject } from "@/lib/project/store";
import {
  clearPendingPreviewAssets,
  executeChatTool,
  takePendingPreviewAssets,
} from "@/lib/agent/chat-tools";

const { invokeMusicSeparateStems } = vi.hoisted(() => ({
  invokeMusicSeparateStems: vi.fn(),
}));

const { loadAudioDurationBeats } = vi.hoisted(() => ({
  loadAudioDurationBeats: vi.fn(),
}));

vi.mock("@/lib/music/stem-separation-ipc", () => ({
  invokeMusicSeparateStems,
}));

vi.mock("@/lib/editor/drop-import-audio", () => ({
  loadAudioDurationBeats,
}));

const CLIENT_REQUEST_ID = "00000000-0000-4000-8000-000000000001";

function projectWithAudioClip() {
  const track = createEmptyAudioTrack("Hook");
  const clip = {
    id: "clip-audio",
    trackId: track.id,
    name: "Hook",
    startBeat: 0,
    durationBeats: 16,
    assetPath: "assets/hook.mp3",
    locked: false,
    ...DEFAULT_AUDIO_CLIP_FIELDS,
    sourceOffsetBeats: 4,
  };
  return createInitialStore({
    ...DEMO_PROJECT,
    selection: { ...DEMO_PROJECT.selection, clipIds: [clip.id] },
    tracks: [...DEMO_PROJECT.tracks, { ...track, clips: [clip] }],
  });
}

function stemSuccess() {
  return {
    clientRequestId: CLIENT_REQUEST_ID,
    providerRequestId: "provider-req-1",
    stems: [
      {
        name: "vocals.mp3",
        assetPath: "assets/vocals.mp3",
        url: "composer-asset://vocals.mp3",
        stemLabel: "vocals",
      },
      {
        name: "drums.mp3",
        assetPath: "assets/drums.mp3",
        url: "composer-asset://drums.mp3",
        stemLabel: "drums",
      },
    ],
  };
}

describe("separateAudioStems chat tool", () => {
  beforeEach(() => {
    invokeMusicSeparateStems.mockReset();
    loadAudioDurationBeats.mockReset();
    clearPendingPreviewAssets();
    loadAudioDurationBeats.mockResolvedValue(20);
    globalThis.window = {
      composer: {
        files: {
          deleteStagedAsset: vi.fn().mockResolvedValue(undefined),
        },
      },
    } as unknown as Window & typeof globalThis;
  });

  it("requires confirmCost before calling the provider", async () => {
    invokeMusicSeparateStems.mockResolvedValue({
      requiresCostConfirmation: true,
      message: "Confirm paid stem separation.",
    });
    const store = projectWithAudioClip();
    const result = await executeChatTool(
      "separateAudioStems",
      {},
      {
        getStore: () => store,
        dispatch: vi.fn(),
        getProjectGeneration: () => 0,
      },
    );
    expect(result).toMatchObject({
      status: "confirmation-required",
      requiresPaidOperation: true,
    });
    expect(invokeMusicSeparateStems).toHaveBeenCalledWith({
      assetPath: "assets/hook.mp3",
      confirmCost: false,
      projectGeneration: 0,
    });
  });

  it("creates a preview that mutes the source track and tracks staged assets", async () => {
    invokeMusicSeparateStems.mockResolvedValue(stemSuccess());
    const store = projectWithAudioClip();
    const dispatch = vi.fn();
    const result = await executeChatTool(
      "separateAudioStems",
      { confirmCost: true },
      {
        getStore: () => store,
        dispatch,
        getProjectGeneration: () => 0,
      },
    );
    expect(result).toMatchObject({
      status: "preview-created",
      tool: "separateAudioStems",
      stemCount: 2,
    });
    expect(result.note).toMatch(/muted.*Apply|Apply.*muted/i);
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ type: "START_PREVIEW" }),
    );
    expect(takePendingPreviewAssets()).toEqual([
      "assets/vocals.mp3",
      "assets/drums.mp3",
    ]);
  });

  it("cleans up all stems when project generation changes during the call", async () => {
    invokeMusicSeparateStems.mockResolvedValue(stemSuccess());
    const store = projectWithAudioClip();
    let generation = 0;
    const result = await executeChatTool(
      "separateAudioStems",
      { confirmCost: true },
      {
        getStore: () => store,
        dispatch: vi.fn(),
        getProjectGeneration: () => generation++,
      },
    );
    expect(result).toMatchObject({
      status: "cancelled",
      reason: "The project changed while stem separation was in progress.",
    });
    expect(window.composer.files.deleteStagedAsset).toHaveBeenCalledTimes(2);
  });

  it("cleans up all stems when the source clip changes after provider work", async () => {
    invokeMusicSeparateStems.mockImplementation(async () => {
      store.committed = {
        ...store.committed,
        tempo: store.committed.tempo + 1,
      };
      return stemSuccess();
    });
    const store = projectWithAudioClip();
    const result = await executeChatTool(
      "separateAudioStems",
      { confirmCost: true },
      {
        getStore: () => store,
        dispatch: vi.fn(),
        getProjectGeneration: () => 0,
      },
    );
    expect(result).toMatchObject({
      status: "cancelled",
      reason: "The project changed while stem separation was in progress.",
    });
  });

  it("cleans up all stems when decoded durations fail validation", async () => {
    invokeMusicSeparateStems.mockResolvedValue(stemSuccess());
    loadAudioDurationBeats.mockResolvedValueOnce(10).mockResolvedValueOnce(10);
    const store = projectWithAudioClip();
    const result = await executeChatTool(
      "separateAudioStems",
      { confirmCost: true },
      {
        getStore: () => store,
        dispatch: vi.fn(),
        getProjectGeneration: () => 0,
      },
    );
    expect(result).toMatchObject({ ok: false });
    expect(window.composer.files.deleteStagedAsset).toHaveBeenCalledTimes(2);
  });

  it("threads the renderer music request id into preview provenance", async () => {
    invokeMusicSeparateStems.mockResolvedValue(stemSuccess());
    const store = projectWithAudioClip();
    const dispatch = vi.fn();
    await executeChatTool(
      "separateAudioStems",
      { confirmCost: true },
      {
        getStore: () => store,
        dispatch,
        getProjectGeneration: () => 0,
      },
    );
    const previewAction = dispatch.mock.calls.find(
      ([action]) => action.type === "START_PREVIEW",
    )?.[0];
    const previewProject = resolveProject({
      ...store,
      preview: previewAction.transaction,
    });
    const stemClip = previewProject.tracks
      .flatMap((track) => (track.kind === "audio" ? track.clips : []))
      .find((clip) => clip.assetPath === "assets/vocals.mp3");
    expect(stemClip?.generationMetadata?.clientRequestId).toBe(CLIENT_REQUEST_ID);
    expect(
      previewProject.tracks.find((track) => track.id === stemClip?.trackId)?.mute,
    ).not.toBe(true);
    expect(
      previewProject.tracks.find((track) =>
        track.clips.some((clip) => clip.id === "clip-audio"),
      )?.mute,
    ).toBe(true);
  });
});
