import { createClipId, isPreviewOnlyClip, type MidiClip } from "@composer/song";
import { extendProjectPatches } from "@composer/song/clip-edit";
import { barBeats } from "@composer/song/time-signature";
import { useProjectStoreWithSelection } from "@/hooks/useProjectStore";
import { findSelectedMidiClip } from "@/hooks/usePianoRollClipContext";
import { audioEngine } from "@/lib/audio/audio-engine";
import { resolveDetailTrack } from "@/lib/editor/detail-track";
import { drumKitOfTrack, freeBarFrom } from "@/lib/editor/drum-steps";

const NEW_BEAT_BARS = 2;

/** The drum clip that the step sequencer shows, and the track it is on. */
export function useDrumClip() {
  const { project, store, dispatch } = useProjectStoreWithSelection();
  const clip = findSelectedMidiClip(project)?.clip ?? null;
  const detailTrack = resolveDetailTrack(project);
  const track = detailTrack?.kind === "midi" ? detailTrack : null;
  const isPreview = clip !== null && isPreviewOnlyClip(store, clip.trackId, clip.id);
  const isLocked = clip?.locked ?? false;

  const beatsPerBar = barBeats(project.timeSignature);
  const newBeatLength = NEW_BEAT_BARS * beatsPerBar;
  const newBeat = (id: string, startBeat: number): MidiClip => ({
    id,
    trackId: track?.id ?? "",
    name: "Beat",
    startBeat,
    durationBeats: newBeatLength,
    notes: [],
    locked: false,
  });

  const startNewBeat = () => {
    if (!track) return;
    const beat = newBeat(
      createClipId(),
      freeBarFrom(track.clips, audioEngine.getCurrentBeat(), newBeatLength, beatsPerBar),
    );
    dispatch({
      type: "COMMIT_PATCHES",
      patches: [
        ...extendProjectPatches(project, beat.startBeat + newBeatLength),
        { type: "addMidiClip", trackId: track.id, clip: beat },
      ],
    });
    dispatch({
      type: "SET_SELECTION",
      selection: { ...project.selection, trackIds: [track.id], clipIds: [beat.id], noteIds: [] },
    });
  };

  return {
    project,
    dispatch,
    track,
    kit: drumKitOfTrack(track),
    clip,
    // Without a clip, an empty beat shows behind the button that makes one.
    shownClip: clip ?? newBeat("new-beat", 0),
    isPreview,
    isLocked,
    isEditable: clip !== null && !isPreview && !isLocked,
    beatsPerBar,
    startNewBeat,
  };
}
