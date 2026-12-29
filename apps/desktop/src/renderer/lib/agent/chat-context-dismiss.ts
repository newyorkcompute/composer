import type { AgentContextRef } from "@composer/assistant/chat-request";
import type { AudioGenerationTarget } from "@/lib/music/audio-generation-preview";
import type { AudioInpaintTarget } from "@/lib/music/audio-inpaint-preview";
import type { AudioReferenceConditioningTarget } from "@/lib/music/audio-reference-conditioning-preview";
import { barRangesEqual } from "@composer/song/section-edit";
import type { Project, StoreAction } from "@composer/song";

/** The track was selected along with its clip, so it goes once none of its clips are left. */
function withoutClip(
  { selection, tracks }: Project,
  { clipId, trackId }: { clipId: string; trackId: string },
) {
  const clipIds = selection.clipIds.filter((id) => id !== clipId);
  const track = tracks.find(({ id }) => id === trackId);
  const stillSelected = new Set(clipIds);
  const keepsTrack = track?.clips.some(({ id }) => stillSelected.has(id));
  return {
    clipIds,
    trackIds: keepsTrack ? selection.trackIds : selection.trackIds.filter((id) => id !== trackId),
  };
}

export function dismissChatContextRef(input: {
  ref: AgentContextRef;
  project: Project;
  audioTarget: AudioGenerationTarget | null;
  audioInpaintTarget?: AudioInpaintTarget | null;
  audioReferenceConditioningTarget?: AudioReferenceConditioningTarget | null;
  dispatch: (action: StoreAction) => void;
  onAudioTargetClear: () => void;
  onAudioInpaintTargetClear?: () => void;
  onAudioReferenceConditioningTargetClear?: () => void;
}): void {
  const selection = input.project.selection;
  const clearInpaint = input.onAudioInpaintTargetClear ?? input.onAudioTargetClear;
  const clearReferenceConditioning =
    input.onAudioReferenceConditioningTargetClear ?? input.onAudioTargetClear;
  const inpaintTarget = input.audioInpaintTarget;
  const referenceConditioningTarget = input.audioReferenceConditioningTarget;

  switch (input.ref.kind) {
    case "barRange": {
      const matchesSelection =
        selection.barRange?.startBar === input.ref.startBar &&
        selection.barRange?.endBar === input.ref.endBar;
      const matchesAudioTarget =
        input.audioTarget?.barRange.startBar === input.ref.startBar &&
        input.audioTarget?.barRange.endBar === input.ref.endBar;
      const matchesInpaintTarget =
        inpaintTarget != null && barRangesEqual(inpaintTarget.barRange, input.ref);
      const matchesReferenceTarget =
        referenceConditioningTarget != null &&
        barRangesEqual(referenceConditioningTarget.barRange, input.ref);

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
      if (matchesReferenceTarget) {
        clearReferenceConditioning();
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
      if (referenceConditioningTarget?.trackId === trackRef.trackId) {
        clearReferenceConditioning();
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
      const matchesInpaintClip = inpaintTarget?.clipId === clipRef.clipId;
      const matchesReferenceClip = referenceConditioningTarget?.clipId === clipRef.clipId;
      const clearsBarRange =
        (matchesInpaintClip && barRangesEqual(inpaintTarget.barRange, selection.barRange)) ||
        (matchesReferenceClip &&
          barRangesEqual(referenceConditioningTarget.barRange, selection.barRange));

      input.dispatch({
        type: "SET_SELECTION",
        selection: {
          ...selection,
          ...withoutClip(input.project, clipRef),
          barRange: clearsBarRange ? null : selection.barRange,
        },
      });

      if (matchesInpaintClip) {
        clearInpaint();
      }
      if (matchesReferenceClip) {
        clearReferenceConditioning();
      }
      break;
    }
    case "midiClip": {
      const clipRef = input.ref;
      input.dispatch({
        type: "SET_SELECTION",
        selection: {
          ...selection,
          ...withoutClip(input.project, clipRef),
        },
      });
      break;
    }
  }
}
