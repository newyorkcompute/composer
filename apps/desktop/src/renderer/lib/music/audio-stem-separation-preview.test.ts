import { describe, expect, it } from "vitest";
import {
  createEmptyAudioTrack,
  DEFAULT_AUDIO_CLIP_FIELDS,
  DEMO_PROJECT,
} from "@composer/song";
import { alignLoop } from "@/lib/editor/match-loop-tempo";
import { buildAudioStemSeparationPreviewResult } from "./audio-stem-separation-preview";

describe("buildAudioStemSeparationPreviewResult", () => {
  const track = createEmptyAudioTrack("Hook");
  const clip = {
    id: "clip-source",
    trackId: track.id,
    name: "Hook",
    startBeat: 8,
    durationBeats: 16,
    assetPath: "assets/hook.mp3",
    locked: false,
    ...DEFAULT_AUDIO_CLIP_FIELDS,
    sourceOffsetBeats: 4,
    gain: 0.8,
    fadeInBeats: 1,
    fadeOutBeats: 2,
    generationMetadata: {
      provider: "elevenlabs" as const,
      modelId: "music_v2" as const,
      prompt: "Warm hook",
      generatedAt: "2026-07-18T22:00:00.000Z",
      musicLengthMs: 8000,
      barRange: { startBar: 2, endBar: 6 },
      outputFormat: "mp3_48000_192" as const,
      providerSongId: "stored-song",
    },
  };

  const project = {
    ...DEMO_PROJECT,
    tracks: [...DEMO_PROJECT.tracks, { ...track, clips: [clip] }],
  };

  it("plays stems of a tempo-matched loop at the loop's tempo", () => {
    const { alignment } = alignLoop({ bpm: 90, beats: 16 }, (16 * 60) / 90, 120);
    const preview = buildAudioStemSeparationPreviewResult({
      project,
      sourceClip: { ...clip, alignment, loopLengthBeats: 8 },
      splitBy: "elevenlabs",
      clientRequestId: "00000000-0000-4000-8000-000000000001",
      separation: {
        clientRequestId: "00000000-0000-4000-8000-000000000001",
        stems: [
          {
            name: "drums.mp3",
            assetPath: "assets/drums.mp3",
            url: "composer-asset://drums.mp3",
            stemLabel: "drums",
          },
        ],
      },
    });
    expect(preview.patches.at(-1)).toMatchObject({
      type: "addAudioClip",
      clip: { alignment, loopLengthBeats: 8 },
    });
  });

  it("names each stem's track after the stem, and its clip after the source too", () => {
    const preview = buildAudioStemSeparationPreviewResult({
      project,
      sourceClip: clip,
      splitBy: "computer",
      clientRequestId: "00000000-0000-4000-8000-000000000001",
      separation: {
        clientRequestId: "00000000-0000-4000-8000-000000000001",
        stems: [
          {
            name: "drums.mp3",
            assetPath: "assets/drums.mp3",
            url: "composer-asset://drums.mp3",
            stemLabel: "drums",
          },
        ],
      },
    });
    expect(preview.patches.slice(-2)).toMatchObject([
      { type: "addAudioTrack", track: { name: "Drums" } },
      { type: "addAudioClip", clip: { name: `Drums · ${clip.name}` } },
    ]);
  });

  it("aligns trimmed stems, mutes the source track, and preserves provenance", () => {
    const preview = buildAudioStemSeparationPreviewResult({
      project,
      sourceClip: clip,
      splitBy: "elevenlabs",
      clientRequestId: "00000000-0000-4000-8000-000000000001",
      separation: {
        clientRequestId: "00000000-0000-4000-8000-000000000001",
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
      },
    });

    expect(preview.patches[0]).toEqual({
      type: "setTrackMute",
      trackId: track.id,
      mute: true,
    });

    const resolvedTracks = preview.patches.reduce((count, patch) => {
      if (patch.type === "addAudioTrack") return count + 1;
      return count;
    }, 0);
    expect(resolvedTracks).toBe(2);

    const stemClips = preview.patches.flatMap((patch) =>
      patch.type === "addAudioClip" ? [patch.clip] : [],
    );
    expect(stemClips).toHaveLength(2);
    for (const stemClip of stemClips) {
      expect(stemClip.startBeat).toBe(clip.startBeat);
      expect(stemClip.durationBeats).toBe(clip.durationBeats);
      expect(stemClip.sourceOffsetBeats).toBe(clip.sourceOffsetBeats);
      expect(stemClip.gain).toBe(clip.gain);
      expect(stemClip.fadeInBeats).toBe(clip.fadeInBeats);
      expect(stemClip.fadeOutBeats).toBe(clip.fadeOutBeats);
      expect(stemClip.generationMetadata?.generationMode).toBe("stemSeparation");
      expect(stemClip.generationMetadata?.outputFormat).toBe("mp3_44100_128");
      expect(stemClip.generationMetadata?.sourceClipId).toBe(clip.id);
      expect(stemClip.generationMetadata?.sourceProviderSongId).toBe("stored-song");
      expect(stemClip.generationMetadata?.providerRequestId).toBe("provider-req-1");
    }
  });

  it("preserves exact sub-3s musicLengthMs for short source clips", () => {
    const shortClip = {
      ...clip,
      durationBeats: 2,
    };
    const shortProject = {
      ...project,
      tempo: 120,
      tracks: [...DEMO_PROJECT.tracks, { ...track, clips: [shortClip] }],
    };
    const preview = buildAudioStemSeparationPreviewResult({
      project: shortProject,
      sourceClip: shortClip,
      splitBy: "elevenlabs",
      clientRequestId: "00000000-0000-4000-8000-000000000001",
      separation: {
        clientRequestId: "00000000-0000-4000-8000-000000000001",
        providerRequestId: "provider-req-1",
        stems: [
          {
            name: "vocals.mp3",
            assetPath: "assets/vocals.mp3",
            url: "composer-asset://vocals.mp3",
            stemLabel: "vocals",
          },
        ],
      },
    });
    const stemClip = preview.patches.find(
      (patch) => patch.type === "addAudioClip",
    )?.clip;
    expect(stemClip?.generationMetadata?.musicLengthMs).toBe(1_000);
  });
});
