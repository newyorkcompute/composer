import { DRUMS, type Drum } from "@composer/listen/detect-drums";
import type { AudioClip, BarRange } from "@composer/song";
import { NOTE_NAMES } from "@composer/song/music-theory";
import {
  clipSampleProfile,
  transposeProfile,
  type ProfileKey,
  type SampleProfile,
} from "@composer/song/sample-profile";
import { audioAnalysisClipContext, playedSourceBeats } from "@/lib/audio/audio-analysis-range";
import { formatBarList, sampleBars, type SampleBar } from "./sample-bars";

export type FitAspect = "chords" | "rhythm";

/** What a music model is told about audio that it does not get to hear. */
export interface FitBrief {
  prompt: string;
  /** The recording's own key, which can differ from the song's. */
  key?: ProfileKey;
  /** The same facts, for the user. Missing where nothing was heard. */
  chords?: { bars: string; unsureBars?: string; leftOutFrom?: number };
  bass?: string;
  rhythm?: string;
}

interface Timeline {
  tempoBpm: number;
  beatsPerBar: number;
  barRange: BarRange;
}

const INTRO =
  "This part is laid over an existing recording, so play it alone, starting in bar 1.";
const NO_CHORD = "no chord";
/** Under this the chat tells the user that a chord may be wrong. */
const SURE = 0.7;
/** A drum belongs to the groove when it plays in this share of the bars. */
const GROOVE_SHARE = 0.5;
const DRUM_WORDS: Record<Drum, string> = { kick: "kick", snare: "snare", hat: "hi-hat" };
const SIXTEENTHS = ["", "the e of ", "the and of ", "the a of "];
/** Keys written with flats. Composer itself names every black key as a sharp. */
const FLAT_KEYS: Record<ProfileKey["scale"], readonly string[]> = {
  major: ["C#", "D#", "F", "G#", "A#"],
  minor: ["C", "D", "D#", "F", "G", "A#"],
};

/**
 * Puts what clips play in some bars into words for a music model, in at most `room`
 * characters. Where several clips play, the first one that has a chord or drums counts.
 */
export function buildFitBrief(
  clips: readonly AudioClip[],
  follow: readonly FitAspect[],
  timeline: Timeline,
  room: number,
): FitBrief {
  const heard = clips.flatMap((clip) => {
    const profile = clipSampleProfile(clip);
    return profile ? [{ clip, profile, bars: barsInRange(profile, clip, timeline) }] : [];
  });
  const lines = room < INTRO.length ? [] : [INTRO];
  const brief: FitBrief = { prompt: "" };
  const spare = () => room - lines.join(" ").length - 1;

  if (follow.includes("rhythm")) {
    const rhythm = describeRhythm(heard.map(({ bars }) => bars), timeline.beatsPerBar);
    const line = `Lock in with the recording's drums, which have the ${rhythm}. Do not play those drums.`;
    if (rhythm && line.length <= spare()) {
      lines.push(line);
      brief.rhythm = rhythm;
    }
  }
  if (follow.includes("chords")) {
    const source = heard.find(({ bars }) => [...bars.values()].some(hasChord)) ?? heard[0];
    const key = source && transposeProfile(source.profile, source.clip.pitchSemitones ?? 0).key;
    if (key) brief.key = key;
    const spell = (name: string) => spellNote(name, key);
    const perBar = barNumbers(timeline.barRange).map((bar) => {
      const played = heard.map(({ bars }) => bars.get(bar)).find((known) => known && hasChord(known));
      return { bar, changes: played?.chords ?? [] };
    });
    if (perBar.some(({ changes }) => changes.some(({ chord }) => chord))) {
      const chart = perBar.map(({ changes }) => describeChords(changes, spell));
      const fitted = fitChart(chart, spare(), (list) => `Follow these chords, one entry per bar: ${list}.`);
      if (fitted) {
        lines.push(fitted.line);
        const told = perBar.slice(0, fitted.count);
        const unsure = told
          .filter(({ changes }) => changes.some(({ chord }) => !chord || chord.confidence < SURE))
          .map(({ bar }) => bar);
        brief.chords = {
          bars: told.map(({ bar }, index) => `${bar}: ${chart[index]}`).join(", "),
          ...(unsure.length > 0 ? { unsureBars: formatBarList(unsure) } : {}),
          ...(fitted.count < chart.length ? { leftOutFrom: perBar[fitted.count]!.bar } : {}),
        };
      }
    } else {
      // A bass line on its own has no chords, but its notes still say what fits.
      const roots = perBar.map(({ bar }) => {
        const note = heard.flatMap(({ bars }) => bars.get(bar)?.bass ?? [])[0];
        return note ? spell(note.name.replace(/-?\d+$/, "")) : "rest";
      });
      const fitted =
        roots.some((root) => root !== "rest") &&
        fitChart(roots, spare(), (list) => `Fit over a bass line that starts each bar on: ${list}.`);
      if (fitted) {
        lines.push(fitted.line);
        brief.bass = roots.slice(0, fitted.count).join(", ");
      }
    }
  }
  return { ...brief, prompt: lines.join(" ") };
}

/** Every pass of a loop, where `sampleBars` follows only the first. */
function barsInRange(
  profile: SampleProfile,
  clip: AudioClip,
  { tempoBpm, beatsPerBar, barRange }: Timeline,
): Map<number, SampleBar> {
  const bars = new Map<number, SampleBar>();
  const passBeats = playedSourceBeats(audioAnalysisClipContext(clip));
  const from = Math.max(clip.startBeat, barRange.startBar * beatsPerBar);
  const to = Math.min(clip.startBeat + clip.durationBeats, barRange.endBar * beatsPerBar);
  const firstPass = Math.floor((from - clip.startBeat) / passBeats);
  for (let pass = firstPass; clip.startBeat + pass * passBeats < to; pass += 1) {
    const played = {
      ...clip,
      startBeat: clip.startBeat + pass * passBeats,
      durationBeats: passBeats,
    };
    for (const bar of sampleBars(profile, played, { tempoBpm, beatsPerBar })) {
      const startBeat = (bar.bar - 1) * beatsPerBar;
      if (bar.bar <= barRange.startBar || startBeat >= to) continue;
      bars.set(bar.bar, joinBars(bars.get(bar.bar), bar));
    }
  }
  return bars;
}

/** One pass of a loop can end in the bar where the next one starts. */
function joinBars(first: SampleBar | undefined, next: SampleBar): SampleBar {
  if (!first) return next;
  const drums: SampleBar["drums"] = { ...first.drums };
  for (const drum of DRUMS) {
    const added = next.drums[drum];
    const known = drums[drum];
    if (!added) continue;
    drums[drum] = known
      ? [...known].map((step, index) => (added[index] === "x" ? "x" : step)).join("")
      : added;
  }
  return {
    bar: first.bar,
    chords: [...first.chords, ...next.chords],
    bass: [...first.bass, ...next.bass],
    drums,
  };
}

const hasChord = ({ chords }: SampleBar) => chords.some(({ chord }) => chord);

const barNumbers = ({ startBar, endBar }: BarRange) =>
  Array.from({ length: Math.max(0, endBar - startBar) }, (_, index) => startBar + index + 1);

/** "Gm", or "Gm then Eb on beat 3". */
function describeChords(changes: SampleBar["chords"], spell: (name: string) => string): string {
  const named = changes.flatMap(({ beat, chord }) => (chord ? [{ beat, name: spell(chord.name) }] : []));
  const different = named.filter(({ name }, index) => name !== named[index - 1]?.name);
  if (different.length === 0) return NO_CHORD;
  return different
    .map(({ beat, name }, index) => (index === 0 ? name : `${name} on beat ${beat}`))
    .join(" then ");
}

/** As many bars as there is room for. A progression that repeats is written once. */
function fitChart(
  entries: readonly string[],
  room: number,
  write: (list: string) => string,
): { line: string; count: number } | null {
  const cycle = entries.findIndex(
    (_, length) =>
      length > 0 &&
      length <= entries.length / 2 &&
      entries.every((entry, index) => entry === entries[index % length]),
  );
  const once = cycle > 0 ? entries.slice(0, cycle) : entries;
  for (let count = once.length; count > 0; count -= 1) {
    const isWhole = count === once.length;
    const list = write(once.slice(0, count).join(", "));
    const line = isWhole ? `${list} Then repeat from the first bar.` : list;
    if (line.length > room) continue;
    return { line, count: isWhole ? entries.length : count };
  }
  return null;
}

/** "kick on 1 and the and of 3, snare on 2 and 4", from what most bars have in common. */
function describeRhythm(
  sources: readonly ReadonlyMap<number, SampleBar>[],
  beatsPerBar: number,
): string | undefined {
  const bars = sources
    .map((source) => [...source.values()].filter(({ drums }) => DRUMS.some((drum) => drums[drum])))
    .find((played) => played.length > 0);
  if (!bars) return undefined;
  const parts = DRUMS.flatMap((drum) => {
    const steps = Array.from({ length: Math.round(beatsPerBar * 4) }, (_, step) => step).filter(
      (step) =>
        bars.filter(({ drums }) => drums[drum]?.[step] === "x").length >= bars.length * GROOVE_SHARE,
    );
    return steps.length > 0 ? [`${DRUM_WORDS[drum]} ${describeSteps(steps, beatsPerBar)}`] : [];
  });
  return parts.length > 0 ? joinWords(parts) : undefined;
}

function describeSteps(steps: readonly number[], beatsPerBar: number): string {
  const evenly = ([[1, "sixteenths"], [2, "eighths"], [4, "quarters"]] as const).find(
    ([gap]) =>
      steps.length === Math.ceil((beatsPerBar * 4) / gap) && steps.every((step) => step % gap === 0),
  );
  if (evenly) return `in steady ${evenly[1]}`;
  return `on ${joinWords(steps.map((step) => `${SIXTEENTHS[step % 4]}${Math.floor(step / 4) + 1}`))}`;
}

function joinWords(words: readonly string[]): string {
  return words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
}

/** "D#m" is Ebm to a musician in a flat key, and music models learned from musicians. */
function spellNote(name: string, key: ProfileKey | undefined): string {
  if (!key || !FLAT_KEYS[key.scale].includes(key.root)) return name;
  return name.replace(/^[A-G]#/, (sharp) => {
    const index = NOTE_NAMES.findIndex((note) => note === sharp);
    return `${NOTE_NAMES[(index + 1) % NOTE_NAMES.length]}b`;
  });
}
