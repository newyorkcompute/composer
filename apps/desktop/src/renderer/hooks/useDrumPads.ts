import { useEffect, useMemo, useState } from "react";
import type { MidiTrack, Project } from "@composer/song";
import { findSelectedMidiClip } from "@/hooks/usePianoRollClipContext";
import type { useDetailPanel } from "@/hooks/useDetailPanel";
import { audioEngine } from "@/lib/audio/audio-engine";
import { drumPads, pitchesHitAt } from "@/lib/editor/drum-pads";
import { drumKitOfTrack } from "@/lib/editor/drum-steps";
import { resolvePianoRollAuditionTrackId } from "@/lib/editor/piano-roll-audition";

type DetailPanelState = Pick<
  ReturnType<typeof useDetailPanel>,
  "collapsed" | "view" | "drumView" | "track"
>;

/** The pads of the track that the letters play. Null when it is not a drum track. */
export function useDrumPads(project: Project, detail: DetailPanelState) {
  const trackId = resolvePianoRollAuditionTrackId(project, null);
  const track = project.tracks.find(({ id }) => id === trackId);
  const drums = useMemo(() => {
    const kit = drumKitOfTrack(track);
    return track?.kind === "midi" && kit ? { track, kit, pads: drumPads(track, kit) } : null;
  }, [track]);
  const showsSteps =
    drums !== null &&
    !detail.collapsed &&
    detail.view === "clip" &&
    detail.drumView === "steps" &&
    detail.track?.id === drums.track.id;
  return {
    drums,
    /** Whether the track's step sequencer is open, which has room for the pads. */
    showsSteps,
    stepClipId: showsSteps ? (findSelectedMidiClip(project)?.clip.id ?? null) : null,
  };
}

/** The pitches that the song is hitting on a track right now. */
export function usePlayedPitches(track: MidiTrack): ReadonlySet<number> {
  const [played, setPlayed] = useState<ReadonlySet<number>>(new Set());
  useEffect(
    () =>
      audioEngine.subscribe(({ state, currentBeat }) => {
        const next = state === "playing" ? [...new Set(pitchesHitAt(track, currentBeat))] : [];
        setPlayed((current) => {
          const isSame = next.length === current.size && next.every((pitch) => current.has(pitch));
          return isSame ? current : new Set(next);
        });
      }),
    [track],
  );
  return played;
}
