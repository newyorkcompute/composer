import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createEmptyAudioTrack,
  DEFAULT_AUDIO_CLIP_FIELDS,
  DEMO_PROJECT,
} from "@composer/song";
import { createInitialStore, resolveProject } from "@composer/song/store";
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

const { buildAudioStemSeparationPreviewResult } = vi.hoisted(() => ({
  buildAudioStemSeparationPreviewResult: vi.fn(),
}));

vi.mock("@/lib/music/stem-separation-ipc", () => ({
  invokeMusicSeparateStems,
}));

vi.mock("@/lib/music/audio-stem-separation-preview", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/music/audio-stem-separation-preview")>();
  buildAudioStemSeparationPreviewResult.mockImplementation(
    actual.buildAudioStemSeparationPreviewResult,
  );
  return {
    ...actual,
    buildAudioStemSeparationPreviewResult,
  };
});

vi.mock("@/lib/editor/drop-import-audio", () => ({
  loadAudioDurationBeats,
}));

const CLIENT_REQUEST_ID = "00000000-0000-4000-8000-000000000001";

function projectWithAudioClip(options?: {
  durationBeats?: number;
  tempo?: number;
  clipId?: string;
  assetPath?: string;
}) {
  const track = createEmptyAudioTrack("Hook");
  const clip = {
    id: options?.clipId ?? "clip-audio",
    trackId: track.id,
    name: "Hook",
    startBeat: 0,
    durationBeats: options?.durationBeats ?? 16,
    assetPath: options?.assetPath ?? "assets/hook.mp3",
    locked: false,
    ...DEFAULT_AUDIO_CLIP_FIELDS,
    sourceOffsetBeats: 4,
  };
  return createInitialStore({
    ...DEMO_PROJECT,
    tempo: options?.tempo ?? DEMO_PROJECT.tempo,
    selection: { ...DEMO_PROJECT.selection, clipIds: [clip.id] },
    tracks: [...DEMO_PROJECT.tracks, { ...track, clips: [clip] }],
  });
}

function projectWithTwoAudioClips() {
  const boundTrack = createEmptyAudioTrack("Bound");
  const otherTrack = createEmptyAudioTrack("Other");
  const boundClip = {
    id: "clip-bound",
    trackId: boundTrack.id,
    name: "Bound",
    startBeat: 0,
    durationBeats: 16,
    assetPath: "assets/bound.mp3",
    locked: false,
    ...DEFAULT_AUDIO_CLIP_FIELDS,
    sourceOffsetBeats: 4,
  };
  const otherClip = {
    id: "clip-other",
    trackId: otherTrack.id,
    name: "Other",
    startBeat: 0,
    durationBeats: 16,
    assetPath: "assets/other.mp3",
    locked: false,
    ...DEFAULT_AUDIO_CLIP_FIELDS,
    sourceOffsetBeats: 4,
  };
  return createInitialStore({
    ...DEMO_PROJECT,
    selection: {
      ...DEMO_PROJECT.selection,
      clipIds: ["clip-other"],
      trackIds: [otherTrack.id],
    },
    tracks: [
      ...DEMO_PROJECT.tracks,
      { ...boundTrack, clips: [boundClip] },
      { ...otherTrack, clips: [otherClip] },
    ],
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
    buildAudioStemSeparationPreviewResult.mockClear();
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
    expect(takePendingPreviewAssets(0)).toEqual([
      { assetPath: "assets/vocals.mp3", projectGeneration: 0 },
      { assetPath: "assets/drums.mp3", projectGeneration: 0 },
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

  it("keeps the paid stems when the clip and tempo are edited meanwhile", async () => {
    const store = projectWithAudioClip();
    invokeMusicSeparateStems.mockImplementation(async () => {
      store.committed = {
        ...store.committed,
        tempo: store.committed.tempo + 1,
        tracks: store.committed.tracks.map((track) =>
          track.kind === "audio"
            ? { ...track, clips: track.clips.map((clip) => ({ ...clip, startBeat: 8 })) }
            : track,
        ),
      };
      return stemSuccess();
    });
    const dispatch = vi.fn();
    const result = await executeChatTool(
      "separateAudioStems",
      { confirmCost: true },
      { getStore: () => store, dispatch, getProjectGeneration: () => 0 },
    );
    expect(result).toMatchObject({ status: "preview-created" });
    const { transaction } = dispatch.mock.calls[0]![0];
    const stems = transaction.takes[0].patches.filter(
      ({ type }: { type: string }) => type === "addAudioClip",
    );
    expect(stems).toHaveLength(2);
    expect(stems[0].clip.startBeat).toBe(8);
  });

  it("cleans up all stems when the clip is deleted meanwhile", async () => {
    const store = projectWithAudioClip();
    invokeMusicSeparateStems.mockImplementation(async () => {
      store.committed = DEMO_PROJECT;
      return stemSuccess();
    });
    const result = await executeChatTool(
      "separateAudioStems",
      { confirmCost: true },
      { getStore: () => store, dispatch: vi.fn(), getProjectGeneration: () => 0 },
    );
    expect(result).toMatchObject({ status: "cancelled" });
    expect(window.composer.files.deleteStagedAsset).toHaveBeenCalledTimes(2);
  });

  it("accepts stems as long as the file when the clip lasts longer than it", async () => {
    invokeMusicSeparateStems.mockResolvedValue(stemSuccess());
    loadAudioDurationBeats.mockResolvedValue(13);
    const store = projectWithAudioClip();
    const result = await executeChatTool(
      "separateAudioStems",
      { confirmCost: true },
      { getStore: () => store, dispatch: vi.fn(), getProjectGeneration: () => 0 },
    );
    expect(result).toMatchObject({ status: "preview-created" });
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

  it("creates a preview for a sub-3s clip without clamping musicLengthMs", async () => {
    invokeMusicSeparateStems.mockResolvedValue(stemSuccess());
    const store = projectWithAudioClip({ durationBeats: 2, tempo: 120 });
    loadAudioDurationBeats.mockResolvedValue(6);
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
    });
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
    expect(stemClip?.generationMetadata?.musicLengthMs).toBe(1_000);
  });

  it("cleans up all stems when preview construction fails", async () => {
    invokeMusicSeparateStems.mockResolvedValue(stemSuccess());
    buildAudioStemSeparationPreviewResult.mockImplementationOnce(() => {
      throw new Error("Stem preview provenance failed.");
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
      ok: false,
      error: "Stem preview provenance failed.",
    });
    expect(window.composer.files.deleteStagedAsset).toHaveBeenCalledTimes(2);
  });

  it("uses the bound stem target clip when selection drifts and confirmCost is true", async () => {
    invokeMusicSeparateStems.mockResolvedValue(stemSuccess());
    const store = projectWithTwoAudioClips();
    const boundTrack = store.committed.tracks.find((candidate) =>
      candidate.clips.some((clip) => clip.id === "clip-bound"),
    );
    expect(boundTrack?.kind).toBe("audio");
    if (!boundTrack || boundTrack.kind !== "audio") {
      throw new Error("expected bound audio clip track");
    }

    await executeChatTool(
      "separateAudioStems",
      { confirmCost: true },
      {
        getStore: () => store,
        dispatch: vi.fn(),
        getProjectGeneration: () => 0,
        getAudioStemSeparationTarget: () => ({
          clipId: "clip-bound",
          trackId: boundTrack.id,
        }),
      },
    );

    expect(invokeMusicSeparateStems).toHaveBeenCalledWith(
      expect.objectContaining({ assetPath: "assets/bound.mp3" }),
    );
  });

  it("uses an explicit clipId even when it mismatches the attached target", async () => {
    invokeMusicSeparateStems.mockResolvedValue(stemSuccess());
    const store = projectWithTwoAudioClips();
    const boundTrack = store.committed.tracks.find((candidate) =>
      candidate.clips.some((clip) => clip.id === "clip-bound"),
    );
    expect(boundTrack?.kind).toBe("audio");
    if (!boundTrack || boundTrack.kind !== "audio") {
      throw new Error("expected bound audio clip track");
    }

    await executeChatTool(
      "separateAudioStems",
      { confirmCost: true, clipId: "clip-other" },
      {
        getStore: () => store,
        dispatch: vi.fn(),
        getProjectGeneration: () => 0,
        getAudioStemSeparationTarget: () => ({
          clipId: "clip-bound",
          trackId: boundTrack.id,
        }),
      },
    );

    expect(invokeMusicSeparateStems).toHaveBeenCalledWith(
      expect.objectContaining({ assetPath: "assets/other.mp3" }),
    );
  });

  it("falls back to the single selected clip when no target is attached", async () => {
    invokeMusicSeparateStems.mockResolvedValue(stemSuccess());
    const store = projectWithTwoAudioClips();

    await executeChatTool(
      "separateAudioStems",
      { confirmCost: true },
      {
        getStore: () => store,
        dispatch: vi.fn(),
        getProjectGeneration: () => 0,
      },
    );

    expect(invokeMusicSeparateStems).toHaveBeenCalledWith(
      expect.objectContaining({ assetPath: "assets/other.mp3" }),
    );
  });
});
