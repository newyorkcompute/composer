import { useCallback, useLayoutEffect, useMemo, useRef } from "react";
import type { ClipId, MidiClip, MidiTrack, Project, TrackId } from "@composer/song";
import { audioEngine } from "@/lib/audio/audio-engine";
import {
  drumKitOfTrack,
  drumRows,
  editSteps,
  stepGrid,
  swingOfNotes,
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
function withHits({ track, clip }: { track: MidiTrack; clip: MidiClip }, hits: readonly StepHit[]) {
  const kit = drumKitOfTrack(track);
  const rows = kit ? drumRows(track, kit, clip.notes) : [];
  const straight = stepGrid(clip, 0);
  const grid = { ...straight, swing: swingOfNotes(clip.notes, straight) ?? 0 };
  return hits.reduce((notes, { pitch, step, velocity }) => {
    const row = rows.find(({ pitches }) => pitches.includes(pitch)) ?? { pitch, pitches: [pitch] };
    return editSteps(notes, { row: { ...row, pitch }, steps: [step], kind: "draw", velocity }, grid);
  }, clip.notes);
}

/**
 * Records drums into the open step sequencer. The beat repeats meanwhile, unless the song
 * already repeats something, so that there is time to add one drum after another.
 */
export function useStepRecording(openClipId: ClipId | null): StepRecording {
  const { project, store, dispatch } = useProjectStore();
  const { cycleEnabled, cycleRange, seek } = useArrangementSession();
  const latest = useRef({ project, committed: store.committed, openClipId, cycleEnabled, cycleRange });
  useLayoutEffect(() => {
    latest.current = { project, committed: store.committed, openClipId, cycleEnabled, cycleRange };
  });
  const recorderRef = useRef<StepRecorder | null>(null);
  const repeatsBeatRef = useRef(false);

  const begin = useCallback(
    (trackId: TrackId | undefined) => {
      const { openClipId: clipId } = latest.current;
      const found = findDrumClip(latest.current.committed, clipId);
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
      let hasEdited = false;
      /** Hits that are saved but not yet in `latest`, such as the first of two hit together. */
      let unseen: { clip: MidiClip; hits: readonly StepHit[] } | null = null;
      recorderRef.current = new StepRecorder({
        getClip: () => findDrumClip(latest.current.committed, clipId)?.clip ?? null,
        getTempo: () => latest.current.committed.tempo,
        getPosition: (atMs) => audioEngine.getHeardPosition(atMs),
        onHits: (hits) => {
          const current = findDrumClip(latest.current.committed, clipId);
          if (!current) return;
          const earlier = unseen?.clip === current.clip ? unseen.hits : [];
          unseen = { clip: current.clip, hits: [...earlier, ...hits] };
          const notes = withHits(current, unseen.hits);
          if (notes.length === current.clip.notes.length) return;
          dispatch({
            type: "COMMIT_PATCHES",
            joinsLastEdit: hasEdited,
            patches: [
              {
                type: "setMidiClipNotes",
                trackId: current.track.id,
                clipId: current.clip.id,
                notes,
              },
            ],
          });
          hasEdited = true;
        },
      });
      recorderRef.current.start(midiKeyboards);
      return true;
    },
    [dispatch, seek],
  );

  const covers = useCallback((beat: number) => recorderRef.current?.covers(beat) ?? false, []);

  const end = useCallback(() => {
    const count = recorderRef.current?.finish() ?? 0;
    recorderRef.current = null;
    if (repeatsBeatRef.current) {
      repeatsBeatRef.current = false;
      audioEngine.setCycleConfig(latest.current.cycleEnabled, latest.current.cycleRange);
    }
    return count;
  }, []);

  return useMemo(() => ({ begin, covers, end }), [begin, covers, end]);
}
