import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createEmptyAudioTrack,
  DEFAULT_AUDIO_CLIP_FIELDS,
  DEMO_PROJECT,
} from "@composer/song";
import { resolveProject } from "@composer/song/helpers";
import { createInitialStore } from "@composer/song/store";
import { executeChatTool } from "@/lib/agent/chat-tools";
import {
  clearPendingPreviewAssets,
  takePendingPreviewAssetsForGeneration,
} from "@/lib/music/pending-preview-assets";
import { chatToolDeps } from "../../../test/chat-tool-deps";

const { invokeMusicSeparateStems } = vi.hoisted(() => ({
  invokeMusicSeparateStems: vi.fn(),
}));

const { splitOnComputer } = vi.hoisted(() => ({ splitOnComputer: vi.fn() }));

vi.mock("@/lib/stems/split-on-computer", () => ({ splitOnComputer }));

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
    splitOnComputer.mockReset();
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

  it("sends the selected clip to ElevenLabs without asking first", async () => {
    invokeMusicSeparateStems.mockResolvedValue(stemSuccess());
    const result = await executeChatTool(
      "separateAudioStems",
      { useElevenLabs: true },
      chatToolDeps(projectWithAudioClip(), vi.fn()),
    );
    expect(result).toMatchObject({ status: "stems-added" });
    expect(invokeMusicSeparateStems).toHaveBeenCalledExactlyOnceWith({
      assetPath: "assets/hook.mp3",
      projectGeneration: 0,
    });
  });

  it("stages stems that mute the source clip and tracks staged assets", async () => {
    invokeMusicSeparateStems.mockResolvedValue(stemSuccess());
    const store = projectWithAudioClip();
    const dispatch = vi.fn();
    const result = await executeChatTool(
      "separateAudioStems",
      { clipId: "clip-audio", useElevenLabs: true },
      chatToolDeps(store, dispatch),
    );
    expect(result).toMatchObject({
      status: "stems-added",
      tool: "separateAudioStems",
      stemCount: 2,
    });
    expect(result.note).toMatch(/original clip.*muted/i);
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ type: "START_PREVIEW" }),
    );
    expect(takePendingPreviewAssetsForGeneration(0)).toEqual([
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
      { clipId: "clip-audio", useElevenLabs: true },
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
      { clipId: "clip-audio", useElevenLabs: true },
      chatToolDeps(store, dispatch),
    );
    expect(result).toMatchObject({ status: "stems-added" });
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
      { clipId: "clip-audio", useElevenLabs: true },
      { getStore: () => store, dispatch: vi.fn(), getProjectGeneration: () => 0 },
    );
    expect(result).toMatchObject({ status: "cancelled" });
    expect(window.composer.files.deleteStagedAsset).toHaveBeenCalledTimes(2);
  });

  it("cleans up all stems when the clip combines takes by then", async () => {
    const store = projectWithAudioClip();
    invokeMusicSeparateStems.mockImplementation(async () => {
      const takeParts = [{ number: 2, startBeat: 0, endBeat: 4 }];
      const tracks = store.committed.tracks.map((track) =>
        track.kind === "audio"
          ? { ...track, clips: track.clips.map((clip) => ({ ...clip, takeParts })) }
          : track,
      );
      store.committed = { ...store.committed, tracks };
      return stemSuccess();
    });
    const result = await executeChatTool(
      "separateAudioStems",
      { clipId: "clip-audio", useElevenLabs: true },
      { getStore: () => store, dispatch: vi.fn(), getProjectGeneration: () => 0 },
    );
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/one whole take/) });
    expect(window.composer.files.deleteStagedAsset).toHaveBeenCalledTimes(2);
  });

  it("accepts stems as long as the file when the clip lasts longer than it", async () => {
    invokeMusicSeparateStems.mockResolvedValue(stemSuccess());
    loadAudioDurationBeats.mockResolvedValue(13);
    const store = projectWithAudioClip();
    const result = await executeChatTool(
      "separateAudioStems",
      { clipId: "clip-audio", useElevenLabs: true },
      { getStore: () => store, dispatch: vi.fn(), getProjectGeneration: () => 0 },
    );
    expect(result).toMatchObject({ status: "stems-added" });
  });

  it("cleans up all stems when decoded durations fail validation", async () => {
    invokeMusicSeparateStems.mockResolvedValue(stemSuccess());
    loadAudioDurationBeats.mockResolvedValueOnce(10).mockResolvedValueOnce(10);
    const store = projectWithAudioClip();
    const result = await executeChatTool(
      "separateAudioStems",
      { clipId: "clip-audio", useElevenLabs: true },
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
      { clipId: "clip-audio", useElevenLabs: true },
      chatToolDeps(store, dispatch),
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
      { clipId: "clip-audio", useElevenLabs: true },
      chatToolDeps(store, dispatch),
    );
    expect(result).toMatchObject({
      status: "stems-added",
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
      { clipId: "clip-audio", useElevenLabs: true },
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

  it("splits the clip that is named, not the selected one", async () => {
    splitOnComputer.mockResolvedValue(stemSuccess());
    await executeChatTool(
      "separateAudioStems",
      { clipId: "clip-other" },
      chatToolDeps(projectWithTwoAudioClips(), vi.fn()),
    );
    expect(splitOnComputer).toHaveBeenCalledWith(
      expect.objectContaining({ assetPath: "assets/other.mp3" }),
    );
  });

  it("splits on this computer without asking, uploading or crediting a service", async () => {
    splitOnComputer.mockResolvedValue(stemSuccess());
    const dispatch = vi.fn();
    const result = await executeChatTool(
      "separateAudioStems",
      { vocalsOnly: true },
      chatToolDeps(projectWithAudioClip(), dispatch),
    );
    expect(result).toMatchObject({
      status: "stems-added",
      madeWith: "On this computer · free",
      stemCount: 2,
    });
    expect(splitOnComputer).toHaveBeenCalledWith({
      assetPath: "assets/hook.mp3",
      vocalsOnly: true,
      projectGeneration: 0,
    });
    expect(invokeMusicSeparateStems).not.toHaveBeenCalled();
    const { patches } = dispatch.mock.calls[0]![0].transaction.takes[0];
    const clips = patches.flatMap(({ clip }: { clip?: object }) => clip ?? []);
    expect(clips).toHaveLength(2);
    for (const clip of clips) expect(clip).toMatchObject({ generationMetadata: undefined });
  });
});
