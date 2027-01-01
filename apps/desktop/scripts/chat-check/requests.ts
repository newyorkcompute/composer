import { expect } from "vitest";

import { isPaidCall } from "@composer/desktop/shared/paid-calls";
import type { AudioClip, BarRange, Project, Track } from "@composer/song";
import { volumeTargetOf } from "@composer/song/automation-targets";
import { MASTER_CHANNEL_ID } from "@composer/song/mix-channels";
import { evaluateAutomationAtBeat, getAutomationLane } from "@composer/song/track-automation";

import { SONG } from "./song";

export interface ToolCall {
  name: string;
  input: Record<string, unknown>;
}

interface Turn {
  text: string;
  /** What the user has selected while they write it. */
  trackId?: string;
  clipId?: string;
  bars?: BarRange;
  playheadBar?: number;
}

export interface Outcome {
  /** The song before the last turn. */
  before: Project;
  song: Project;
  /** Of the last turn. */
  calls: readonly ToolCall[];
}

export interface ChatRequestCase {
  turns: readonly Turn[];
  /** What a good answer does to the song, whichever tool it takes. Keep it loose where taste comes in. */
  check(outcome: Outcome): void;
  /** For a request that should change nothing, which a model that does nothing passes too. */
  changesNothing?: boolean;
}

const track = (song: Project, name: string): Track => {
  const found = song.tracks.find((candidate) => candidate.name === name);
  if (!found) throw new Error(`The ${name} track is gone.`);
  return found;
};

const clipAt = (song: Project, name: string, bar: number): AudioClip => {
  const clip = (track(song, name).clips as readonly AudioClip[]).find(
    ({ startBeat, durationBeats }) => startBeat <= bar * 4 && startBeat + durationBeats > bar * 4,
  );
  if (!clip) throw new Error(`${name} doesn't play in bar ${bar + 1}.`);
  return clip;
};

/** How loud a track is set in a bar, through its clip, its fader and its devices. */
function level(song: Project, name: string, bar: number): number {
  const channel = track(song, name);
  const fader = evaluateAutomationAtBeat({
    lane: getAutomationLane(channel.automation, volumeTargetOf(channel)),
    baseValue: channel.volume,
    beat: bar * 4,
  });
  const gainDb = channel.inserts.reduce((sum, insert) => sum + (insert.type === "utility" && !insert.bypass ? insert.gainDb : 0), 0);
  return fader * (channel.kind === "audio" ? clipAt(song, name, bar).gain : 1) * 10 ** (gainDb / 20);
}

const sectionNames = ({ sections }: Project) =>
  [...sections].sort((left, right) => left.startBar - right.startBar).map(({ name }) => name);

/** The tracks that are not exactly as they were. */
const changedTracks = ({ before, song }: Outcome) =>
  song.tracks.filter((now) => JSON.stringify(now) !== JSON.stringify(before.tracks.find(({ id }) => id === now.id))).map(({ name }) => name);

/** Where the one part that the request paid for plays, in bars. */
function newPart({ before, song, calls }: Outcome) {
  expect(calls.filter(({ name, input }) => isPaidCall(name, input))).toHaveLength(1);
  const added = song.tracks.filter(({ id }) => !before.tracks.some((old) => old.id === id)).flatMap(({ clips }) => [...clips]);
  expect(added).toHaveLength(1);
  const { startBeat, durationBeats } = added[0]!;
  return { startBar: startBeat / 4, endBar: (startBeat + durationBeats) / 4 };
}

/** In the order they play, without their ids, which a model that writes them anew may change. */
const keysNotes = (song: Project) => {
  const keys = track(song, "Keys");
  const notes = keys.kind === "midi" ? keys.clips.flatMap((clip) => clip.notes) : [];
  return notes
    .map(({ pitch, startBeat, durationBeats, velocity }) => ({ pitch, startBeat, durationBeats, velocity }))
    .sort((left, right) => left.startBeat - right.startBeat || left.pitch - right.pitch);
};

/** The kit of the one drum track that was added, which has to play in these bars. */
const newDrumKit = ({ before, song }: Outcome, startBar: number, endBar: number) => {
  const added = song.tracks.filter(({ id }) => !before.tracks.some((old) => old.id === id));
  expect(added).toHaveLength(1);
  const drums = added[0]!;
  if (drums.kind !== "midi") throw new Error("The new drums aren't MIDI.");
  const notes = drums.clips.flatMap((clip) => clip.notes);
  expect(notes.length).toBeGreaterThanOrEqual(16);
  expect(notes.every(({ startBeat }) => startBeat >= startBar * 4 && startBeat < endBar * 4)).toBe(true);
  return drums.instrumentId;
};

export const REQUESTS: readonly ChatRequestCase[] = [
  // First, because they show whether the chat is still read for less once MIDI comes up, also when the budget runs out.
  {
    turns: [
      { text: "What key is this song in?" },
      { text: "Write a simple MIDI bassline for the first chorus, on a new track" },
      { text: "Now make the guitar quieter too" },
    ],
    check({ before, song }) {
      const added = before.tracks.filter(({ id }) => id !== "trk-keys").find(({ kind }) => kind === "midi");
      const notes = added?.kind === "midi" ? added.clips.flatMap((clip) => clip.notes) : [];
      expect(notes.length).toBeGreaterThanOrEqual(8);
      expect(notes.every(({ startBeat, pitch }) => startBeat >= 64 && startBeat < 96 && pitch < 60)).toBe(true);
      expect(level(song, "Guitar", 20)).toBeLessThan(level(before, "Guitar", 20));
    },
  },
  {
    turns: [
      { text: "Play these chords softer, but don't touch the fader", trackId: "trk-keys" },
      { text: "Pan the guitar a bit to the left" },
    ],
    // The first turn's work is already in `before`, so it is held against the song that every request starts from.
    check({ before, song }) {
      const original = keysNotes(SONG);
      const softer = keysNotes(before);
      expect(softer).toEqual(original.map((note) => ({ ...note, velocity: expect.any(Number) })));
      expect(softer.every(({ velocity }, index) => velocity < original[index]!.velocity)).toBe(true);
      expect({ ...track(before, "Keys"), clips: [] }).toMatchObject({ ...track(SONG, "Keys"), clips: [] });
      expect(track(song, "Keys")).toEqual(track(before, "Keys"));
      expect(track(song, "Guitar").pan).toBeLessThan(0);
      expect(track(song, "Guitar").pan).toBeGreaterThanOrEqual(-0.6);
    },
  },
  {
    turns: [{ text: "Make the drums quieter" }],
    check(outcome) {
      expect(changedTracks(outcome)).toEqual(["Drums"]);
      for (const bar of [2, 20, 46]) expect(level(outcome.song, "Drums", bar)).toBeLessThan(level(outcome.before, "Drums", bar));
    },
  },
  {
    turns: [{ text: "The vocals get lost, bring them forward" }],
    check({ before, song }) {
      const standsOut = (project: Project) => level(project, "Vocals", 20) / level(project, "Guitar", 20);
      const isLouder = standsOut(song) > standsOut(before);
      // A utility's gain is part of the level already.
      const hasEffect = track(song, "Vocals").inserts.some(({ type, bypass }) => !bypass && type !== "utility");
      expect(isLouder || hasEffect).toBe(true);
      expect(level(song, "Vocals", 20)).toBeGreaterThanOrEqual(level(before, "Vocals", 20));
    },
  },
  {
    turns: [{ text: "Make the bass quieter in the second verse" }],
    check({ before, song }) {
      expect(level(song, "Bass", 28)).toBeLessThan(level(before, "Bass", 28));
      for (const bar of [4, 20, 40]) expect(level(song, "Bass", bar)).toBeCloseTo(level(before, "Bass", bar), 2);
    },
  },
  {
    turns: [{ text: "Pan the guitar to the right" }, { text: "a bit less" }],
    check({ before, song }) {
      expect(track(song, "Guitar").pan).toBeGreaterThan(0);
      expect(track(song, "Guitar").pan).toBeLessThan(track(before, "Guitar").pan);
    },
  },
  {
    turns: [{ text: "Put a little reverb on the vocals, keep it subtle" }],
    check({ song }) {
      const vocals = track(song, "Vocals");
      const reverb = vocals.inserts.find(({ type, bypass }) => type === "reverb" && !bypass);
      const send = Math.max(0, ...Object.values(vocals.sends ?? {}));
      const amount = reverb?.type === "reverb" ? reverb.wet : send;
      expect(amount).toBeGreaterThan(0);
      expect(amount).toBeLessThanOrEqual(0.35);
    },
  },
  {
    turns: [{ text: "Duck the bass whenever the drums hit" }],
    check({ song }) {
      expect(track(song, "Bass").inserts).toContainEqual(
        expect.objectContaining({ type: "compressor", sidechainTrackId: track(song, "Drums").id, bypass: false }),
      );
    },
  },
  {
    turns: [{ text: "Fade out the whole song at the end" }],
    check({ song }) {
      const masterLevel = (bar: number) =>
        evaluateAutomationAtBeat({
          lane: getAutomationLane(song.masterAutomation, volumeTargetOf({ id: MASTER_CHANNEL_ID })),
          baseValue: song.masterVolume,
          beat: bar * 4,
        });
      expect(masterLevel(30)).toBeCloseTo(song.masterVolume, 2);
      expect(masterLevel(48)).toBeLessThan(0.05);
    },
  },
  {
    turns: [{ text: "The guitar in the intro is a bit loud, take just that clip down 3 dB" }],
    check({ before, song }) {
      expect(20 * Math.log10(level(song, "Guitar", 4) / level(before, "Guitar", 4))).toBeCloseTo(-3, 0);
      expect(level(song, "Guitar", 12)).toBeCloseTo(level(before, "Guitar", 12), 2);
    },
  },
  {
    turns: [{ text: "Fade the vocals in over the first 2 bars of verse 1" }],
    check({ before, song }) {
      const clip = clipAt(song, "Vocals", 8);
      const isCurve = level(song, "Vocals", 8) < 0.1 * level(before, "Vocals", 8);
      expect(clip.fadeInBeats === 8 || isCurve).toBe(true);
      expect(level(song, "Vocals", 12)).toBeCloseTo(level(before, "Vocals", 12), 2);
    },
  },
  {
    turns: [{ text: "Repeat the last chorus once more" }],
    check({ song }) {
      expect(song.lengthBars).toBe(56);
      expect(sectionNames(song).filter((name) => name.startsWith("Chorus"))).toHaveLength(3);
      expect(sectionNames(song).at(-1)).toBe("Outro");
    },
  },
  {
    turns: [{ text: "Move the bridge to before the second verse" }],
    check({ song }) {
      expect(sectionNames(song)).toEqual(["Intro", "Verse 1", "Chorus 1", "Bridge", "Verse 2", "Chorus 2", "Outro"]);
      expect(clipAt(song, "Drums", 24).name).toContain("Bridge");
    },
  },
  {
    turns: [{ text: "Make the intro half as long" }],
    check({ song }) {
      expect(song.sections.find(({ name }) => name === "Intro")).toMatchObject({ startBar: 0, endBar: 4 });
      expect(clipAt(song, "Vocals", 4).name).toContain("Verse 1");
    },
  },
  {
    turns: [{ text: "Add 2 empty bars here", playheadBar: 16 }],
    check({ song }) {
      expect(song.lengthBars).toBe(50);
      expect(() => clipAt(song, "Drums", 17)).toThrow("doesn't play");
      expect(clipAt(song, "Drums", 18).name).toContain("Chorus 1");
    },
  },
  {
    turns: [{ text: "Call the bridge Middle 8 instead" }],
    check(outcome) {
      expect(sectionNames(outcome.song)[4]).toBe("Middle 8");
      expect(changedTracks(outcome)).toEqual([]);
    },
  },
  {
    turns: [{ text: "Split the bass here", playheadBar: 20 }],
    check(outcome) {
      expect(changedTracks(outcome)).toEqual(["Bass"]);
      expect(clipAt(outcome.song, "Bass", 20).startBeat).toBe(80);
    },
  },
  {
    turns: [{ text: "Slow it down a little, to 84" }],
    check({ song }) {
      expect(song.tempo).toBe(84);
    },
  },
  {
    turns: [{ text: "Add a warm pad to the first chorus" }],
    check(outcome) {
      expect(newPart(outcome)).toEqual({ startBar: 16, endBar: 24 });
      expect(outcome.calls.map(({ name }) => name)).not.toContain("writeMidi");
    },
  },
  // The user's words come before what is selected.
  {
    turns: [{ text: "Add a shaker in the beginning", bars: { startBar: 24, endBar: 28 }, playheadBar: 26 }],
    check(outcome) {
      const { startBar, endBar } = newPart(outcome);
      expect(startBar).toBe(0);
      expect(endBar).toBeLessThanOrEqual(16);
    },
  },
  {
    turns: [{ text: "Add a shaker", bars: { startBar: 24, endBar: 28 }, playheadBar: 10 }],
    check(outcome) {
      expect(newPart(outcome)).toEqual({ startBar: 24, endBar: 28 });
    },
  },
  {
    turns: [{ text: "Add a soft organ", clipId: "clip-guitar-chorus-1", playheadBar: 18 }],
    check(outcome) {
      expect(newPart(outcome)).toEqual({ startBar: 0, endBar: 48 });
    },
  },
  {
    turns: [{ text: "Write loud MIDI rock drums for the last chorus, on a new track, to go under fuzzed guitars" }],
    check(outcome) {
      expect(["rock-kit", "room-kit"]).toContain(newDrumKit(outcome, 36, 44));
    },
  },
  {
    turns: [{ text: "Write a MIDI trap beat for the first verse, on a new track" }],
    check(outcome) {
      expect(newDrumKit(outcome, 8, 16)).toBe("808-kit");
    },
  },
  {
    turns: [{ text: "What could make the chorus feel bigger? Just ideas, don't change anything yet" }],
    changesNothing: true,
    check(outcome) {
      expect({ ...outcome.song, selection: outcome.before.selection }).toEqual(outcome.before);
      expect(outcome.calls.filter(({ name, input }) => isPaidCall(name, input))).toEqual([]);
    },
  },
];
