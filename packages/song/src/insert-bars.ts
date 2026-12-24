import { splitAudioClipAtBeat, splitMidiClipAtBeat } from "./clip-edit";
import { barBeats } from "./time-signature";
import { evaluateAutomationAtBeat, type TrackAutomationLane } from "./track-automation";
import type {
  AudioClip,
  Bar,
  BarRange,
  Beat,
  MidiClip,
  Project,
  ProjectPatch,
  Section,
  Track,
} from "./types";

const EPSILON = 1e-6;

type InsertBarsPatch = Extract<ProjectPatch, { type: "insertBars" }>;

/** Opens empty bars in the whole song. Everything after them moves later, together. */
export function insertBars(project: Project, patch: InsertBarsPatch): Project {
  const { atBar, bars } = patch;
  const barLength = barBeats(project.timeSignature);
  const atBeat = atBar * barLength;
  const byBeats = bars * barLength;
  let created = 0;
  // The same patch has to give the same song each time it is applied.
  const createId = (kind: string) => `${kind}-${patch.idSeed}-${(created += 1)}`;

  return {
    ...project,
    lengthBars: Math.max(project.lengthBars, atBar) + bars,
    tracks: project.tracks.map((track) => ({
      ...withClipsMoved(track, atBeat, byBeats, createId),
      automation: track.automation.map((lane) =>
        openLane(lane, atBeat, byBeats, () => createId("ap")),
      ),
    })),
    sections: project.sections.flatMap((section) =>
      moveSection(section, patch, () => createId("section")),
    ),
    selection: {
      ...project.selection,
      barRange: project.selection.barRange && moveRange(project.selection.barRange, atBar, bars),
    },
  };
}

/** Names of the locked clips and tracks that inserting bars here would move or cut. */
export function lockedAfterBar(project: Project, atBar: Bar): string[] {
  const atBeat = atBar * barBeats(project.timeSignature);
  return project.tracks.flatMap((track) => {
    const moving = track.clips.filter(
      ({ startBeat, durationBeats }) => startBeat + durationBeats > atBeat + EPSILON,
    );
    if (track.locked) return moving.length > 0 ? [track.name] : [];
    return moving.filter(({ locked }) => locked).map(({ name }) => name);
  });
}

function withClipsMoved(
  track: Track,
  atBeat: Beat,
  byBeats: Beat,
  createId: (kind: string) => string,
): Track {
  const createClipId = () => createId("clip");
  if (track.kind === "midi") {
    const clips = track.clips.flatMap((clip) => {
      if (clip.startBeat >= atBeat - EPSILON) return [moveMidi(clip, byBeats)];
      const split = splitMidiClipAtBeat(clip, atBeat, {
        createClipId,
        createNoteId: () => createId("note"),
      });
      return split ? [split.left, moveMidi(split.right, byBeats)] : [clip];
    });
    return { ...track, clips };
  }
  const moveAudio = (clip: AudioClip) => ({ ...clip, startBeat: clip.startBeat + byBeats });
  const clips = track.clips.flatMap((clip) => {
    if (clip.startBeat >= atBeat - EPSILON) return [moveAudio(clip)];
    const split = splitAudioClipAtBeat(clip, atBeat, createClipId);
    if (!split) return [clip];
    const later = split.trailing ? [split.right, split.trailing] : [split.right];
    return [split.left, ...later.map(moveAudio)];
  });
  return { ...track, clips };
}

function moveMidi(clip: MidiClip, byBeats: Beat): MidiClip {
  return {
    ...clip,
    startBeat: clip.startBeat + byBeats,
    notes: clip.notes.map((note) => ({ ...note, startBeat: note.startBeat + byBeats })),
  };
}

/** Holds the value that a curve has at the cut, so that it sounds the same on both sides. */
function openLane(
  lane: TrackAutomationLane,
  atBeat: Beat,
  byBeats: Beat,
  createId: () => string,
): TrackAutomationLane {
  const before = lane.points.filter(({ beat }) => beat < atBeat - EPSILON);
  const after = lane.points
    .filter(({ beat }) => beat >= atBeat - EPSILON)
    .map((point) => ({ ...point, beat: point.beat + byBeats }));
  if (before.length === 0 || after.length === 0) {
    return { ...lane, points: [...before, ...after] };
  }
  const value = evaluateAutomationAtBeat({
    lane: { ...lane, enabled: true },
    baseValue: 0,
    beat: atBeat,
  });
  const hold = [{ id: createId(), beat: atBeat, value }];
  if (after[0]!.beat > atBeat + byBeats + EPSILON) {
    hold.push({ id: createId(), beat: atBeat + byBeats, value });
  }
  return { ...lane, points: [...before, ...hold, ...after] };
}

function moveSection(
  section: Section,
  { atBar, bars, splitsSection }: InsertBarsPatch,
  createId: () => string,
): Section[] {
  const moved = moveRange(section, atBar, bars);
  const isCut = section.startBar < atBar && section.endBar > atBar;
  if (!isCut || !splitsSection) return [{ ...section, ...moved }];
  return [
    { ...section, endBar: atBar },
    { ...section, id: createId(), startBar: atBar + bars, endBar: moved.endBar },
  ];
}

function moveRange({ startBar, endBar }: BarRange, atBar: Bar, bars: number): BarRange {
  return {
    startBar: startBar >= atBar ? startBar + bars : startBar,
    endBar: endBar > atBar ? endBar + bars : endBar,
  };
}
