import type { AgentContextRef } from "../../../shared/agent-chat";
import type { AudioStemSeparationTarget } from "@/lib/music/audio-stem-separation-preview";
import type { AudioReferenceConditioningTarget } from "@/lib/music/audio-reference-conditioning-preview";
import type { AudioClip, MidiClip, Project, Track } from "@/lib/project";

function findClipOnProject(
  project: Project,
  clipId: string,
): { track: Track; clip: AudioClip | MidiClip } | null {
  for (const track of project.tracks) {
    const clip = track.clips.find((c) => c.id === clipId);
    if (clip) {
      return { track, clip };
    }
  }
  return null;
}

export function chatContextRefKey(ref: AgentContextRef): string {
  switch (ref.kind) {
    case "barRange":
      return `barRange:${ref.startBar}-${ref.endBar}`;
    case "track":
      return `track:${ref.trackId}`;
    case "section":
      return `section:${ref.sectionId}`;
    case "audioClip":
      return `audioClip:${ref.clipId}`;
    case "midiClip":
      return `midiClip:${ref.clipId}`;
  }
}

function addRef(
  refs: AgentContextRef[],
  seen: Set<string>,
  suppressedKeys: ReadonlySet<string> | undefined,
  ref: AgentContextRef,
): void {
  const key = chatContextRefKey(ref);
  if (suppressedKeys?.has(key) || seen.has(key)) {
    return;
  }
  seen.add(key);
  refs.push(ref);
}

export function buildChatContextRefs(
  project: Project,
  options?: {
    audioTarget?: { trackId: string; barRange: { startBar: number; endBar: number } } | null;
    audioInpaintTarget?: {
      clipId: string;
      trackId: string;
      barRange: { startBar: number; endBar: number };
    } | null;
    audioReferenceConditioningTarget?: AudioReferenceConditioningTarget | null;
    audioStemSeparationTarget?: AudioStemSeparationTarget | null;
    suppressedKeys?: ReadonlySet<string>;
  },
): AgentContextRef[] {
  const refs: AgentContextRef[] = [];
  const seen = new Set<string>();
  const suppressedKeys = options?.suppressedKeys;

  const selectionBarRange = project.selection.barRange;
  if (selectionBarRange) {
    addRef(refs, seen, suppressedKeys, {
      kind: "barRange",
      startBar: selectionBarRange.startBar,
      endBar: selectionBarRange.endBar,
    });
  }

  const tracksById = new Map(project.tracks.map((track) => [track.id, track]));
  for (const trackId of project.selection.trackIds) {
    const track = tracksById.get(trackId);
    if (!track) {
      continue;
    }
    addRef(refs, seen, suppressedKeys, {
      kind: "track",
      trackId: track.id,
      name: track.name,
      trackKind: track.kind,
    });
  }

  if (selectionBarRange) {
    for (const section of project.sections) {
      if (
        section.startBar === selectionBarRange.startBar &&
        section.endBar === selectionBarRange.endBar
      ) {
        addRef(refs, seen, suppressedKeys, {
          kind: "section",
          sectionId: section.id,
          name: section.name,
          startBar: section.startBar,
          endBar: section.endBar,
        });
      }
    }
  }

  for (const clipId of project.selection.clipIds) {
    const located = findClipOnProject(project, clipId);
    if (!located) {
      continue;
    }
    const { track, clip } = located;
    if (track.kind === "audio") {
      const audioClip = clip as AudioClip;
      addRef(refs, seen, suppressedKeys, {
        kind: "audioClip",
        clipId: audioClip.id,
        trackId: track.id,
        name: audioClip.name,
        ...(audioClip.generationMetadata?.prompt
          ? { generationPrompt: audioClip.generationMetadata.prompt }
          : {}),
      });
    } else {
      const midiClip = clip as MidiClip;
      addRef(refs, seen, suppressedKeys, {
        kind: "midiClip",
        clipId: midiClip.id,
        trackId: track.id,
        name: midiClip.name,
      });
    }
  }

  const audioInpaintTarget = options?.audioInpaintTarget;
  if (audioInpaintTarget) {
    const located = findClipOnProject(project, audioInpaintTarget.clipId);
    if (located && located.track.kind === "audio") {
      const audioClip = located.clip as AudioClip;
      addRef(refs, seen, suppressedKeys, {
        kind: "audioClip",
        clipId: audioClip.id,
        trackId: located.track.id,
        name: audioClip.name,
        ...(audioClip.generationMetadata?.prompt
          ? { generationPrompt: audioClip.generationMetadata.prompt }
          : {}),
      });
      addRef(refs, seen, suppressedKeys, {
        kind: "barRange",
        startBar: audioInpaintTarget.barRange.startBar,
        endBar: audioInpaintTarget.barRange.endBar,
      });
    }
  }

  const audioReferenceConditioningTarget =
    options?.audioReferenceConditioningTarget;
  if (audioReferenceConditioningTarget) {
    const located = findClipOnProject(
      project,
      audioReferenceConditioningTarget.clipId,
    );
    if (located && located.track.kind === "audio") {
      const audioClip = located.clip as AudioClip;
      addRef(refs, seen, suppressedKeys, {
        kind: "audioClip",
        clipId: audioClip.id,
        trackId: located.track.id,
        name: audioClip.name,
        ...(audioClip.generationMetadata?.prompt
          ? { generationPrompt: audioClip.generationMetadata.prompt }
          : {}),
      });
      addRef(refs, seen, suppressedKeys, {
        kind: "barRange",
        startBar: audioReferenceConditioningTarget.barRange.startBar,
        endBar: audioReferenceConditioningTarget.barRange.endBar,
      });
    }
  }

  const audioStemSeparationTarget = options?.audioStemSeparationTarget;
  if (audioStemSeparationTarget) {
    const located = findClipOnProject(
      project,
      audioStemSeparationTarget.clipId,
    );
    if (located && located.track.kind === "audio") {
      const audioClip = located.clip as AudioClip;
      addRef(refs, seen, suppressedKeys, {
        kind: "audioClip",
        clipId: audioClip.id,
        trackId: located.track.id,
        name: audioClip.name,
        ...(audioClip.generationMetadata?.prompt
          ? { generationPrompt: audioClip.generationMetadata.prompt }
          : {}),
      });
      addRef(refs, seen, suppressedKeys, {
        kind: "track",
        trackId: located.track.id,
        name: located.track.name,
        trackKind: located.track.kind,
      });
    }
  }

  const audioTarget = options?.audioTarget;
  if (audioTarget) {
    const track = project.tracks.find((t) => t.id === audioTarget.trackId);
    if (track) {
      addRef(refs, seen, suppressedKeys, {
        kind: "track",
        trackId: track.id,
        name: track.name,
        trackKind: track.kind,
      });
      addRef(refs, seen, suppressedKeys, {
        kind: "barRange",
        startBar: audioTarget.barRange.startBar,
        endBar: audioTarget.barRange.endBar,
      });
    }
  }

  return refs;
}
