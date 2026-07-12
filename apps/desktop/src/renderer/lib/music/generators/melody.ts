import { withMelodyDirectionDefaults } from "@/lib/agent/melody-direction";
import type { MelodyDirection } from "@/lib/agent/schema";
import {
  barRangeToBeatRange,
  createClipId,
  createNoteId,
  notesInBeatRange,
  type BarRange,
  type MidiClip,
  type MidiNote,
  type Project,
} from "@/lib/project";
import { nearestScalePitch, scaleDegreeToMidi } from "../scale";
import { createRng, hashSeed } from "../seed";
import { assertValidNotes, clampPitch, clampVelocity } from "../validation";

export interface MelodyGeneratorContext {
  project: Project;
  trackId: string;
  barRange: BarRange;
  seed?: number;
  sourceNotes: readonly MidiNote[];
  preserveNotes?: readonly MidiNote[];
  referenceNotes?: readonly MidiNote[];
  accompanimentBassNotes?: readonly MidiNote[];
  accompanimentChordNotes?: readonly MidiNote[];
  melodyDirection?: MelodyDirection;
}

const REGISTER_CENTER: Record<MelodyDirection["register"], number> = {
  low: 60,
  mid: 69,
  high: 76,
};

const DENSITY_NOTES_PER_BAR: Record<MelodyDirection["density"], number> = {
  sparse: 2,
  medium: 3,
  dense: 5,
};

const MAX_LEAP = 7;
const MIN_LEAD_PITCH = 57;
const MAX_LEAD_PITCH = 84;

function beatContext(ctx: MelodyGeneratorContext) {
  const range = ctx.barRange ?? ctx.project.selection.barRange ?? { startBar: 0, endBar: 4 };
  const { startBeat, endBeat } = barRangeToBeatRange(
    range.startBar,
    range.endBar,
    ctx.project.timeSignature,
  );
  const seed = ctx.seed ?? hashSeed("melody", ctx.project.id, range.startBar, range.endBar);
  return { startBeat, endBeat, seed, range };
}

export function inferMelodyMotion(source: readonly MidiNote[]): number {
  if (source.length < 2) return 1;
  const sorted = [...source].sort((a, b) => a.startBeat - b.startBeat);
  const intervals: number[] = [];
  for (let i = 1; i < sorted.length; i++) {
    intervals.push(sorted[i].pitch - sorted[i - 1].pitch);
  }
  const avg = intervals.reduce((a, b) => a + b, 0) / intervals.length;
  if (avg > 1.5) return 2;
  if (avg < -1.5) return -2;
  return avg >= 0 ? 1 : -1;
}

function averagePitch(notes: readonly MidiNote[]): number | null {
  if (notes.length === 0) return null;
  return notes.reduce((sum, n) => sum + n.pitch, 0) / notes.length;
}

function registerCenter(
  direction: MelodyDirection,
  referenceNotes: readonly MidiNote[],
): number {
  const refAvg = averagePitch(referenceNotes);
  if (refAvg !== null) {
    return clampPitch(Math.round((refAvg + REGISTER_CENTER[direction.register]) / 2));
  }
  return clampPitch(REGISTER_CENTER[direction.register]);
}

function constrainLeap(from: number, to: number, maxLeap = MAX_LEAP): number {
  const delta = to - from;
  if (Math.abs(delta) <= maxLeap) return to;
  return from + Math.sign(delta) * maxLeap;
}

function clampLeadRegister(pitch: number): number {
  return clampPitch(Math.min(MAX_LEAD_PITCH, Math.max(MIN_LEAD_PITCH, pitch)));
}

function pitchClasses(notes: readonly MidiNote[]): number[] {
  const pcs = new Set<number>();
  for (const note of notes) {
    pcs.add(((note.pitch % 12) + 12) % 12);
  }
  return [...pcs];
}

function chordPitchClassesForBar(
  barIndex: number,
  chordNotes: readonly MidiNote[],
  bassNotes: readonly MidiNote[],
  relationship: MelodyDirection["relationship"],
  beatsPerBar: number,
  rangeStart: number,
  key: Project["key"],
  scale: Project["scale"],
): number[] {
  const barStart = rangeStart + barIndex * beatsPerBar;
  const barEnd = barStart + beatsPerBar;
  const inBarChords = chordNotes.filter(
    (n) => n.startBeat < barEnd && n.startBeat + n.durationBeats > barStart,
  );
  if (inBarChords.length > 0) {
    return pitchClasses(inBarChords);
  }
  const inBarBass = bassNotes.filter(
    (n) => n.startBeat < barEnd && n.startBeat + n.durationBeats > barStart,
  );
  if (inBarBass.length > 0) {
    const roots = pitchClasses(inBarBass);
    if (relationship === "complementBass") {
      const complementary = new Set<number>();
      for (const root of roots) {
        for (const interval of [3, 7]) {
          const pitch = nearestScalePitch(60 + root + interval, key, scale);
          complementary.add(((pitch % 12) + 12) % 12);
        }
      }
      return [...complementary];
    }
    return roots;
  }
  const degree = barIndex % 7;
  const root = scaleDegreeToMidi(key, scale, degree, 4);
  return [((root % 12) + 12) % 12];
}

function pickPitchNearPc(
  center: number,
  pc: number,
  key: Project["key"],
  scale: Project["scale"],
  rng: () => number,
): number {
  const candidates: number[] = [];
  for (let octave = 3; octave <= 6; octave++) {
    for (let delta = -1; delta <= 1; delta++) {
      const pitch = octave * 12 + pc + delta * 12;
      if (pitch >= MIN_LEAD_PITCH - 6 && pitch <= MAX_LEAD_PITCH + 6) {
        candidates.push(clampLeadRegister(nearestScalePitch(pitch, key, scale)));
      }
    }
  }
  if (candidates.length === 0) {
    return clampLeadRegister(nearestScalePitch(center, key, scale));
  }
  candidates.sort(
    (a, b) => Math.abs(a - center) - Math.abs(b - center) || a - b,
  );
  const pick = candidates[Math.floor(rng() * Math.min(3, candidates.length))];
  return pick;
}

function contourOffset(
  contour: MelodyDirection["contour"],
  phraseProgress: number,
  rng: () => number,
): number {
  switch (contour) {
    case "arch":
      return Math.round(4 * Math.sin(phraseProgress * Math.PI));
    case "wave":
      return Math.round(3 * Math.sin(phraseProgress * Math.PI * 2));
    case "descending":
      return -Math.round(phraseProgress * 5);
    case "ascending":
      return Math.round(phraseProgress * 5);
    case "mixed":
    default:
      return rng() > 0.5 ? 2 : -2;
  }
}

function bassOnsetsInRange(bassNotes: readonly MidiNote[], startBeat: number, endBeat: number): number[] {
  return bassNotes
    .filter((n) => n.startBeat >= startBeat && n.startBeat < endBeat)
    .map((n) => n.startBeat)
    .sort((a, b) => a - b);
}

function pickOnset(
  cursor: number,
  bassOnsets: readonly number[],
  direction: MelodyDirection,
  rng: () => number,
  beatsPerBar: number,
): number {
  if (direction.relationship === "independent" || bassOnsets.length === 0) {
    const grid = direction.rhythmicFeel === "syncopated" ? 0.5 : 1;
    const offset = direction.rhythmicFeel === "syncopated" && rng() > 0.5 ? grid * 0.5 : 0;
    return cursor + offset;
  }

  const windowEnd = cursor + beatsPerBar / DENSITY_NOTES_PER_BAR[direction.density];
  const candidates = bassOnsets.filter((b) => b >= cursor - 0.01 && b < windowEnd + 0.01);
  if (candidates.length === 0) {
    return cursor;
  }

  if (direction.relationship === "followBass") {
    const target = candidates[0];
    return target;
  }

  // complementBass: offset from bass by half-beat or beat
  const target = candidates[0];
  const offset = direction.rhythmicFeel === "syncopated" ? 0.5 : 1;
  const complemented = target + (rng() > 0.5 ? offset : -offset * 0.5);
  return complemented >= cursor ? complemented : cursor;
}

function shouldRest(
  rng: () => number,
  direction: MelodyDirection,
  notesInBar: number,
  targetPerBar: number,
): boolean {
  if (notesInBar >= targetPerBar) return true;
  const restChance =
    direction.density === "sparse" ? 0.45 : direction.density === "medium" ? 0.25 : 0.1;
  return rng() < restChance;
}

function pickDuration(direction: MelodyDirection, rng: () => number): number {
  const options =
    direction.rhythmicFeel === "syncopated"
      ? [0.5, 0.75, 1, 1.5]
      : [0.5, 1, 1.5, 2];
  const idx = Math.floor(rng() * options.length);
  return options[idx];
}

function generateAccompanimentMelody(
  ctx: MelodyGeneratorContext,
  startBeat: number,
  endBeat: number,
  seed: number,
  preserved: readonly MidiNote[],
): MidiNote[] {
  const direction = withMelodyDirectionDefaults(ctx.melodyDirection);
  const { key, scale, timeSignature } = ctx.project;
  const rng = createRng(seed);
  const beatsPerBar = timeSignature.beatsPerBar;
  const barCount = Math.max(1, Math.round((endBeat - startBeat) / beatsPerBar));
  const bassNotes = ctx.accompanimentBassNotes ?? [];
  const chordNotes = ctx.accompanimentChordNotes ?? [];
  const reference = ctx.referenceNotes ?? ctx.sourceNotes;
  const center = registerCenter(direction, reference);

  const notes: MidiNote[] = [...preserved];
  const usedStarts = new Set(preserved.map((n) => n.startBeat));
  const motif: { pitch: number; duration: number; restAfter: number }[] = [];
  let lastPitch = center;
  let notesAdded = 0;
  const maxNotes = Math.min(128, barCount * DENSITY_NOTES_PER_BAR[direction.density] + barCount);

  for (let bar = 0; bar < barCount && notesAdded < maxNotes; bar++) {
    const barStart = startBeat + bar * beatsPerBar;
    const barEnd = Math.min(barStart + beatsPerBar, endBeat);
    const bassOnsets = bassOnsetsInRange(bassNotes, barStart, barEnd);
    const pcs = chordPitchClassesForBar(
      bar,
      chordNotes,
      bassNotes,
      direction.relationship,
      beatsPerBar,
      startBeat,
      key,
      scale,
    );
    const targetPerBar = DENSITY_NOTES_PER_BAR[direction.density];
    let notesInBar = 0;
    let cursor = barStart;

    const phraseProgress = (bar % 4) / 3;
    const degreeShift = contourOffset(direction.contour, phraseProgress, rng);

    while (cursor < barEnd - 0.24 && notesInBar < targetPerBar && notesAdded < maxNotes) {
      if (shouldRest(rng, direction, notesInBar, targetPerBar)) {
        cursor += direction.rhythmicFeel === "syncopated" ? 0.5 : 1;
        continue;
      }

      const onset = pickOnset(cursor, bassOnsets, direction, rng, beatsPerBar);
      if (onset >= barEnd - 0.1 || usedStarts.has(onset)) {
        cursor += 0.5;
        continue;
      }

      const motifIndex =
        bar % 2 === 1 && motif.length > 0
          ? notesInBar % motif.length
          : -1;
      let pitch: number;
      let duration: number;

      if (motifIndex >= 0 && rng() > 0.35) {
        const m = motif[motifIndex % motif.length];
        pitch = clampLeadRegister(
          nearestScalePitch(lastPitch + (m.pitch - lastPitch) + (rng() > 0.7 ? 2 : 0), key, scale),
        );
        duration = m.duration;
      } else {
        const pc = pcs[Math.floor(rng() * pcs.length)] ?? ((center % 12) + 12) % 12;
        const target = center + degreeShift;
        pitch = pickPitchNearPc(target, pc, key, scale, rng);
        pitch = constrainLeap(lastPitch, pitch);
        pitch = clampLeadRegister(nearestScalePitch(pitch, key, scale));
        duration = pickDuration(direction, rng);
        if (motif.length < 4) {
          motif.push({ pitch, duration, restAfter: 0 });
        }
      }

      const velocity = clampVelocity(88 + Math.floor(rng() * 18));
      notes.push({
        id: createNoteId(`mel-${onset}`),
        pitch,
        startBeat: onset,
        durationBeats: Math.min(duration, barEnd - onset),
        velocity,
      });
      usedStarts.add(onset);
      lastPitch = pitch;
      notesInBar++;
      notesAdded++;
      cursor = onset + duration;
    }

    if (bar % 4 === 3 && notes.length > preserved.length) {
      const cadencePc = pcs[0] ?? ((center % 12) + 12) % 12;
      const cadencePitch = clampLeadRegister(
        nearestScalePitch(
          constrainLeap(
            lastPitch,
            pickPitchNearPc(center, cadencePc, key, scale, rng),
          ),
          key,
          scale,
        ),
      );
      const cadenceStart = Math.min(barEnd - 1, endBeat - 1);
      if (!usedStarts.has(cadenceStart) && cadenceStart >= barStart) {
        notes.push({
          id: createNoteId(`mel-cad-${bar}`),
          pitch: cadencePitch,
          startBeat: cadenceStart,
          durationBeats: Math.min(1, endBeat - cadenceStart),
          velocity: clampVelocity(82),
        });
        usedStarts.add(cadenceStart);
        lastPitch = cadencePitch;
        notesAdded++;
      }
    }
  }

  return notes.sort((a, b) => a.startBeat - b.startBeat || a.pitch - b.pitch);
}

export function generateMelodyContinuationClip(ctx: MelodyGeneratorContext): MidiClip {
  const { startBeat, endBeat, seed, range } = beatContext(ctx);
  const { key, scale } = ctx.project;
  const rng = createRng(seed);
  const sourceInRange = notesInBeatRange(ctx.sourceNotes, startBeat, endBeat);
  const preserved =
    ctx.preserveNotes?.filter((n) => n.startBeat >= startBeat && n.startBeat < endBeat) ?? [];

  const anchor =
    sourceInRange.length > 0
      ? [...sourceInRange].sort((a, b) => b.startBeat - a.startBeat)[0]
      : null;

  let notes: MidiNote[];

  if (anchor) {
    const motion = inferMelodyMotion(sourceInRange);
    notes = [...preserved];
    let cursor = anchor.startBeat + anchor.durationBeats;
    let degree = 4;
    let pitch = anchor.pitch;
    const usedStarts = new Set(notes.map((n) => n.startBeat));

    while (cursor < endBeat - 0.25) {
      if (usedStarts.has(cursor)) {
        cursor += 0.5;
        continue;
      }
      const step = motion > 0 ? Math.abs(motion) : -Math.abs(motion);
      degree += step;
      pitch = clampPitch(scaleDegreeToMidi(key, scale, degree, 5));
      pitch = clampLeadRegister(nearestScalePitch(pitch, key, scale));
      pitch = constrainLeap(
        notes.length > 0 ? notes[notes.length - 1].pitch : anchor.pitch,
        pitch,
      );
      const duration = rng() > 0.7 ? 1 : 0.5;
      const velocity = clampVelocity(anchor.velocity + Math.floor(rng() * 10) - 5);
      notes.push({
        id: createNoteId(`mel-${cursor}`),
        pitch,
        startBeat: cursor,
        durationBeats: duration,
        velocity,
      });
      usedStarts.add(cursor);
      cursor += duration;
    }
  } else {
    notes = generateAccompanimentMelody(ctx, startBeat, endBeat, seed, preserved);
  }

  assertValidNotes(notes);
  return {
    id: createClipId("gen-melody"),
    trackId: ctx.trackId,
    name: `Melody ${range.startBar + 1}-${range.endBar}`,
    startBeat,
    durationBeats: endBeat - startBeat,
    locked: false,
    notes,
  };
}
