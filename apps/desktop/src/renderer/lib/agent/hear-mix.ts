import { findMixChannel } from "@/lib/agent/mix-channel";
import { audioEngine } from "@/lib/audio/audio-engine";
import { LIMITER_CEILING } from "@/lib/audio/lookahead-limiter";
import { measureMomentsInWorker } from "@/lib/audio/measure-moments";
import { hasMixChanged, MIX_SAMPLE_RATE, type MixLevels, type MixSound, type Sides } from "@/lib/audio/mix-sound";
import { isTrackAudible } from "@/lib/audio/track-audible";
import { errorMessage } from "@/lib/ipc-error-message";
import type { Bar, BarRange, Project, Track } from "@composer/song";
import { arrangeBars } from "@composer/song/arrange-bars";
import { MASTER_CHANNEL_ID } from "@composer/song/mix-channels";
import { barBeats } from "@composer/song/time-signature";
import { activeInserts, type TrackInserts } from "@composer/song/track-inserts";

/** The answer waits for this, and the change is in the song already. */
const MOST_WAIT_MS = 20_000;
/** Each one is rendered on its own, so more would take too long. */
const MAX_CHANNELS = 8;
/** Spread over the song, so that a quiet intro or a rest doesn't stand for all of it. */
const SPOTS = 4;
const MAX_CURVE_BARS = 6;
/** Two bars, unless they are this long. */
const LONG_BAR_SECONDS = 2.5;

/** Bars that are measured as one sound. */
export type Moment = readonly BarRange[];

const CANNOT_TELL =
  "The change is in the song, but Composer could not measure it, so say what you set and not how it sounds.";

const secondsPerBar = ({ tempo, timeSignature }: Project) => (barBeats(timeSignature) * 60) / tempo;

/** The tracks that play through a channel. */
function tracksThrough(project: Project, channelId: string): Track[] {
  if (channelId === MASTER_CHANNEL_ID) {
    return project.tracks.filter((track) => isTrackAudible(track, project));
  }
  const track = project.tracks.find(({ id }) => id === channelId);
  if (track) return [track];
  const senders = new Set(
    [...project.tracks, ...project.groups]
      .filter(({ id, sends }) => id === channelId || sends?.[channelId])
      .map(({ id }) => id),
  );
  return project.tracks.filter(
    (track) =>
      (!track.mute || isTrackAudible(track, project)) &&
      (senders.has(track.id) || senders.has(track.groupId ?? "")),
  );
}

/** What these tracks add to the mix, before anything on the whole mix. */
function onlyTracks(project: Project, tracks: readonly Track[]): Project {
  const ids = new Set(tracks.map(({ id }) => id));
  return {
    ...project,
    tracks: project.tracks.map((track) => ({ ...track, solo: ids.has(track.id) })),
    groups: project.groups.map((group) => ({ ...group, solo: false })),
    masterVolume: 1,
    masterInserts: [],
    masterAutomation: [],
  };
}

/** A few places, evenly spread over the bars in which the channels play. */
export function spotsToHear(project: Project, channelIds: readonly string[]): Moment {
  const barLength = barBeats(project.timeSignature);
  const bars = secondsPerBar(project) > LONG_BAR_SECONDS ? 1 : 2;
  const clips = channelIds.flatMap((id) =>
    tracksThrough(project, id).flatMap((track): { startBeat: number; durationBeats: number }[] => [...track.clips]),
  );
  const starts = Array.from({ length: Math.ceil(project.lengthBars / bars) }, (_, index) => index * bars)
    .filter((bar) =>
      clips.some(
        ({ startBeat, durationBeats }) =>
          startBeat < (bar + bars) * barLength && startBeat + durationBeats > bar * barLength,
      ),
    );
  const count = Math.min(SPOTS, starts.length);
  return Array.from({ length: count }, (_, index) => {
    const startBar = starts[Math.floor(((index + 0.5) * starts.length) / count)]!;
    return { startBar, endBar: Math.min(project.lengthBars, startBar + bars) };
  });
}

/** The bars on both sides of every point of a curve, where it leaves off and where it arrives. */
export function barsAroundPoints(project: Project, points: readonly Bar[]): Moment[] {
  const bars = new Set(
    points.flatMap((point) => [Math.ceil(point - 0.5) - 1, Math.floor(point + 0.5)]),
  );
  const inSong = [...bars]
    .filter((bar) => bar >= 0 && bar < project.lengthBars)
    .sort((left, right) => left - right);
  const count = Math.min(MAX_CURVE_BARS, inSong.length);
  // Both ends, and the rest evenly spread between them.
  return Array.from({ length: count }, (_, index) => {
    const startBar = inSong[Math.round((index * (inSong.length - 1)) / Math.max(1, count - 1))]!;
    return [{ startBar, endBar: startBar + 1 }];
  });
}

/** Only these bars, one after the other, each with the bar before it, so that echoes carry over. */
function medley(moments: readonly Moment[]) {
  let length = 0;
  const pieces = moments.flat().map(({ startBar, endBar }) => {
    const from = Math.max(0, startBar - 1);
    const at = length + startBar - from;
    length += endBar - from;
    return { from, at, startBar, endBar };
  });
  let next = 0;
  return {
    of: (project: Project) =>
      arrangeBars(project, {
        type: "arrangeBars",
        pieces: pieces.map(({ from, endBar }) => ({ startBar: from, endBar })),
        idSeed: "heard",
      }),
    /** Where each moment is in it, in bars. */
    places: moments.map((moment) =>
      moment.map(({ startBar, endBar }) => {
        const { at } = pieces[next++]!;
        return { startBar: at, endBar: at + endBar - startBar };
      }),
    ),
  };
}

/** The noise in a reverb is new for each render, and nobody knows what a plugin does. */
function variesByItself({ tracks, groups, sharedEffects, masterInserts }: Project): boolean {
  const chains: TrackInserts[] = [
    masterInserts,
    ...[...tracks, ...groups, ...sharedEffects].map(({ inserts }) => inserts),
  ];
  return (
    tracks.some((track) => track.kind === "midi" && track.plugin) ||
    chains.some((inserts) => activeInserts(inserts).some(({ type }) => type === "reverb" || type === "plugin"))
  );
}

interface Comparison {
  hasChanged: boolean;
  before: MixLevels | "silent";
  after: MixLevels | "silent";
}

function compare(before: MixSound, again: MixSound, after: MixSound): Comparison {
  return {
    hasChanged: hasMixChanged(before, again, after),
    before: before.levels ?? "silent",
    after: after.levels ?? "silent",
  };
}

const CEILING_DB = 20 * Math.log10(LIMITER_CEILING);
const isOver = (levels: Comparison["after"]) => levels !== "silent" && levels.peakDb > CEILING_DB;

/** So little treble that nobody notices when it is turned up or down. */
const isDull = ({ bassDb, midsDb, trebleDb }: MixLevels) => trebleDb < Math.max(bassDb, midsDb) - 30;

interface HeardMoment {
  bars: Moment;
  channels: ({ id: string; name: string } & Comparison)[];
  mix: Comparison;
}

/** What is easily missed in the numbers, or read wrong. */
function notesOn(moments: readonly HeardMoment[]): string[] {
  const channels = moments[0]!.channels.map(({ name }, index) => ({
    name,
    heard: moments.map((moment) => moment.channels[index]!),
  }));
  const isSilent = ({ before, after }: Comparison) => before === "silent" && after === "silent";
  const namesOf = (some: typeof channels) => some.map(({ name }) => name).join(", ");
  const silent = channels.filter(({ heard }) => heard.every(isSilent));
  const same = channels.filter(
    ({ heard }) => !heard.every(isSilent) && heard.every(({ hasChanged }) => !hasChanged),
  );
  const dull = same.filter(({ heard }) => heard.every(({ after }) => after !== "silent" && isDull(after)));
  return [
    ...(silent.length > 0 ? [`Silent in these bars, so nothing is known about it: ${namesOf(silent)}.`] : []),
    ...(same.length > 0
      ? [
          `Nobody could hear a difference on its own, let alone in the mix: ${namesOf(same)}. ` +
            "Find a change that can be heard, or tell the user plainly that it still sounds the same, and why.",
        ]
      : []),
    ...(dull.length > 0
      ? [`Almost no treble to turn up or down, so what makes it bright or harsh is in its mids: ${namesOf(dull)}.`]
      : []),
    ...(moments.some(({ mix }) => isOver(mix.after) && !isOver(mix.before))
      ? ["The whole mix now peaks too high, so the limiter turns it down at those peaks."]
      : []),
  ];
}

async function hear(
  before: Project,
  after: Project,
  channelIds: readonly string[],
  moments: readonly Moment[],
  signal: AbortSignal,
) {
  const { of, places } = medley(moments);
  const channels = [...new Set(channelIds)]
    .filter((id) => id !== MASTER_CHANNEL_ID)
    .flatMap((id) => {
      const tracks = tracksThrough(after, id);
      const channel = findMixChannel(after, id);
      return channel && tracks.length > 0 ? [{ id, name: channel.name, tracks }] : [];
    });
  const heardChannels = channels.slice(0, MAX_CHANNELS);
  const versionsOf = (project: Project) => {
    const song = of(project);
    return [song, ...heardChannels.map(({ tracks }) => onlyTracks(song, tracks))];
  };
  const old = versionsOf(before);
  const repeated = variesByItself(before) || variesByItself(after) ? old : [];
  const { mixes, missingAssets } = await audioEngine.renderMixes([...old, ...versionsOf(after), ...repeated], {
    sampleRate: MIX_SAMPLE_RATE,
    signal,
  });
  if (missingAssets.length > 0) throw new Error("some of the song's audio is missing");

  const framesPerBar = secondsPerBar(before) * MIX_SAMPLE_RATE;
  const placesInFrames = places.map((place) =>
    place.map(({ startBar, endBar }) => ({
      from: Math.round(startBar * framesPerBar),
      to: Math.round(endBar * framesPerBar),
    })),
  );
  // Copies, because the worker takes them.
  const sidesOf = (mix: AudioBuffer): Sides => [mix.getChannelData(0).slice(), mix.getChannelData(1).slice()];
  const measure = (version: number) => {
    const [song, ...alone] = mixes.slice(version * old.length, (version + 1) * old.length);
    return measureMomentsInWorker({
      song: sidesOf(song!),
      channels: alone.map(sidesOf),
      moments: placesInFrames,
    });
  };
  const [first, second, again] = await Promise.all([
    measure(0),
    measure(1),
    repeated.length > 0 ? measure(2) : null,
  ]);
  const heard = moments.map((bars, moment): HeardMoment => {
    const compareIn = (soundsOf: (sounds: typeof first) => MixSound[]) => {
      const start = soundsOf(first)[moment]!;
      return compare(start, again ? soundsOf(again)[moment]! : start, soundsOf(second)[moment]!);
    };
    return {
      bars,
      channels: heardChannels.map(({ id, name }, index) => ({
        id,
        name,
        ...compareIn(({ channels }) => channels[index]!),
      })),
      mix: compareIn(({ song }) => song),
    };
  });
  const notes = notesOn(heard);
  return {
    heard,
    ...(channels.length > MAX_CHANNELS && {
      notHeard: channels.slice(MAX_CHANNELS).map(({ name }) => name),
    }),
    ...(notes.length > 0 && { notes }),
  };
}

/**
 * Plays the song before and after a change of the mix, without a sound, and measures what is
 * different. The song has the change already, so a failure only means that nothing is known.
 */
export async function hearMixChange(
  before: Project,
  after: Project,
  channelIds: readonly string[],
  moments: readonly Moment[] = [spotsToHear(after, channelIds)],
): Promise<Record<string, unknown>> {
  if (moments.flat().length === 0) return { problem: `Nothing plays there. ${CANNOT_TELL}` };
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error("it took too long"));
      controller.abort();
    }, MOST_WAIT_MS);
  });
  try {
    return await Promise.race([hear(before, after, channelIds, moments, controller.signal), timeout]);
  } catch (error) {
    console.error("Could not measure a change of the mix", error);
    return { problem: `${CANNOT_TELL} Reason: ${errorMessage(error, "unknown")}.` };
  } finally {
    clearTimeout(timer);
  }
}
