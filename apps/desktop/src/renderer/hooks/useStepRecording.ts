import { useCallback, useLayoutEffect, useMemo, useRef } from "react";
import {
  nextRevision,
  type ClipId,
  type MidiClip,
  type MidiTrack,
  type Project,
  type ProjectStore,
  type TrackId,
} from "@composer/song";
import { audioEngine } from "@/lib/audio/audio-engine";
import {
  drumKitOfTrack,
  drumRows,
  editSteps,
  swungStepGrid,
  type ChosenSwing,
  type StepGrid,
} from "@/lib/editor/drum-steps";
import { StepRecorder, type StepHit } from "@/lib/editor/step-recorder";
import { midiKeyboards } from "@/lib/midi/midi-keyboards";
import { useArrangementSession } from "./useArrangementSession";
import { useProjectStore } from "./useProjectStore";

export interface StepRecording {
  /** Call it before playback starts. Does nothing unless the steps of a clip on this track are open. */
  begin: (trackId: TrackId | undefined) => boolean;
  /** Whether a hit here goes on a step, and not in a new clip. */
  covers: (songBeat: number) => boolean;
  /** Returns how many hits it put on steps. */
  end: () => number;
  /** Stop during the count-in, when there is nothing to keep. */
  cancel: () => void;
}

function findDrumClip(
  project: Project,
  clipId: ClipId | null,
): { track: MidiTrack; clip: MidiClip } | null {
  for (const track of project.tracks) {
    if (track.kind !== "midi") continue;
    const clip = track.clips.find(({ id }) => id === clipId);
    if (clip) return { track, clip };
  }
  return null;
}

/** The clip's notes with the hits added, on the rows that the step sequencer shows. */
function withHits(
  { track, clip }: { track: MidiTrack; clip: MidiClip },
  hits: readonly StepHit[],
  grid: StepGrid,
) {
  const kit = drumKitOfTrack(track);
  const rows = kit ? drumRows(track, kit, clip.notes) : [];
  return hits.reduce((notes, { pitch, step, velocity }) => {
    const row = rows.find(({ pitches }) => pitches.includes(pitch)) ?? { pitch, pitches: [pitch] };
    return editSteps(notes, { row: { ...row, pitch }, steps: [step], kind: "draw", velocity }, grid);
  }, clip.notes);
}

/** The recording's latest edit: the song it was made from, and the song that it gave. */
type RecordedEdit = {
  from: Pick<ProjectStore, "contentRevision" | "future">;
  revision: number;
  hits: readonly StepHit[];
};

/**
 * Records drums into the open step sequencer. The beat repeats meanwhile, unless the song
 * already repeats something, so that there is time to add one drum after another.
 */
export function useStepRecording(
  openClipId: ClipId | null,
  chosenSwing: ChosenSwing | null,
): StepRecording {
  const { store, dispatch } = useProjectStore();
  const { cycleEnabled, cycleRange, seek } = useArrangementSession();
  const latest = useRef({ store, openClipId, chosenSwing, cycleEnabled, cycleRange });
  useLayoutEffect(() => {
    latest.current = { store, openClipId, chosenSwing, cycleEnabled, cycleRange };
  });
  const recorderRef = useRef<StepRecorder | null>(null);
  const repeatsBeatRef = useRef(false);

  const begin = useCallback(
    (trackId: TrackId | undefined) => {
      const { openClipId: clipId } = latest.current;
      const found = findDrumClip(latest.current.store.committed, clipId);
      if (!found || found.clip.locked || found.track.id !== trackId) return false;
      const { startBeat, durationBeats } = found.clip;
      const range = { startBeat, endBeat: startBeat + durationBeats };
      if (!latest.current.cycleEnabled) {
        const beat = audioEngine.getCurrentBeat();
        if (beat < range.startBeat || beat >= range.endBeat) seek(range.startBeat);
        repeatsBeatRef.current = true;
        audioEngine.setCycleConfig(true, range);
      }
      // One Undo takes all of a recording away.
      let last: RecordedEdit | null = null;
      const gridOf = (clip: MidiClip) => swungStepGrid(clip, latest.current.chosenSwing);
      recorderRef.current = new StepRecorder({
        getClip: () => findDrumClip(latest.current.store.committed, clipId)?.clip ?? null,
        getGrid: gridOf,
        getTempo: () => latest.current.store.committed.tempo,
        getPosition: (atMs) => audioEngine.getHeardPosition(atMs),
        onHits: (hits) => {
          const from = latest.current.store;
          const current = findDrumClip(from.committed, clipId);
          if (!current) return;
          // The last edit is not in `latest` yet, as with the first of two drums hit together.
          // After an Undo the song is the same one again, but `future` isn't.
          const unseen =
            last?.from.contentRevision === from.contentRevision && last.from.future === from.future
              ? last
              : null;
          const allHits = [...(unseen?.hits ?? []), ...hits];
          const notes = withHits(current, allHits, gridOf(current.clip));
          if (notes.length === current.clip.notes.length) return;
          dispatch({
            type: "COMMIT_PATCHES",
            // Not after an Undo or another edit, which would then share its Undo.
            joinsLastEdit: unseen !== null || last?.revision === from.contentRevision,
            patches: [
              {
                type: "setMidiClipNotes",
                trackId: current.track.id,
                clipId: current.clip.id,
                notes,
              },
            ],
          });
          last = {
            from,
            revision: unseen ? unseen.revision + 1 : nextRevision(from),
            hits: allHits,
          };
        },
      });
      recorderRef.current.start(midiKeyboards);
      return true;
    },
    [dispatch, seek],
  );

  const covers = useCallback((beat: number) => recorderRef.current?.covers(beat) ?? false, []);

  const stopRepeating = useCallback(() => {
    recorderRef.current = null;
    if (repeatsBeatRef.current) {
      repeatsBeatRef.current = false;
      audioEngine.setCycleConfig(latest.current.cycleEnabled, latest.current.cycleRange);
    }
  }, []);
  const end = useCallback(() => {
    const count = recorderRef.current?.finish() ?? 0;
    stopRepeating();
    return count;
  }, [stopRepeating]);
  const cancel = useCallback(() => {
    recorderRef.current?.cancel();
    stopRepeating();
  }, [stopRepeating]);

  return useMemo(() => ({ begin, covers, end, cancel }), [begin, covers, end, cancel]);
}
