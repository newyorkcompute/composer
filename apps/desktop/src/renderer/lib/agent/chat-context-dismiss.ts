import type { AgentContextRef } from "../../../shared/agent-chat";
import type { AudioGenerationTarget } from "@/lib/music/audio-generation-preview";
import type { AudioInpaintTarget } from "@/lib/music/audio-inpaint-preview";
import type { AudioStemSeparationTarget } from "@/lib/music/audio-stem-separation-preview";
import {
  inpaintTargetMatchesBarRange,
  inpaintTargetMatchesClip,
} from "@/lib/music/audio-inpaint-target";
import {
  stemSeparationTargetMatchesClip,
  stemSeparationTargetMatchesTrack,
} from "@/lib/music/audio-stem-separation-target";
import type { Project, StoreAction } from "@/lib/project";

export function dismissChatContextRef(input: {
  ref: AgentContextRef;
  project: Project;
  audioTarget: AudioGenerationTarget | null;
  audioInpaintTarget?: AudioInpaintTarget | null;
  audioStemSeparationTarget?: AudioStemSeparationTarget | null;
  dispatch: (action: StoreAction) => void;
  onAudioTargetClear: () => void;
  onAudioInpaintTargetClear?: () => void;
  onAudioStemSeparationTargetClear?: () => void;
}): void {
  const selection = input.project.selection;
  const clearInpaint = input.onAudioInpaintTargetClear ?? input.onAudioTargetClear;
  const clearStemSeparation =
    input.onAudioStemSeparationTargetClear ?? input.onAudioTargetClear;
  const inpaintTarget = input.audioInpaintTarget;
  const stemSeparationTarget = input.audioStemSeparationTarget;

  switch (input.ref.kind) {
    case "barRange": {
      const matchesSelection =
        selection.barRange?.startBar === input.ref.startBar &&
        selection.barRange?.endBar === input.ref.endBar;
      const matchesAudioTarget =
        input.audioTarget?.barRange.startBar === input.ref.startBar &&
        input.audioTarget?.barRange.endBar === input.ref.endBar;
      const matchesInpaintTarget =
        inpaintTarget != null &&
        inpaintTargetMatchesBarRange(inpaintTarget, input.ref);

      if (matchesSelection) {
        input.dispatch({
          type: "SET_SELECTION",
          selection: { ...selection, barRange: null },
        });
      }
      if (matchesAudioTarget) {
        input.onAudioTargetClear();
      }
      if (matchesInpaintTarget) {
        clearInpaint();
      }
      break;
    }
    case "track": {
      const trackRef = input.ref;
      input.dispatch({
        type: "SET_SELECTION",
        selection: {
          ...selection,
          trackIds: selection.trackIds.filter((id) => id !== trackRef.trackId),
        },
      });
      if (input.audioTarget?.trackId === trackRef.trackId) {
        input.onAudioTargetClear();
      }
      if (inpaintTarget?.trackId === trackRef.trackId) {
        clearInpaint();
      }
      if (
        stemSeparationTarget != null &&
        stemSeparationTargetMatchesTrack(stemSeparationTarget, trackRef.trackId)
      ) {
        clearStemSeparation();
      }
      break;
    }
    case "section":
      input.dispatch({
        type: "SET_SELECTION",
        selection: { ...selection, barRange: null },
      });
      break;
    case "audioClip": {
      const clipRef = input.ref;
      const matchesInpaintClip =
        inpaintTarget != null &&
        inpaintTargetMatchesClip(inpaintTarget, clipRef.clipId);

      input.dispatch({
        type: "SET_SELECTION",
        selection: {
          ...selection,
          clipIds: selection.clipIds.filter((id) => id !== clipRef.clipId),
          ...(matchesInpaintClip &&
          selection.barRange &&
          inpaintTargetMatchesBarRange(inpaintTarget, selection.barRange)
            ? { barRange: null }
            : {}),
        },
      });

      if (matchesInpaintClip) {
        clearInpaint();
      }
      if (
        stemSeparationTarget != null &&
        stemSeparationTargetMatchesClip(stemSeparationTarget, clipRef.clipId)
      ) {
        clearStemSeparation();
      }
      break;
    }
    case "midiClip": {
      const clipRef = input.ref;
      input.dispatch({
        type: "SET_SELECTION",
        selection: {
          ...selection,
          clipIds: selection.clipIds.filter((id) => id !== clipRef.clipId),
        },
      });
      break;
    }
  }
}
