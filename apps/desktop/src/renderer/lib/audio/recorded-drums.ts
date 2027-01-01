import {
  isRecordedKitId,
  type DrumKitId,
  type InstrumentId,
  type RecordedKitId,
} from "@composer/song/instruments";
import machineUrl from "@/assets/drums/808.ogg?url";
import rockUrl from "@/assets/drums/rock.ogg?url";
import roomUrl from "@/assets/drums/room.ogg?url";
import seventiesUrl from "@/assets/drums/seventies.ogg?url";
import studioUrl from "@/assets/drums/studio.ogg?url";
import vintageJazzUrl from "@/assets/drums/vintage-jazz.ogg?url";
import { drumName } from "./drum-sounds";

/** Decoded at one rate everywhere, so playback and export use identical samples. */
export const RECORDED_DRUMS_SAMPLE_RATE = 48_000;
/** The files leave room for peaks that compression adds. This makes up for it. */
export const RECORDED_DRUMS_LEVEL = 1.25;

const KIT_URLS: Record<RecordedKitId, string> = {
  "studio-kit": studioUrl,
  "rock-kit": rockUrl,
  "room-kit": roomUrl,
  "seventies-kit": seventiesUrl,
  "vintage-jazz-kit": vintageJazzUrl,
  "808-kit": machineUrl,
};

/** What each hit takes up in the file of a played kit, in the order of the file. */
const PLAYED_SECONDS = {
  kick: 1,
  sideStick: 0.5,
  snare: 1.1,
  hat: 0.5,
  openHat: 1.4,
  lowTom: 1.8,
  midTom: 1.5,
  highTom: 1.4,
  crash: 5,
  ride: 3.5,
};
/** The 808 always sounds the same, so its file has one hit of each. */
const MACHINE_SECONDS = {
  kick: 1.6,
  snare: 0.6,
  clap: 2.1,
  hat: 0.3,
  openHat: 0.3,
  highTom: 1.1,
  midTom: 1.1,
  lowTom: 1.1,
  crash: 2.6,
  ride: 3,
  cowbell: 1.6,
  maracas: 0.3,
  claves: 0.3,
  lowConga: 0.6,
  midConga: 0.6,
  highConga: 0.6,
  sideStick: 0.3,
};
type Drum = keyof typeof MACHINE_SECONDS;
const GAP_SECONDS = 0.02;
/** Each drum of a played kit was hit this often at each strength. The softest come first. */
const TAKES = 2;
/** The hardest MIDI velocity of each strength. */
const STRENGTHS = [48, 79, 108, 127];

/** Pitches follow General MIDI. */
const DRUMS: ReadonlyMap<number, { drum: Drum; name: string }> = new Map(
  (
    [
      ["kick", "Kick", [35, 36]],
      ["sideStick", "Side stick", [37]],
      ["snare", "Snare", [38, 40]],
      ["clap", "Clap", [39]],
      ["lowTom", "Low tom", [41, 43]],
      ["hat", "Hat", [42, 44]],
      ["midTom", "Mid tom", [45, 47]],
      ["openHat", "Open hat", [46]],
      ["highTom", "High tom", [48, 50]],
      ["crash", "Crash", [49, 52, 55, 57]],
      ["ride", "Ride", [51, 53, 59]],
      ["cowbell", "Cowbell", [56]],
      ["highConga", "High conga", [60, 62]],
      ["midConga", "Mid conga", [61, 63]],
      ["lowConga", "Low conga", [64]],
      ["maracas", "Maracas", [54, 69, 70, 82]],
      ["claves", "Claves", [75, 76, 77]],
    ] as const
  ).flatMap(([drum, name, pitches]) => pitches.map((pitch) => [pitch, { drum, name }] as const)),
);

/** What a key of a kit plays. Null for a key without a drum of its own. */
export function kitDrumName(kit: DrumKitId, pitch: number): string | null {
  return kit === "drum-kit" ? drumName(pitch) : (DRUMS.get(pitch)?.name ?? null);
}

export type RecordedHit = {
  /** Whose file it is in. Played kits borrow claps and percussion from the 808. */
  kit: RecordedKitId;
  /** The same for all pitches and velocities that share the takes. */
  name: string;
  /** The touches that it is for, from 0 to 1. The last one has no end. */
  minVelocity: number;
  maxVelocity: number;
  /** Where in the file each take starts. Hits use them in turn. */
  takeSeconds: readonly number[];
  durationSeconds: number;
  /** Hits of the hi-hat cut each other off. */
  isHiHat: boolean;
};

/** The recording of a hit, by drum and by how hard it is played (0 to 1). */
export function recordedHit(kit: RecordedKitId, pitch: number, velocity: number): RecordedHit {
  const drum = DRUMS.get(pitch)?.drum ?? (pitch < 45 ? "lowTom" : "highTom");
  const isHiHat = drum === "hat" || drum === "openHat";
  if (kit === "808-kit" || !(drum in PLAYED_SECONDS)) {
    return {
      kit: "808-kit",
      name: drum,
      minVelocity: 0,
      maxVelocity: Infinity,
      takeSeconds: [startOf(MACHINE_SECONDS, drum, 1)],
      durationSeconds: MACHINE_SECONDS[drum],
      isHiHat,
    };
  }
  const last = STRENGTHS.length - 1;
  const found = STRENGTHS.findIndex((hardest) => velocity * 127 < hardest + 0.5);
  const strength = found === -1 ? last : found;
  const durationSeconds = PLAYED_SECONDS[drum as keyof typeof PLAYED_SECONDS];
  const start = startOf(PLAYED_SECONDS, drum, STRENGTHS.length * TAKES);
  return {
    kit,
    name: `${drum} ${strength}`,
    minVelocity: strength === 0 ? 0 : (STRENGTHS[strength - 1]! + 0.5) / 127,
    maxVelocity: strength === last ? Infinity : (STRENGTHS[strength]! + 0.5) / 127,
    takeSeconds: Array.from(
      { length: TAKES },
      (_, take) => start + (strength * TAKES + take) * (durationSeconds + GAP_SECONDS),
    ),
    durationSeconds,
    isHiHat,
  };
}

function startOf(seconds: Readonly<Record<string, number>>, drum: Drum, hitsPerDrum: number): number {
  const names = Object.keys(seconds);
  return names
    .slice(0, names.indexOf(drum))
    .reduce((sum, name) => sum + (seconds[name]! + GAP_SECONDS) * hitsPerDrum, 0);
}

const kits = new Map<RecordedKitId, AudioBuffer>();
const loading = new Map<RecordedKitId, Promise<void>>();

/** A decoded file, or undefined until {@link loadRecordedDrums} finishes. */
export function recordedKit(kit: RecordedKitId): AudioBuffer | undefined {
  return kits.get(kit);
}

/** Decode all that a kit plays, once per window. A failed load is tried again on the next call. */
export async function loadRecordedDrums(instrumentId: InstrumentId): Promise<void> {
  if (!isRecordedKitId(instrumentId)) return;
  await Promise.all([loadKit(instrumentId), loadKit("808-kit")]);
}

function loadKit(kit: RecordedKitId): Promise<void> {
  const known = loading.get(kit);
  if (known) return known;
  const load = decodeKit(KIT_URLS[kit]).then(
    (decoded) => {
      kits.set(kit, decoded);
    },
    (error: unknown) => {
      loading.delete(kit);
      throw error;
    },
  );
  loading.set(kit, load);
  return load;
}

async function decodeKit(url: string): Promise<AudioBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not read ${url} (${response.status})`);
  const context = new OfflineAudioContext(1, 1, RECORDED_DRUMS_SAMPLE_RATE);
  return context.decodeAudioData(await response.arrayBuffer());
}
