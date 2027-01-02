import { getOrCreate } from "./get-or-create";
import * as Tone from "tone";
import { startPlaybackSource } from "@composer/desktop/shared/audio-clip-playback-timing";
import { assetByteCache } from "./asset-byte-cache";
import { encodeAudioBufferToWav } from "./encode-wav";
import {
  clipAudioRenderKey,
  isOriginalAudio,
  renderClipAudio,
  type ClipAudioRender,
} from "./clip-audio-render";
import { limitChannels } from "./lookahead-limiter";
import { nativeInput, renderOffline, type ScheduleDuringRender } from "./render-offline";
import {
  buildBounceSchedule,
  withOnlyTrack,
  type BounceAudioEvent,
  type BounceMidiEvent,
  type BounceSchedule,
} from "./bounce-schedule";
import { loadInstruments, type NoteDestination } from "./note-player";
import { barsToBeats, type Project } from "@composer/song";
import { MASTER_CHANNEL_ID } from "@composer/song/mix-channels";
import type { TrackInserts } from "@composer/song/track-inserts";
import { getAutomationLane, type TrackAutomation } from "@composer/song/track-automation";
import { lineUpBrowserMix } from "./browser-mix-timing";
import { BusFader } from "./bus-fader";
import { ClipSource } from "./clip-source";
import { ChannelSends } from "./channel-sends";
import { HoldBack } from "./hold-back";
import { MixBus } from "./mix-bus";
import {
  BounceCancelledError,
  type BounceEffectWarning,
  type BouncePhase,
  type BounceResult,
  type RenderedMixes,
  type SongExportOptions,
  type StemBounceResult,
} from "./song-export";
import {
  connectSidechains,
  TrackInsertChain,
  type TrackInsertChainOptions,
} from "./track-insert-chain";
import { TrackPanner } from "./track-panner";
import { TrackSynths } from "./track-synths";
import { applyTrackAutomationSchedule } from "./track-automation-audio";

function createBounceWarningCollector(): {
  warnings: BounceEffectWarning[];
  onInsertWarning: (trackId: string, warning: { name: string; message: string }) => void;
} {
  const warnings: BounceEffectWarning[] = [];
  return {
    warnings,
    onInsertWarning: (trackId, warning) => {
      warnings.push({ trackId, ...warning });
    },
  };
}

export type BounceOptions = SongExportOptions & {
  numberOfChannels?: number;
  /** Override asset decode for tests. */
  loadAudioBuffer?: (assetPath: string, sampleRate: number) => Promise<AudioBuffer | null>;
  /** Override stretching, pitching and reversing for tests. */
  renderClip?: typeof renderClipAudio;
  /** How many stems to render at the same time. */
  stemConcurrency?: number;
  /** Turns the loaded song into sound. */
  renderSong?: RenderSong;
  endsAtLastBar?: boolean;
};

/** A song with all its audio loaded, stretched, pitched and reversed. */
export interface LoadedSong {
  /** What is to be heard. For a stem, that is one track. */
  project: Project;
  schedule: BounceSchedule;
  /** By {@link eventSourceKey}. Audio that is missing is left out. */
  sources: ReadonlyMap<string, AudioBuffer>;
  sampleRate: number;
  numberOfChannels: number;
  /** Stops at the last bar, while effects may still ring on. */
  endsAtLastBar: boolean;
}

/** Renders a song from its first beat until its effects have rung out, before the master limiter. */
export type RenderSong = (
  song: LoadedSong,
) => Promise<{ audioBuffer: AudioBuffer; effectWarnings: BounceEffectWarning[] }>;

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
  const usedNames = new Set<string>();
  const fileNames = new Map<string, string>();

  for (const { trackId, trackName } of tracks) {
    const trackPart = sanitizeStemFilePart(trackName);
    let fileName = `${projectPart}-${trackPart}.wav`;
    // Ignoring case, as most Macs do.
    for (let copy = 2; usedNames.has(fileName.toLowerCase()); copy += 1) {
      fileName = `${projectPart}-${trackPart}-${copy}.wav`;
    }
    usedNames.add(fileName.toLowerCase());
    fileNames.set(trackId, fileName);
  }

  return fileNames;
}

function hasContent(id: string, { midiEvents, audioEvents }: BounceSchedule): boolean {
  return [...midiEvents, ...audioEvents].some(({ trackId }) => trackId === id);
}

/** Quieter than the smallest step of a 16-bit file. */
export const SILENCE = 1e-5;
/** Echoes this much quieter than the loudest moment of a song, 50 dB, are as good as over. */
const FAINT = 10 ** (-50 / 20);
/** Long enough that nobody hears faint echoes being cut short. */
const FADE_SECONDS = 2;

const channelsOf = (buffer: AudioBuffer): Float32Array[] =>
  Array.from({ length: buffer.numberOfChannels }, (_, channel) => buffer.getChannelData(channel));

function isSilent(buffer: AudioBuffer): boolean {
  return channelsOf(buffer).every((samples) => samples.every((sample) => Math.abs(sample) < SILENCE));
}

/** Where the last sound that is at least this loud ends, in frames, but not before `shortest`. */
function soundEnd(buffer: AudioBuffer, shortest: number, quietest: number): number {
  const channels = channelsOf(buffer);
  let end = buffer.length;
  while (end > shortest && channels.every((samples) => Math.abs(samples[end - 1]!) < quietest)) end -= 1;
  return end;
}

function endingAt(buffer: AudioBuffer, end: number): AudioBuffer {
  if (end >= buffer.length) return buffer;
  const channels = channelsOf(buffer);
  const heard = createEmptyOfflineBuffer(end, channels.length, buffer.sampleRate);
  channels.forEach((samples, channel) => heard.getChannelData(channel).set(samples.subarray(0, end)));
  return heard;
}

/** Leaves out the silence at the end, but nothing before `shortest` frames. */
export const withoutSilentEnd = (buffer: AudioBuffer, shortest: number): AudioBuffer =>
  endingAt(buffer, soundEnd(buffer, shortest, SILENCE));

/**
 * A delay can ring on for half a minute after the last bar, most of it too faint to notice, and a song
 * that goes on for so long seems to end in silence. So the faint rest of its echoes fades out.
 */
function withoutFaintEnd(buffer: AudioBuffer, songSeconds: number): AudioBuffer {
  const songFrames = Math.round(songSeconds * buffer.sampleRate);
  const peak = channelsOf(buffer).reduce(
    (loudest, samples) => samples.reduce((highest, sample) => Math.max(highest, Math.abs(sample)), loudest),
    0,
  );
  const fadeStart = soundEnd(buffer, songFrames, peak * FAINT);
  const fadeFrames = FADE_SECONDS * buffer.sampleRate;
  const ending = withoutSilentEnd(endingAt(buffer, fadeStart + fadeFrames), songFrames);
  for (const samples of channelsOf(ending)) {
    for (let frame = fadeStart; frame < samples.length; frame += 1) {
      samples[frame]! *= 1 - (frame - fadeStart) / fadeFrames;
    }
  }
  return ending;
}

export const DEFAULT_SAMPLE_RATE = 44100;
const DEFAULT_CHANNELS = 2;

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new BounceCancelledError();
}

function report(
  onProgress: BounceOptions["onProgress"],
  phase: BouncePhase,
  progress: number,
): void {
  onProgress?.({
    phase,
    progress: Math.min(1, Math.max(0, progress)),
  });
}

/** Decoding also brings the audio to the sample rate of the render. */
async function defaultLoadAudioBuffer(
  assetPath: string,
  sampleRate: number,
): Promise<AudioBuffer | null> {
  try {
    const namespace = assetByteCache.getNamespace();
    const bytes = await assetByteCache.fetchBytes(namespace, assetPath);
    return await new OfflineAudioContext(1, 1, sampleRate).decodeAudioData(bytes.slice(0));
  } catch {
    return null;
  }
}

export function createEmptyOfflineBuffer(
  length: number,
  numberOfChannels: number,
  sampleRate: number,
): AudioBuffer {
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
  loadAudioBuffer: NonNullable<BounceOptions["loadAudioBuffer"]>,
  sampleRate: number,
  signal: AbortSignal | undefined,
  onProgress: BounceOptions["onProgress"],
): Promise<{ buffers: Map<string, AudioBuffer>; missingAssets: string[] }> {
  const buffers = new Map<string, AudioBuffer>();
  const missingAssets: string[] = [];
  const total = Math.max(1, assetPaths.length);

  const results = await Promise.all(
    assetPaths.map(async (assetPath, index) => {
      throwIfAborted(signal);
      const buffer = await loadAudioBuffer(assetPath, sampleRate);
      return { assetPath, buffer, index };
    }),
  );

  for (const { assetPath, buffer, index } of results) {
    if (buffer) {
      buffers.set(assetPath, buffer);
    } else {
      missingAssets.push(assetPath);
    }
    report(onProgress, "loading", (index + 1) / total * 0.25);
  }

  if (assetPaths.length === 0) {
    report(onProgress, "loading", 0.25);
  }

  return { buffers, missingAssets };
}

/** Notes start mid-render, `leadInSeconds` later than in the song. */
export function scheduleMidiEvents(
  events: readonly BounceMidiEvent[],
  destinations: ReadonlyMap<string, NoteDestination>,
  schedule: ScheduleDuringRender,
  leadInSeconds = 0,
): void {
  const synths = new TrackSynths();

  for (const event of events) {
    const destination = destinations.get(event.trackId);
    if (!destination) continue;
    const { durationSeconds, pitch, startSeconds, trackId, velocity } = event;
    const start = leadInSeconds + startSeconds;
    const end = start + durationSeconds;
    schedule(start, () => {
      synths.noteOn({ ...event, destination }, pitch, start, velocity);
    });
    schedule(end, () => synths.releaseNote(trackId, pitch, end));
  }
}

/** What an event plays. Events that play the same have the same one. */
export function eventSourceKey(event: BounceAudioEvent): string {
  return `${clipAudioRenderKey(event.render)}:${event.assetPath}`;
}

/** Renders run on their own threads; the limit keeps memory in check. */
const RENDER_CONCURRENCY = 4;

/** Lets stems share each render of an asset while staying within {@link RENDER_CONCURRENCY}. */
function shareClipRenders(
  renderClip: typeof renderClipAudio,
  signal?: AbortSignal,
): typeof renderClipAudio {
  const renders = new Map<AudioBuffer, Map<string, Promise<AudioBuffer>>>();
  let active = 0;
  const queue: Array<() => void> = [];

  const runLimited = async (
    buffer: AudioBuffer,
    render: ClipAudioRender,
  ): Promise<AudioBuffer> => {
    throwIfAborted(signal);
    if (active >= RENDER_CONCURRENCY) {
      await new Promise<void>((resolve) => {
        queue.push(resolve);
      });
    } else {
      active += 1;
    }
    try {
      throwIfAborted(signal);
      return await renderClip(buffer, render);
    } finally {
      const next = queue.shift();
      if (next) {
        next();
      } else {
        active -= 1;
      }
    }
  };

  return (buffer, render) => {
    const byKey = renders.get(buffer) ?? new Map<string, Promise<AudioBuffer>>();
    renders.set(buffer, byKey);
    return getOrCreate(byKey, clipAudioRenderKey(render), () =>
      runLimited(buffer, render),
    );
  };
}

/** Render each asset once per way it is played, keyed for {@link scheduleAudioEvents}. */
export async function prepareEventSources(
  events: readonly BounceAudioEvent[],
  assets: ReadonlyMap<string, AudioBuffer>,
  renderClip = renderClipAudio,
): Promise<Map<string, AudioBuffer>> {
  const uniqueEvents = new Map(events.map((event) => [eventSourceKey(event), event]));
  const sources = new Map<string, AudioBuffer>();
  await mapWithBoundedConcurrency([...uniqueEvents], RENDER_CONCURRENCY, async ([key, event]) => {
    const asset = assets.get(event.assetPath);
    if (!asset) return;
    sources.set(
      key,
      isOriginalAudio(event.render) ? asset : await renderClip(asset, event.render),
    );
  });
  return sources;
}

export function scheduleAudioEvents(
  events: readonly BounceAudioEvent[],
  destinations: ReadonlyMap<string, AudioNode>,
  buffers: ReadonlyMap<string, AudioBuffer>,
  schedule: ScheduleDuringRender,
  leadInSeconds = 0,
): void {
  for (const event of events) {
    const destination = destinations.get(event.trackId);
    const audioBuffer = buffers.get(eventSourceKey(event));
    if (!destination || !audioBuffer) continue;

    const time = leadInSeconds + event.startSeconds;
    schedule(time, () => {
      const clipGain = destination.context.createGain();
      clipGain.connect(destination);
      const startTime = startPlaybackSource(new ClipSource(audioBuffer, clipGain), event, time);
      clipGain.gain.setValueAtTime(event.initialGain, startTime);
      for (const point of event.points) {
        if (point.timeSeconds <= 0) continue;
        clipGain.gain.linearRampToValueAtTime(point.gain, time + point.timeSeconds);
      }
    });
  }
}

/** The browser's compressor starts out quiet, and needs up to this long to let sound through. */
const LEAD_IN_SECONDS = 1;
/** Settings that move only change between blocks, so the song has to start with one. */
const BLOCK_FRAMES = 128;

/** Leaves out what comes before the song, or before its chosen bars, in a render. */
function withoutStart(buffer: AudioBuffer, frames: number): AudioBuffer {
  if (frames === 0) return buffer;
  const { numberOfChannels, sampleRate } = buffer;
  const rest = createEmptyOfflineBuffer(buffer.length - frames, numberOfChannels, sampleRate);
  for (let channel = 0; channel < numberOfChannels; channel += 1) {
    rest.getChannelData(channel).set(buffer.getChannelData(channel).subarray(frames));
  }
  return rest;
}

async function renderProject(
  project: Project,
  schedule: BounceSchedule,
  buffers: Map<string, AudioBuffer>,
  options: BounceOptions,
): ReturnType<RenderSong> {
  const sampleRate = options.sampleRate ?? DEFAULT_SAMPLE_RATE;
  const numberOfChannels = options.numberOfChannels ?? DEFAULT_CHANNELS;
  const durationSeconds = schedule.durationSeconds;

  if (durationSeconds <= 0) {
    return {
      audioBuffer: createEmptyOfflineBuffer(1, numberOfChannels, sampleRate),
      effectWarnings: [],
    };
  }

  throwIfAborted(options.signal);
  report(options.onProgress, "rendering", 0.3);

  const sources = await prepareEventSources(
    schedule.audioEvents,
    buffers,
    (buffer, render) => {
      throwIfAborted(options.signal);
      return (options.renderClip ?? renderClipAudio)(buffer, render);
    },
  );
  throwIfAborted(options.signal);

  const rendered = await (options.renderSong ?? renderInBrowser)({
    project,
    schedule,
    sources,
    sampleRate,
    numberOfChannels,
    endsAtLastBar: options.endsAtLastBar ?? false,
  });

  throwIfAborted(options.signal);
  report(options.onProgress, "rendering", 0.9);
  return rendered;
}

const renderInBrowser: RenderSong = async ({
  schedule,
  sources,
  sampleRate,
  numberOfChannels,
  endsAtLastBar,
}) => {
  const warningCollector = createBounceWarningCollector();
  await loadInstruments(
    new Map(schedule.midiEvents.map((event) => [event.trackId, event])).values(),
    sampleRate,
  ).catch((error: unknown) => console.error("Could not load an instrument", error));

  const paths = {
    ...schedule,
    tracks: [...schedule.channels, ...schedule.listenedChannels].map((channel) => ({
      ...channel,
      id: channel.trackId,
    })),
  };
  const { latencyFrames, waitSeconds, sidechainsOf } = lineUpBrowserMix(paths, sampleRate);
  const leadInFrames =
    latencyFrames > 0 ? Math.ceil((LEAD_IN_SECONDS * sampleRate) / BLOCK_FRAMES) * BLOCK_FRAMES : 0;
  const leadInSeconds = leadInFrames / sampleRate;

  const rendered = await renderOffline(
    (_context, scheduleDuringRender) => {
      const automationWindow = {
        windowStartBeat: 0,
        windowEndBeat: schedule.projectEndBeat,
        secondsPerBeat: schedule.secondsPerBeat,
        audioStartTime: leadInSeconds,
      };
      const masterFader = new BusFader(schedule.masterVolume);
      masterFader.node.toDestination();
      masterFader.automate(
        getAutomationLane(schedule.masterAutomation, "master.volume"),
        automationWindow,
      );
      const destinations = new Map<string, GainNode>();
      const insertChainOptions = (channelId: string): TrackInsertChainOptions => ({
        onInsertWarning: (warning) => warningCollector.onInsertWarning(channelId, warning),
      });
      const insertChains = new Map<string, TrackInsertChain>();
      const createInsertChain = (channelId: string, inserts: TrackInserts) => {
        const chain = new TrackInsertChain(inserts, schedule.secondsPerBeat, insertChainOptions(channelId));
        insertChains.set(channelId, chain);
        return chain;
      };
      const masterChain = createInsertChain(MASTER_CHANNEL_ID, schedule.masterInserts);
      masterChain.output.connect(masterFader.node);
      masterChain.automate(schedule.masterAutomation, automationWindow);

      const createBus = (
        channel: { id: string; inserts: TrackInserts; volume: number },
        automation: TrackAutomation,
      ) => {
        const bus = new MixBus(
          channel,
          schedule.secondsPerBeat,
          masterChain.input,
          insertChainOptions(channel.id),
        );
        insertChains.set(channel.id, bus.insertChain);
        bus.automate(automation, automationWindow);
        bus.holdBack.set(waitSeconds(channel.id, MASTER_CHANNEL_ID));
        return bus;
      };
      const effectBuses = new Map(
        // They have no curves, but a tremolo in one follows the song too.
        schedule.sharedEffects.map((effect) => [effect.id, createBus(effect, [])]),
      );
      const groupInputs = new Map<string | undefined, Tone.ToneAudioNode>();
      for (const group of schedule.groups) {
        const bus = createBus(group, group.automation);
        const sends = new ChannelSends(bus.output);
        sends.lineUp((effectId) => waitSeconds(group.id, effectId));
        sends.sync(group.sends, effectBuses);
        groupInputs.set(group.id, bus.insertChain.input);
      }

      for (const channel of schedule.channels) {
        const insertChain = createInsertChain(channel.trackId, channel.inserts);
        const panner = new TrackPanner(channel.pan);
        const automationGain = new Tone.Gain(channel.volume);
        const volume = new Tone.Volume(0);
        insertChain.output.connect(panner.input);
        panner.output.connect(automationGain);
        automationGain.connect(volume);
        const holdBack = new HoldBack();
        const groupInput = groupInputs.get(channel.groupId);
        holdBack.set(
          waitSeconds(channel.trackId, (groupInput && channel.groupId) ?? MASTER_CHANNEL_ID),
        );
        volume.connect(holdBack.input);
        holdBack.output.connect(groupInput ?? masterChain.input);
        const sends = new ChannelSends(volume);
        sends.lineUp((effectId) => waitSeconds(channel.trackId, effectId));
        sends.sync(channel.sends, effectBuses);
        destinations.set(channel.trackId, nativeInput(insertChain.input));
        applyTrackAutomationSchedule({
          volumeParam: automationGain.gain,
          panParam: panner.pan,
          track: channel,
          ...automationWindow,
        });
        insertChain.automate(channel.automation, automationWindow);
      }

      for (const { trackId, inserts, automation } of schedule.listenedChannels) {
        const insertChain = createInsertChain(trackId, inserts);
        destinations.set(trackId, nativeInput(insertChain.input));
        insertChain.automate(automation, automationWindow);
      }
      connectSidechains(paths, sidechainsOf, (id) => insertChains.get(id));

      scheduleMidiEvents(schedule.midiEvents, destinations, scheduleDuringRender, leadInSeconds);
      scheduleAudioEvents(
        schedule.audioEvents,
        destinations,
        sources,
        scheduleDuringRender,
        leadInSeconds,
      );

      return Promise.all([...insertChains.values()].map((chain) => chain.ready));
    },
    leadInSeconds +
      schedule.durationSeconds -
      (endsAtLastBar ? schedule.effectTailSeconds : 0) +
      latencyFrames / sampleRate,
    numberOfChannels,
    sampleRate,
  );

  const audioBuffer = withoutStart(
    rendered.get() as AudioBuffer,
    leadInFrames + latencyFrames,
  );
  return { audioBuffer, effectWarnings: warningCollector.warnings };
};

/** The song up to the end of the chosen bars, since a render always starts at the first beat. */
function withChosenBars(
  project: Project,
  options: BounceOptions,
): { project: Project; options: BounceOptions; barsStartSeconds: number } {
  const { bars } = options;
  if (!bars) return { project, options, barsStartSeconds: 0 };
  return {
    project: { ...project, lengthBars: bars.endBar },
    options: { ...options, endsAtLastBar: true },
    barsStartSeconds: (barsToBeats(bars.startBar, project.timeSignature) * 60) / project.tempo,
  };
}

function limitAudioBuffer(buffer: AudioBuffer): void {
  limitChannels(channelsOf(buffer), buffer.sampleRate);
}

/**
 * Offline-bounce the audible arrangement to WAV bytes.
 * Respects mute/solo/volume and audio clip envelopes, and ends in the master limiter.
 * Lasts to the end of the last bar, and longer only while effects can still be heard.
 * Missing assets are skipped.
 */
export async function bounceProjectToWav(
  song: Project,
  songOptions: BounceOptions = {},
): Promise<BounceResult> {
  const { project, options, barsStartSeconds } = withChosenBars(song, songOptions);
  throwIfAborted(options.signal);

  const schedule = buildBounceSchedule(project);
  const loadAudioBuffer = options.loadAudioBuffer ?? defaultLoadAudioBuffer;

  const { buffers, missingAssets } = await loadAssetBuffers(
    schedule.requiredAssetPaths,
    loadAudioBuffer,
    options.sampleRate ?? DEFAULT_SAMPLE_RATE,
    options.signal,
    options.onProgress,
  );

  throwIfAborted(options.signal);

  const { audioBuffer: whole, effectWarnings } = await renderProject(
    project,
    schedule,
    buffers,
    options,
  );

  throwIfAborted(options.signal);
  report(options.onProgress, "encoding", 0.95);

  // Only the mix is limited: stems stay pre-master.
  limitAudioBuffer(whole);
  // Limited first, because how faint an echo is depends on how loud the finished song is.
  const rendered = withoutFaintEnd(whole, schedule.durationSeconds - schedule.effectTailSeconds);
  const audioBuffer = withoutStart(rendered, Math.round(barsStartSeconds * rendered.sampleRate));
  const wav = encodeAudioBufferToWav(audioBuffer);
  throwIfAborted(options.signal);
  report(options.onProgress, "encoding", 1);

  return {
    wav,
    durationSeconds: audioBuffer.duration,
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
      trackIndex: meta?.trackIndex,
      trackCount,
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
  /** With only that track. */
  project: Project;
  schedule: BounceSchedule;
  fileName: string;
  buffers: ReadonlyMap<string, AudioBuffer>;
  options: BounceOptions;
  barsStartSeconds: number;
  onStemProgress: (trackId: string, phase: BouncePhase, phaseProgress: number) => void;
};

/** Null if nothing of the track is heard in the chosen bars, not even what rings on from before. */
async function renderStemToWav({
  track,
  project,
  schedule,
  fileName,
  buffers,
  options,
  barsStartSeconds,
  onStemProgress,
}: RenderStemParams): Promise<StemBounceResult | null> {
  const stemMissingAssets = stemMissingAssetsForSchedule(
    schedule,
    buffers as Map<string, AudioBuffer>,
  );

  throwIfAborted(options.signal);
  onStemProgress(track.id, "rendering", 0);

  const { audioBuffer: rendered, effectWarnings } = await renderProject(
    project,
    schedule,
    buffers as Map<string, AudioBuffer>,
    { ...options, onProgress: undefined },
  );
  const audioBuffer = withoutStart(rendered, Math.round(barsStartSeconds * rendered.sampleRate));

  throwIfAborted(options.signal);
  onStemProgress(track.id, "rendering", 1);
  onStemProgress(track.id, "encoding", 0);

  // A missing file or a failed effect may be why it is silent, and the export has to say so.
  const hasProblem = stemMissingAssets.length > 0 || effectWarnings.length > 0;
  if (options.bars && !hasProblem && isSilent(audioBuffer)) {
    onStemProgress(track.id, "encoding", 1);
    return null;
  }

  const wav = encodeAudioBufferToWav(audioBuffer, options.stemFormat);

  throwIfAborted(options.signal);
  onStemProgress(track.id, "encoding", 1);

  return {
    trackId: track.id,
    fileName,
    wav,
    durationSeconds: audioBuffer.duration,
    missingAssets: stemMissingAssets,
    effectWarnings,
  };
}

/**
 * Offline-bounce one WAV per track with content. Ignores mute/solo. Skips empty tracks.
 * Loads shared assets once across the batch.
 */
export async function bounceProjectStemsToWav(
  song: Project,
  songOptions: BounceOptions = {},
): Promise<StemBounceResult[]> {
  const { project, options, barsStartSeconds } = withChosenBars(song, songOptions);
  throwIfAborted(options.signal);

  const { stemTrackId } = options;
  const stems = project.tracks
    .filter(({ id }) => stemTrackId === undefined || id === stemTrackId)
    .map((track) => {
      const alone = withOnlyTrack(project, track);
      return { track, project: alone, schedule: buildBounceSchedule(alone) };
    })
    .filter(({ track, schedule }) => hasContent(track.id, schedule));
  if (stems.length === 0) return [];

  const loadAudioBuffer = options.loadAudioBuffer ?? defaultLoadAudioBuffer;
  const { buffers } = await loadAssetBuffers(
    [...new Set(stems.flatMap(({ schedule }) => schedule.requiredAssetPaths))],
    loadAudioBuffer,
    options.sampleRate ?? DEFAULT_SAMPLE_RATE,
    options.signal,
    options.onProgress,
  );

  const fileNames = buildStemFileNames(
    project.name,
    stems.map(({ track }) => ({ trackId: track.id, trackName: track.name })),
  );

  const trackCount = stems.length;
  const trackMeta = stems.map(({ track }, index) => ({
    trackId: track.id,
    trackIndex: index + 1,
    trackName: track.name,
  }));
  const reportStemProgress = createParallelStemProgressReporter(
    options.onProgress,
    trackMeta,
    trackCount,
  );
  const concurrency = getStemBounceConcurrency(options.stemConcurrency);
  const stemOptions = {
    ...options,
    renderClip: shareClipRenders(options.renderClip ?? renderClipAudio, options.signal),
  };

  const results = await mapWithBoundedConcurrency(
    stems,
    concurrency,
    (stem) =>
      renderStemToWav({
        ...stem,
        fileName: fileNames.get(stem.track.id)!,
        buffers,
        options: stemOptions,
        barsStartSeconds,
        onStemProgress: reportStemProgress,
      }),
    options.signal,
  );
  return results.filter((stem) => stem !== null);
}

/**
 * Renders several versions of a song from its first bar to its last, to measure how they differ.
 * Unlike an export, this leaves out the master limiter. Loads shared audio once.
 */
export async function renderMixes(
  versions: readonly Project[],
  options: BounceOptions = {},
): Promise<RenderedMixes> {
  const mixes = versions.map((project) => ({ project, schedule: buildBounceSchedule(project) }));
  const { buffers, missingAssets } = await loadAssetBuffers(
    [...new Set(mixes.flatMap(({ schedule }) => schedule.requiredAssetPaths))],
    options.loadAudioBuffer ?? defaultLoadAudioBuffer,
    options.sampleRate ?? DEFAULT_SAMPLE_RATE,
    options.signal,
    undefined,
  );
  const renderOptions: BounceOptions = {
    ...options,
    endsAtLastBar: true,
    renderClip: shareClipRenders(options.renderClip ?? renderClipAudio, options.signal),
  };
  const rendered = await mapWithBoundedConcurrency(
    mixes,
    getStemBounceConcurrency(options.stemConcurrency),
    ({ project, schedule }) => renderProject(project, schedule, buffers, renderOptions),
    options.signal,
  );
  return { mixes: rendered.map(({ audioBuffer }) => audioBuffer), missingAssets };
}
