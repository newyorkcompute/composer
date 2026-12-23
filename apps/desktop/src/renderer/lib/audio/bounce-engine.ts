import * as Tone from "tone";
import { startPlaybackSource } from "@composer/desktop/shared/audio-clip-playback-timing";
import { assetByteCache } from "./asset-byte-cache";
import { encodeAudioBufferToWav } from "./encode-wav";
import { limitChannels } from "./lookahead-limiter";
import { stretchAudioBuffer } from "./stretch-audio-buffer";
import {
  buildBounceSchedule,
  isHatPitch,
  type BounceAudioEvent,
  type BounceMidiEvent,
  type BounceSchedule,
} from "./bounce-schedule";
import {
  getInstrument,
  POLY_SYNTH_MAX_POLYPHONY,
  polySynthOptionsForInstrument,
} from "./instruments";
import type { Project } from "@/lib/project";
import {
  createTrackInsertChain,
  type TrackInsertChain,
  type TrackInsertEffectSlot,
} from "./track-insert-chain";
import { applyTrackAutomationSchedule, captureBounceTrackAutomationEvents, type AppliedAutomationEvent } from "./track-automation-audio";

export type BounceEffectWarning = {
  trackId: string;
  slot: TrackInsertEffectSlot;
  message: string;
};

function bounceEffectWarningKey(warning: BounceEffectWarning): string {
  return `${warning.trackId}:${warning.slot}:${warning.message}`;
}

/** Collect a bounded bounce warning; dedupes by track, slot, and message. */
export function collectBounceEffectWarning(
  warnings: BounceEffectWarning[],
  seen: Set<string>,
  warning: BounceEffectWarning,
): void {
  const key = bounceEffectWarningKey(warning);
  if (seen.has(key)) return;
  seen.add(key);
  warnings.push(warning);
}

/** Dedupe bounce warnings from one or more renders. */
export function dedupeBounceEffectWarnings(
  warnings: readonly BounceEffectWarning[],
): BounceEffectWarning[] {
  const seen = new Set<string>();
  const deduped: BounceEffectWarning[] = [];
  for (const warning of warnings) {
    collectBounceEffectWarning(deduped, seen, warning);
  }
  return deduped;
}

const BOUNCE_EFFECT_WARNING_SLOT_LABELS: Record<TrackInsertEffectSlot, string> = {
  eq: "EQ",
  compressor: "Compressor",
  reverb: "Reverb",
};

/** Safe user-facing summary for export confirm dialogs. */
export function summarizeBounceEffectWarnings(
  warnings: readonly BounceEffectWarning[],
  tracks: readonly { id: string; name: string }[],
): string {
  if (warnings.length === 0) return "";

  const trackNames = new Map(tracks.map((track) => [track.id, track.name]));
  const parts = dedupeBounceEffectWarnings(warnings).map((warning) => {
    const trackName = trackNames.get(warning.trackId) ?? "Track";
    const slotLabel = BOUNCE_EFFECT_WARNING_SLOT_LABELS[warning.slot];
    return `${slotLabel} on ${trackName}`;
  });
  const uniqueParts = [...new Set(parts)];
  const listed = uniqueParts.slice(0, 5).join(", ");
  const overflow =
    uniqueParts.length > 5 ? ` and ${uniqueParts.length - 5} more` : "";
  return `Some insert effects failed during bounce and were bypassed (${listed}${overflow}). Save anyway?`;
}

function createBounceWarningCollector(): {
  warnings: BounceEffectWarning[];
  onInsertWarning: (trackId: string, warning: { slot: TrackInsertEffectSlot; message: string }) => void;
} {
  const warnings: BounceEffectWarning[] = [];
  const seen = new Set<string>();
  return {
    warnings,
    onInsertWarning: (trackId, warning) => {
      collectBounceEffectWarning(warnings, seen, { trackId, ...warning });
    },
  };
}

export class BounceCancelledError extends Error {
  constructor() {
    super("Bounce cancelled");
    this.name = "BounceCancelledError";
  }
}

export type BouncePhase = "loading" | "rendering" | "encoding";

export type BounceProgress = {
  phase: BouncePhase;
  /** Overall 0–1 progress across phases. */
  progress: number;
  missingAssets: readonly string[];
  trackIndex?: number;
  trackCount?: number;
  trackId?: string;
  trackName?: string;
};

export type BounceOptions = {
  signal?: AbortSignal;
  onProgress?: (progress: BounceProgress) => void;
  sampleRate?: number;
  numberOfChannels?: number;
  /** Override asset decode for tests. */
  loadAudioBuffer?: (assetPath: string) => Promise<AudioBuffer | null>;
  /** Override time-stretching for tests. */
  stretchBuffer?: typeof stretchAudioBuffer;
  /** Override stem bounce concurrency for tests. */
  stemConcurrency?: number;
};

export type BounceResult = {
  wav: Uint8Array;
  durationSeconds: number;
  missingAssets: readonly string[];
  sampleRate: number;
  effectWarnings: readonly BounceEffectWarning[];
};

export type StemBounceResult = {
  trackId: string;
  fileName: string;
  wav: Uint8Array;
  durationSeconds: number;
  missingAssets: readonly string[];
  effectWarnings: readonly BounceEffectWarning[];
};

const INVALID_FILENAME_CHARS = /[\\/:*?"<>|]/g;

/** Strip invalid path characters and collapse whitespace for stem file parts. */
export function sanitizeStemFilePart(name: string): string {
  return (
    name
      .trim()
      .replace(INVALID_FILENAME_CHARS, "")
      .replace(/\s+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-+|-+$/g, "") || "untitled"
  );
}

/** Build `{project}-{track}.wav` names; dedupe collisions with `-2`, `-3`, … */
export function buildStemFileNames(
  projectName: string,
  tracks: readonly { trackId: string; trackName: string }[],
): Map<string, string> {
  const projectPart = sanitizeStemFilePart(projectName);
  const usedCounts = new Map<string, number>();
  const fileNames = new Map<string, string>();

  for (const { trackId, trackName } of tracks) {
    const trackPart = sanitizeStemFilePart(trackName);
    const base = `${projectPart}-${trackPart}.wav`;
    const key = base.toLowerCase();
    const count = usedCounts.get(key) ?? 0;
    usedCounts.set(key, count + 1);
    if (count === 0) {
      fileNames.set(trackId, base);
    } else {
      fileNames.set(trackId, `${projectPart}-${trackPart}-${count + 1}.wav`);
    }
  }

  return fileNames;
}

function scheduleHasRenderableContent(schedule: BounceSchedule): boolean {
  return schedule.midiEvents.length > 0 || schedule.audioEvents.length > 0;
}

const DEFAULT_SAMPLE_RATE = 44100;
const DEFAULT_CHANNELS = 2;

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new BounceCancelledError();
}

function report(
  onProgress: BounceOptions["onProgress"],
  phase: BouncePhase,
  progress: number,
  missingAssets: readonly string[],
): void {
  onProgress?.({
    phase,
    progress: Math.min(1, Math.max(0, progress)),
    missingAssets,
  });
}

async function defaultLoadAudioBuffer(assetPath: string): Promise<AudioBuffer | null> {
  try {
    const namespace = assetByteCache.getNamespace();
    const bytes = await assetByteCache.fetchBytes(namespace, assetPath);
    const context = new AudioContext();
    try {
      return await context.decodeAudioData(bytes.slice(0));
    } finally {
      await context.close().catch(() => undefined);
    }
  } catch {
    return null;
  }
}

type BounceTransport = {
  schedule: (callback: (time: number) => void, time: number) => number;
  start: (time?: number) => unknown;
};

function createEmptyOfflineBuffer(
  durationSeconds: number,
  numberOfChannels: number,
  sampleRate: number,
): AudioBuffer {
  const length = Math.max(1, Math.ceil(durationSeconds * sampleRate));
  if (typeof OfflineAudioContext !== "undefined") {
    const context = new OfflineAudioContext(numberOfChannels, length, sampleRate);
    return context.createBuffer(numberOfChannels, length, sampleRate);
  }
  // Node/test fallback without Web Audio
  const channels = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  return {
    sampleRate,
    length,
    duration: length / sampleRate,
    numberOfChannels,
    getChannelData: (channel: number) => channels[channel]!,
    copyFromChannel: () => undefined,
    copyToChannel: () => undefined,
  } as AudioBuffer;
}

async function loadAssetBuffers(
  assetPaths: readonly string[],
  loadAudioBuffer: (assetPath: string) => Promise<AudioBuffer | null>,
  signal: AbortSignal | undefined,
  onProgress: BounceOptions["onProgress"],
): Promise<{ buffers: Map<string, AudioBuffer>; missingAssets: string[] }> {
  const buffers = new Map<string, AudioBuffer>();
  const missingAssets: string[] = [];
  const total = Math.max(1, assetPaths.length);

  const results = await Promise.all(
    assetPaths.map(async (assetPath, index) => {
      throwIfAborted(signal);
      const buffer = await loadAudioBuffer(assetPath);
      return { assetPath, buffer, index };
    }),
  );

  for (const { assetPath, buffer, index } of results) {
    if (buffer) {
      buffers.set(assetPath, buffer);
    } else {
      missingAssets.push(assetPath);
    }
    report(onProgress, "loading", (index + 1) / total * 0.25, missingAssets);
  }

  if (assetPaths.length === 0) {
    report(onProgress, "loading", 0.25, missingAssets);
  }

  return { buffers, missingAssets };
}

/**
 * Synths are made here, not in the transport callbacks: Tone restores the live
 * audio context before rendering, so a synth made mid-render can't connect.
 */
export function scheduleMidiEvents(
  events: readonly BounceMidiEvent[],
  destinations: Map<string, Tone.ToneAudioNode>,
  transport: BounceTransport,
): void {
  const polySynths = new Map<string, Tone.PolySynth>();
  const drumSynths = new Map<string, Tone.MembraneSynth>();
  const hatSynths = new Map<string, Tone.NoiseSynth>();

  for (const event of events) {
    const destination = destinations.get(event.trackId);
    if (!destination) continue;
    const { durationSeconds, instrumentId, pitch, startSeconds, trackId, velocity } = event;

    if (!getInstrument(instrumentId).isDrumKit) {
      const poly = getOrCreate(polySynths, `${trackId}-${instrumentId}`, () =>
        new Tone.PolySynth({
          voice: Tone.Synth,
          maxPolyphony: POLY_SYNTH_MAX_POLYPHONY,
          options: polySynthOptionsForInstrument(instrumentId) ?? {},
        }).connect(destination),
      );
      const note = Tone.Frequency(pitch, "midi").toNote();
      transport.schedule((time) => {
        poly.triggerAttackRelease(note, durationSeconds, time, velocity);
      }, startSeconds);
    } else if (isHatPitch(pitch)) {
      const hat = getOrCreate(hatSynths, trackId, () =>
        new Tone.NoiseSynth({
          envelope: { attack: 0.001, decay: 0.05, sustain: 0, release: 0.02 },
        }).connect(destination),
      );
      transport.schedule((time) => {
        hat.triggerAttackRelease(durationSeconds, time, velocity);
      }, startSeconds);
    } else {
      const drum = getOrCreate(drumSynths, trackId, () =>
        new Tone.MembraneSynth({
          pitchDecay: 0.02,
          octaves: 4,
          envelope: { attack: 0.001, decay: 0.2, sustain: 0, release: 0.1 },
        }).connect(destination),
      );
      const frequency = Tone.Frequency(pitch, "midi").toFrequency();
      transport.schedule((time) => {
        drum.triggerAttackRelease(frequency, durationSeconds, time, velocity);
      }, startSeconds);
    }
  }
}

function getOrCreate<T>(items: Map<string, T>, key: string, create: () => T): T {
  const existing = items.get(key);
  if (existing) return existing;
  const created = create();
  items.set(key, created);
  return created;
}

function eventSourceKey(event: BounceAudioEvent): string {
  return `${event.playbackRate}:${event.assetPath}`;
}

/** Renders run on their own threads; the limit keeps memory in check. */
const STRETCH_CONCURRENCY = 4;

/** Lets stems share one render per asset/rate while staying within {@link STRETCH_CONCURRENCY}. */
function shareStretches(
  stretch: typeof stretchAudioBuffer,
  signal?: AbortSignal,
): typeof stretchAudioBuffer {
  const renders = new Map<AudioBuffer, Map<number, Promise<AudioBuffer>>>();
  let active = 0;
  const queue: Array<() => void> = [];

  const runLimited = async (buffer: AudioBuffer, rate: number): Promise<AudioBuffer> => {
    throwIfAborted(signal);
    if (active >= STRETCH_CONCURRENCY) {
      await new Promise<void>((resolve) => {
        queue.push(resolve);
      });
    } else {
      active += 1;
    }
    try {
      throwIfAborted(signal);
      return await stretch(buffer, rate);
    } finally {
      const next = queue.shift();
      if (next) {
        next();
      } else {
        active -= 1;
      }
    }
  };

  return (buffer, rate) => {
    const byRate = renders.get(buffer) ?? new Map<number, Promise<AudioBuffer>>();
    renders.set(buffer, byRate);
    const render = byRate.get(rate) ?? runLimited(buffer, rate);
    byRate.set(rate, render);
    return render;
  };
}

/** Stretch each asset once per rate, keyed for {@link scheduleAudioEvents}. */
export async function prepareEventSources(
  events: readonly BounceAudioEvent[],
  assets: ReadonlyMap<string, AudioBuffer>,
  stretch = stretchAudioBuffer,
): Promise<Map<string, AudioBuffer>> {
  const uniqueEvents = new Map(events.map((event) => [eventSourceKey(event), event]));
  const sources = new Map<string, AudioBuffer>();
  await mapWithBoundedConcurrency([...uniqueEvents], STRETCH_CONCURRENCY, async ([key, event]) => {
    const asset = assets.get(event.assetPath);
    if (!asset) return;
    sources.set(
      key,
      event.playbackRate === 1 ? asset : await stretch(asset, event.playbackRate),
    );
  });
  return sources;
}

export function scheduleAudioEvents(
  events: readonly BounceAudioEvent[],
  destinations: Map<string, Tone.ToneAudioNode>,
  buffers: Map<string, AudioBuffer>,
  transport: BounceTransport,
): void {
  for (const event of events) {
    const destination = destinations.get(event.trackId);
    const audioBuffer = buffers.get(eventSourceKey(event));
    if (!destination || !audioBuffer) continue;

    const source = new Tone.Player(audioBuffer);
    const clipGain = new Tone.Gain(1);
    source.connect(clipGain);
    clipGain.connect(destination);

    transport.schedule((time) => {
      clipGain.gain.cancelScheduledValues(time);
      clipGain.gain.setValueAtTime(event.initialGain, time);
      for (const point of event.points) {
        if (point.timeSeconds <= 0) continue;
        clipGain.gain.linearRampToValueAtTime(point.gain, time + point.timeSeconds);
      }
      startPlaybackSource(source, event, time);
    }, event.startSeconds);
  }
}

async function renderSchedule(
  schedule: BounceSchedule,
  buffers: Map<string, AudioBuffer>,
  missingAssets: readonly string[],
  options: BounceOptions,
): Promise<{ audioBuffer: AudioBuffer; effectWarnings: BounceEffectWarning[] }> {
  const sampleRate = options.sampleRate ?? DEFAULT_SAMPLE_RATE;
  const numberOfChannels = options.numberOfChannels ?? DEFAULT_CHANNELS;
  const durationSeconds = schedule.durationSeconds;

  if (durationSeconds <= 0) {
    return {
      audioBuffer: createEmptyOfflineBuffer(0, numberOfChannels, sampleRate),
      effectWarnings: [],
    };
  }

  throwIfAborted(options.signal);
  report(options.onProgress, "rendering", 0.3, missingAssets);

  const warningCollector = createBounceWarningCollector();
  const sources = await prepareEventSources(
    schedule.audioEvents,
    buffers,
    (buffer, rate) => {
      throwIfAborted(options.signal);
      return (options.stretchBuffer ?? stretchAudioBuffer)(buffer, rate);
    },
  );
  throwIfAborted(options.signal);

  const rendered = await Tone.Offline(
    async ({ transport }) => {
      const master = new Tone.Volume(Tone.gainToDb(schedule.masterVolume)).toDestination();
      const destinations = new Map<string, Tone.ToneAudioNode>();
      const insertChains: TrackInsertChain[] = [];
      const channelNodes: Array<{
        channel: (typeof schedule.channels)[number];
        panner: Tone.Panner;
        automationGain: Tone.Gain;
      }> = [];

      for (const channel of schedule.channels) {
        const insertChain = createTrackInsertChain(channel.inserts, {
          onInsertWarning: (warning) => {
            warningCollector.onInsertWarning(channel.trackId, warning);
          },
        });
        insertChains.push(insertChain);
        const panner = new Tone.Panner(channel.pan);
        const automationGain = new Tone.Gain(channel.volume);
        const volume = new Tone.Volume(0);
        insertChain.output.connect(panner);
        panner.connect(automationGain);
        automationGain.connect(volume);
        volume.connect(master);
        destinations.set(channel.trackId, insertChain.input);
        channelNodes.push({ channel, panner, automationGain });
      }

      await Promise.all(insertChains.map((chain) => chain.ready));

      for (const { channel, panner, automationGain } of channelNodes) {
        applyTrackAutomationSchedule({
          volumeParam: automationGain.gain,
          panParam: panner.pan,
          track: channel,
          windowStartBeat: 0,
          windowEndBeat: schedule.projectEndBeat,
          secondsPerBeat: schedule.secondsPerBeat,
          audioStartTime: 0,
        });
      }

      scheduleMidiEvents(schedule.midiEvents, destinations, transport);
      scheduleAudioEvents(
        schedule.audioEvents,
        destinations,
        sources,
        transport,
      );

      transport.start(0);
    },
    durationSeconds,
    numberOfChannels,
    sampleRate,
  );

  throwIfAborted(options.signal);
  report(options.onProgress, "rendering", 0.9, missingAssets);

  const audioBuffer = rendered.get() as AudioBuffer;
  return { audioBuffer, effectWarnings: warningCollector.warnings };
}

/** Test hook: capture bounce automation events from a built schedule without rendering audio. */
export function testCaptureBounceTrackAutomationEventsFromSchedule(
  schedule: BounceSchedule,
  trackId: string,
): AppliedAutomationEvent[] | null {
  const channel = schedule.channels.find((candidate) => candidate.trackId === trackId);
  if (!channel) return null;
  return captureBounceTrackAutomationEvents({
    channel,
    projectEndBeat: schedule.projectEndBeat,
    secondsPerBeat: schedule.secondsPerBeat,
  });
}

function limitAudioBuffer(buffer: AudioBuffer): void {
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, channel) =>
    buffer.getChannelData(channel),
  );
  limitChannels(channels, buffer.sampleRate);
}

/**
 * Offline-bounce the audible arrangement to WAV bytes.
 * Respects mute/solo/volume and audio clip envelopes, and ends in the master limiter.
 * Missing assets are skipped.
 */
export async function bounceProjectToWav(
  project: Project,
  options: BounceOptions = {},
): Promise<BounceResult> {
  throwIfAborted(options.signal);

  const schedule = buildBounceSchedule(project);
  const loadAudioBuffer = options.loadAudioBuffer ?? defaultLoadAudioBuffer;

  const { buffers, missingAssets } = await loadAssetBuffers(
    schedule.requiredAssetPaths,
    loadAudioBuffer,
    options.signal,
    options.onProgress,
  );

  throwIfAborted(options.signal);

  const { audioBuffer, effectWarnings } = await renderSchedule(
    schedule,
    buffers,
    missingAssets,
    options,
  );

  throwIfAborted(options.signal);
  report(options.onProgress, "encoding", 0.95, missingAssets);

  // Only the mix is limited: stems stay pre-master.
  limitAudioBuffer(audioBuffer);
  const wav = encodeAudioBufferToWav(audioBuffer);
  throwIfAborted(options.signal);
  report(options.onProgress, "encoding", 1, missingAssets);

  return {
    wav,
    durationSeconds: schedule.durationSeconds,
    missingAssets,
    sampleRate: audioBuffer.sampleRate,
    effectWarnings,
  };
}

function stemMissingAssetsForSchedule(
  schedule: BounceSchedule,
  buffers: Map<string, AudioBuffer>,
): string[] {
  return schedule.requiredAssetPaths.filter((assetPath) => !buffers.has(assetPath));
}

const DEFAULT_STEM_CONCURRENCY_CAP = 4;

/** Bounded parallelism for multi-track stem bounce. */
export function getStemBounceConcurrency(override?: number): number {
  if (override !== undefined) return Math.max(1, override);
  if (typeof navigator !== "undefined" && navigator.hardwareConcurrency) {
    return Math.min(DEFAULT_STEM_CONCURRENCY_CAP, navigator.hardwareConcurrency);
  }
  return DEFAULT_STEM_CONCURRENCY_CAP;
}

function stemPhaseProgress(phase: BouncePhase, phaseProgress: number): number {
  if (phase === "rendering") return phaseProgress * 0.65;
  if (phase === "encoding") return 0.65 + phaseProgress * 0.35;
  return 0;
}

function createParallelStemProgressReporter(
  onProgress: BounceOptions["onProgress"],
  tracks: readonly { trackId: string; trackIndex: number; trackName: string }[],
  trackCount: number,
  missingAssets: readonly string[],
): (trackId: string, phase: BouncePhase, phaseProgress: number) => void {
  const stemSlice = 0.75 / trackCount;
  const progressByTrack = new Map<string, number>();
  const trackMeta = new Map(tracks.map((track) => [track.trackId, track]));
  let maxReported = 0.25;

  return (trackId, phase, phaseProgress) => {
    progressByTrack.set(trackId, stemPhaseProgress(phase, phaseProgress));

    let totalWithin = 0;
    for (const withinStem of progressByTrack.values()) {
      totalWithin += withinStem * stemSlice;
    }

    const progress = Math.max(maxReported, Math.min(1, 0.25 + totalWithin));
    maxReported = progress;

    const meta = trackMeta.get(trackId);
    onProgress?.({
      phase,
      progress,
      missingAssets,
      trackIndex: meta?.trackIndex,
      trackCount,
      trackId,
      trackName: meta?.trackName,
    });
  };
}

async function mapWithBoundedConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
  signal?: AbortSignal,
): Promise<R[]> {
  if (items.length === 0) return [];
  throwIfAborted(signal);

  const results = new Array<R>(items.length);
  let nextIndex = 0;
  let activeCount = 0;

  return new Promise((resolve, reject) => {
    let settled = false;
    const maybeFinish = () => {
      if (settled) return;
      if (nextIndex >= items.length && activeCount === 0) {
        settled = true;
        resolve(results);
      }
    };

    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      reject(error);
    };

    const startNext = () => {
      if (settled) return;
      while (activeCount < concurrency && nextIndex < items.length) {
        try {
          throwIfAborted(signal);
        } catch (error) {
          fail(error);
          return;
        }
        const index = nextIndex;
        nextIndex += 1;
        activeCount += 1;

        Promise.resolve(worker(items[index]!, index))
          .then((result) => {
            results[index] = result;
            activeCount -= 1;
            startNext();
            maybeFinish();
          })
          .catch((error) => {
            activeCount -= 1;
            fail(error);
          });
      }
    };

    try {
      startNext();
      maybeFinish();
    } catch (error) {
      fail(error);
    }
  });
}

type RenderStemParams = {
  track: Project["tracks"][number];
  schedule: BounceSchedule;
  fileName: string;
  buffers: ReadonlyMap<string, AudioBuffer>;
  missingAssets: readonly string[];
  options: BounceOptions;
  onStemProgress: (trackId: string, phase: BouncePhase, phaseProgress: number) => void;
};

async function renderStemToWav({
  track,
  schedule,
  fileName,
  buffers,
  missingAssets,
  options,
  onStemProgress,
}: RenderStemParams): Promise<StemBounceResult> {
  const stemMissingAssets = stemMissingAssetsForSchedule(
    schedule,
    buffers as Map<string, AudioBuffer>,
  );

  throwIfAborted(options.signal);
  onStemProgress(track.id, "rendering", 0);

  const { audioBuffer, effectWarnings } = await renderSchedule(
    schedule,
    buffers as Map<string, AudioBuffer>,
    missingAssets,
    {
      ...options,
      onProgress: undefined,
    },
  );

  throwIfAborted(options.signal);
  onStemProgress(track.id, "rendering", 1);
  onStemProgress(track.id, "encoding", 0);

  const wav = encodeAudioBufferToWav(audioBuffer);

  throwIfAborted(options.signal);
  onStemProgress(track.id, "encoding", 1);

  return {
    trackId: track.id,
    fileName,
    wav,
    durationSeconds: schedule.durationSeconds,
    missingAssets: stemMissingAssets,
    effectWarnings,
  };
}

/**
 * Offline-bounce one WAV per track with content. Ignores mute/solo. Skips empty tracks.
 * Loads shared assets once across the batch.
 */
export async function bounceProjectStemsToWav(
  project: Project,
  options: BounceOptions = {},
): Promise<StemBounceResult[]> {
  throwIfAborted(options.signal);

  const tracksWithContent = project.tracks.filter((track) => {
    const schedule = buildBounceSchedule(project, {
      includeTrackIds: [track.id],
      ignoreMixAudibility: true,
      applyMasterVolume: false,
    });
    return scheduleHasRenderableContent(schedule);
  });

  if (tracksWithContent.length === 0) return [];

  const schedules = new Map<string, BounceSchedule>();
  const allAssetPaths = new Set<string>();
  for (const track of tracksWithContent) {
    const schedule = buildBounceSchedule(project, {
      includeTrackIds: [track.id],
      ignoreMixAudibility: true,
      applyMasterVolume: false,
    });
    schedules.set(track.id, schedule);
    for (const assetPath of schedule.requiredAssetPaths) {
      allAssetPaths.add(assetPath);
    }
  }

  const loadAudioBuffer = options.loadAudioBuffer ?? defaultLoadAudioBuffer;
  const { buffers, missingAssets } = await loadAssetBuffers(
    [...allAssetPaths],
    loadAudioBuffer,
    options.signal,
    options.onProgress,
  );

  const fileNames = buildStemFileNames(
    project.name,
    tracksWithContent.map((track) => ({ trackId: track.id, trackName: track.name })),
  );

  const trackCount = tracksWithContent.length;
  const trackMeta = tracksWithContent.map((track, index) => ({
    trackId: track.id,
    trackIndex: index + 1,
    trackName: track.name,
  }));
  const reportStemProgress = createParallelStemProgressReporter(
    options.onProgress,
    trackMeta,
    trackCount,
    missingAssets,
  );
  const concurrency = getStemBounceConcurrency(options.stemConcurrency);
  const stemOptions = {
    ...options,
    stretchBuffer: shareStretches(options.stretchBuffer ?? stretchAudioBuffer, options.signal),
  };

  return mapWithBoundedConcurrency(
    tracksWithContent,
    concurrency,
    async (track) => {
      const schedule = schedules.get(track.id)!;
      return renderStemToWav({
        track,
        schedule,
        fileName: fileNames.get(track.id)!,
        buffers,
        missingAssets,
        options: stemOptions,
        onStemProgress: reportStemProgress,
      });
    },
    options.signal,
  );
}
