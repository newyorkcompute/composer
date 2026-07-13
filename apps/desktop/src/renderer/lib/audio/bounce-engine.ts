import * as Tone from "tone";
import { assetByteCache } from "./asset-byte-cache";
import { encodeAudioBufferToWav } from "./encode-wav";
import {
  buildBounceSchedule,
  isHatPitch,
  type BounceAudioEvent,
  type BounceMidiEvent,
  type BounceSchedule,
  type BounceVoiceKind,
} from "./bounce-schedule";
import type { Project } from "@/lib/project";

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
};

export type BounceOptions = {
  signal?: AbortSignal;
  onProgress?: (progress: BounceProgress) => void;
  sampleRate?: number;
  numberOfChannels?: number;
  /** Override asset decode for tests. */
  loadAudioBuffer?: (assetPath: string) => Promise<AudioBuffer | null>;
};

export type BounceResult = {
  wav: Uint8Array;
  durationSeconds: number;
  missingAssets: readonly string[];
  sampleRate: number;
};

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

function polySynthOptions(kind: BounceVoiceKind) {
  if (kind === "bass") {
    return {
      oscillator: { type: "sawtooth" as const },
      envelope: { attack: 0.01, decay: 0.2, sustain: 0.4, release: 0.3 },
    };
  }
  if (kind === "chords") {
    return {
      oscillator: { type: "triangle" as const },
      envelope: { attack: 0.05, decay: 0.3, sustain: 0.6, release: 0.8 },
    };
  }
  if (kind === "lead") {
    return {
      oscillator: { type: "square" as const },
      envelope: { attack: 0.005, decay: 0.1, sustain: 0.5, release: 0.2 },
    };
  }
  return undefined;
}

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

  for (let index = 0; index < assetPaths.length; index++) {
    throwIfAborted(signal);
    const assetPath = assetPaths[index]!;
    const buffer = await loadAudioBuffer(assetPath);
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

function scheduleMidiEvents(
  events: readonly BounceMidiEvent[],
  channels: Map<string, Tone.Volume>,
  transport: BounceTransport,
): void {
  const polySynths = new Map<string, Tone.PolySynth>();
  const drumSynths = new Map<string, Tone.MembraneSynth>();
  const hatSynths = new Map<string, Tone.NoiseSynth>();

  const getPoly = (trackId: string, voice: BounceVoiceKind, channel: Tone.Volume) => {
    const key = `${trackId}-${voice}`;
    let synth = polySynths.get(key);
    if (!synth) {
      synth = new Tone.PolySynth(Tone.Synth, polySynthOptions(voice)).connect(channel);
      polySynths.set(key, synth);
    }
    return synth;
  };

  for (const event of events) {
    const channel = channels.get(event.trackId);
    if (!channel) continue;

    transport.schedule((time) => {
      if (event.voice === "drums") {
        if (isHatPitch(event.pitch)) {
          let hat = hatSynths.get(event.trackId);
          if (!hat) {
            hat = new Tone.NoiseSynth({
              envelope: { attack: 0.001, decay: 0.05, sustain: 0, release: 0.02 },
            }).connect(channel);
            hatSynths.set(event.trackId, hat);
          }
          hat.triggerAttackRelease(event.durationSeconds, time, event.velocity);
        } else {
          let drum = drumSynths.get(event.trackId);
          if (!drum) {
            drum = new Tone.MembraneSynth({
              pitchDecay: 0.02,
              octaves: 4,
              envelope: { attack: 0.001, decay: 0.2, sustain: 0, release: 0.1 },
            }).connect(channel);
            drumSynths.set(event.trackId, drum);
          }
          drum.triggerAttackRelease(
            Tone.Frequency(event.pitch, "midi").toFrequency(),
            event.durationSeconds,
            time,
            event.velocity,
          );
        }
      } else {
        getPoly(event.trackId, event.voice, channel).triggerAttackRelease(
          Tone.Frequency(event.pitch, "midi").toNote(),
          event.durationSeconds,
          time,
          event.velocity,
        );
      }
    }, event.startSeconds);
  }
}

function scheduleAudioEvents(
  events: readonly BounceAudioEvent[],
  channels: Map<string, Tone.Volume>,
  buffers: Map<string, AudioBuffer>,
  transport: BounceTransport,
): void {
  for (const event of events) {
    const channel = channels.get(event.trackId);
    const audioBuffer = buffers.get(event.assetPath);
    if (!channel || !audioBuffer) continue;

    const player = new Tone.Player(audioBuffer);
    const clipGain = new Tone.Gain(1);
    player.connect(clipGain);
    clipGain.connect(channel);

    transport.schedule((time) => {
      clipGain.gain.cancelScheduledValues(time);
      clipGain.gain.setValueAtTime(event.initialGain, time);
      for (const point of event.points) {
        if (point.timeSeconds <= 0) continue;
        clipGain.gain.linearRampToValueAtTime(point.gain, time + point.timeSeconds);
      }
      player.start(time, event.sourceOffsetSeconds, event.durationSeconds);
    }, event.startSeconds);
  }
}

async function renderSchedule(
  schedule: BounceSchedule,
  buffers: Map<string, AudioBuffer>,
  missingAssets: readonly string[],
  options: BounceOptions,
): Promise<AudioBuffer> {
  const sampleRate = options.sampleRate ?? DEFAULT_SAMPLE_RATE;
  const numberOfChannels = options.numberOfChannels ?? DEFAULT_CHANNELS;
  const durationSeconds = schedule.durationSeconds;

  if (durationSeconds <= 0) {
    return createEmptyOfflineBuffer(0, numberOfChannels, sampleRate);
  }

  throwIfAborted(options.signal);
  report(options.onProgress, "rendering", 0.3, missingAssets);

  const rendered = await Tone.Offline(
    ({ transport }) => {
      const channels = new Map<string, Tone.Volume>();
      for (const channel of schedule.channels) {
        const volume = new Tone.Volume(Tone.gainToDb(channel.volume)).toDestination();
        channels.set(channel.trackId, volume);
      }

      scheduleMidiEvents(schedule.midiEvents, channels, transport);
      scheduleAudioEvents(
        schedule.audioEvents.filter((event) => buffers.has(event.assetPath)),
        channels,
        buffers,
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
  return audioBuffer;
}

/**
 * Offline-bounce the audible arrangement to WAV bytes.
 * Respects mute/solo/volume and audio clip envelopes. Missing assets are skipped.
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

  const audioBuffer = await renderSchedule(schedule, buffers, missingAssets, options);

  throwIfAborted(options.signal);
  report(options.onProgress, "encoding", 0.95, missingAssets);

  const wav = encodeAudioBufferToWav(audioBuffer);
  throwIfAborted(options.signal);
  report(options.onProgress, "encoding", 1, missingAssets);

  return {
    wav,
    durationSeconds: schedule.durationSeconds,
    missingAssets,
    sampleRate: audioBuffer.sampleRate,
  };
}
