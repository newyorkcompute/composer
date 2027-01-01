import * as Tone from "tone";
import { effectLatencyFrames } from "@composer/effects/effect-voices";
import {
  activeInserts,
  sidechainTrackIdOf,
  trackInsertsSignature,
  insertLabel,
  type OwnInsert,
  type OwnInsertType,
  type TrackInsert,
  type TrackInserts,
} from "@composer/song/track-inserts";
import { MASTER_CHANNEL_ID } from "@composer/song/mix-channels";
import type { MixPaths } from "@composer/song/mix-timing";
import type { TrackAutomation } from "@composer/song/track-automation";
import {
  buildControlSchedule,
  turnsBefore,
  windowFrom,
  type AutomationWindow,
} from "./insert-automation";
import type { BrowserMixTiming } from "./browser-mix-timing";
import { plugins } from "./plugins";
import { createInsertNode, type InsertNode } from "./insert-nodes";
import { rampParam } from "./ramp-param";
import { recipeKey } from "./recipe-programs";
import { recipeTailSeconds } from "./recipe-tail";
import { scheduleParam } from "./track-automation-audio";

export type TrackInsertWarning = {
  insertId: string;
  /** What people call the device. */
  name: string;
  message: string;
};

export type TrackInsertChainOptions = {
  /** A device could not start. The sound skips it until its settings change. */
  onInsertWarning?: (warning: TrackInsertWarning) => void;
  onInsertRecovered?: (insertId: string) => void;
};

/** An echo this much quieter than the first is no longer heard. */
const DELAY_TAIL_GAIN = 0.001;

/** The longest delays in the effects package's effects.cpp. */
const CHORUS_DELAY_SECONDS = 0.02;
const FLANGER_DELAY_SECONDS = 0.0075;
const PHASER_DELAY_SECONDS = 0.01;

/** How many echoes can be heard after the first. */
const repeatsOf = (feedback: number) =>
  feedback > 0 ? Math.ceil(Math.log(DELAY_TAIL_GAIN) / Math.log(feedback)) : 0;

/** Seconds a device keeps sounding after its input stops. */
function tailSeconds(channelId: string, insert: TrackInsert, secondsPerBeat: number): number {
  if (insert.type === "plugin") return plugins.tailOf({ channelId, insertId: insert.id });
  if (insert.type === "recipe") return recipeTailSeconds(insert, secondsPerBeat);
  if (insert.type === "reverb" && insert.wet > 0) {
    return insert.preDelaySeconds + insert.decaySeconds;
  }
  if (insert.type === "delay" && insert.wet > 0) {
    return (1 + repeatsOf(insert.feedback)) * insert.timeBeats * secondsPerBeat;
  }
  if (insert.type === "chorus" && insert.wet > 0) return CHORUS_DELAY_SECONDS;
  if (insert.type === "flanger" && insert.wet > 0) {
    return (1 + repeatsOf(insert.feedback)) * FLANGER_DELAY_SECONDS;
  }
  if (insert.type === "phaser" && insert.wet > 0) {
    return (1 + repeatsOf(insert.feedback)) * PHASER_DELAY_SECONDS;
  }
  return 0;
}

/** In a row, the tails of the devices that are on add up. */
export function insertTailSeconds(
  channelId: string,
  inserts: TrackInserts,
  secondsPerBeat: number,
): number {
  return activeInserts(inserts).reduce(
    (total, insert) => total + tailSeconds(channelId, insert, secondsPerBeat),
    0,
  );
}

/** The browser's compressor looks this far ahead, so its sound comes out later. */
const COMPRESSOR_LATENCY_SECONDS = 0.006;

/**
 * How long a device holds the sound back, in whole samples, as the devices do. Only the native
 * engine has plugins, and knows how late they are.
 */
function latencyFrames({ type }: TrackInsert, sampleRate: number): number {
  if (type === "plugin") return 0;
  return type === "compressor"
    ? Math.floor(COMPRESSOR_LATENCY_SECONDS * sampleRate)
    : effectLatencyFrames(type, sampleRate);
}

/** How long the devices that are on hold the sound back together. */
export function insertLatencyFrames(inserts: TrackInserts, sampleRate: number): number {
  return activeInserts(inserts).reduce(
    (total, insert) => total + latencyFrames(insert, sampleRate),
    0,
  );
}

/**
 * A compressor becomes another node when it starts or stops to listen to another track, and a
 * described effect when it works differently.
 */
function nodeIdOf(insert: OwnInsert): string {
  if (insert.type === "recipe") return `${insert.id} ${recipeKey(insert.recipe)}`;
  return sidechainTrackIdOf(insert) === undefined ? insert.id : `${insert.id} ducker`;
}

/** What a device listens to, and how much earlier than its own sound that comes. */
interface Sidechain {
  source: Tone.ToneAudioNode;
  aheadSeconds: number;
}

/**
 * Lets the devices of every channel hear the tracks that they listen to. They hear them behind their
 * devices and before their faders, so also muted ones.
 */
export function connectSidechains(
  { tracks, groups, sharedEffects, masterInserts }: MixPaths,
  sidechainsOf: BrowserMixTiming["sidechainsOf"],
  chainOf: (channelId: string) => TrackInsertChain | undefined,
): void {
  const master = { id: MASTER_CHANNEL_ID, inserts: masterInserts };
  for (const { id, inserts } of [...tracks, ...groups, ...sharedEffects, master]) {
    const sidechains = new Map<string, Sidechain>();
    for (const [insertId, { trackId, aheadSeconds }] of sidechainsOf(id, inserts)) {
      const source = chainOf(trackId)?.output;
      if (source) sidechains.set(insertId, { source, aheadSeconds });
    }
    chainOf(id)?.setSidechains(sidechains);
  }
}

const isOwn = (insert: TrackInsert): insert is OwnInsert => insert.type !== "plugin";

/** Rewiring clicks, so the chain dips to silence for this long on each side of it. */
const REWIRE_FADE_SECONDS = 0.008;
/** Room for the audio thread to finish the fade before the wiring changes. */
const REWIRE_DELAY_MS = 20;
/** A device that was just connected can start with a jump, so the sound returns after it. */
const REWIRE_SETTLE_SECONDS = 0.02;

/**
 * Runs a track's sound through its devices, in order. Devices that are off are left
 * out, and so are plugins, which only the native engine has. A device keeps its node while others
 * change, so its tail rings on.
 */
export class TrackInsertChain {
  readonly input = new Tone.Gain(1);
  readonly output = new Tone.Gain(1);
  /** Settles once every device sounds as set, or has been skipped. */
  ready: Promise<void> = Promise.resolve();

  private inserts: readonly OwnInsert[];
  private signature: string;
  private wired: readonly string[] = [];
  private readonly nodes = new Map<string, InsertNode<OwnInsertType>>();
  /** Settings a device failed with. It is tried again when they change. */
  private readonly failed = new Map<string, string>();
  /** The curves that move the devices' settings while the song plays. */
  private curves: { automation: TrackAutomation; window: AutomationWindow } | null = null;
  /** By the id of the device that listens. */
  private sidechains: ReadonlyMap<string, Sidechain> = new Map();
  private rewireTimer: ReturnType<typeof setTimeout> | undefined;
  private disposed = false;

  constructor(
    inserts: TrackInserts,
    private secondsPerBeat: number,
    private readonly options: TrackInsertChainOptions = {},
  ) {
    this.inserts = inserts.filter(isOwn);
    this.signature = this.signatureOf(inserts, secondsPerBeat);
    this.rewire();
  }

  sync(inserts: TrackInserts, secondsPerBeat: number): void {
    const signature = this.signatureOf(inserts, secondsPerBeat);
    if (this.disposed || signature === this.signature) return;
    this.signature = signature;
    this.inserts = inserts.filter(isOwn);
    this.secondsPerBeat = secondsPerBeat;
    const wanted = this.wantedInserts();
    for (const insert of wanted) {
      const node = this.nodes.get(nodeIdOf(insert));
      if (!node) continue;
      node.update?.(insert, secondsPerBeat);
      this.syncControls(node, insert);
    }
    if (this.rewireTimer !== undefined) return;
    if (wanted.map(nodeIdOf).join() === this.wired.join()) return;

    rampParam(this.output.gain, 0, REWIRE_FADE_SECONDS);
    this.rewireTimer = setTimeout(() => {
      this.rewireTimer = undefined;
      this.rewire();
      rampParam(this.output.gain, 1, REWIRE_FADE_SECONDS, REWIRE_SETTLE_SECONDS);
    }, REWIRE_DELAY_MS);
  }

  /**
   * Moves the devices' settings along their curves from here on, and puts devices that move by
   * themselves where they are at this point of the song.
   */
  automate(automation: TrackAutomation, window: AutomationWindow): void {
    this.setCurves({ automation, window });
    for (const insert of this.inserts) this.placeInCycle(insert);
  }

  /** What its devices listen to from here on, by their ids. The others listen to nothing. */
  setSidechains(sidechains: ReadonlyMap<string, Sidechain>): void {
    this.sidechains = sidechains;
    for (const insert of this.inserts) this.connectSidechain(insert);
  }

  /** Puts every setting back where the device has it. */
  stopAutomation(): void {
    this.setCurves(null);
    for (const node of this.nodes.values()) node.song?.stop(Tone.now());
  }

  /** The live spectrum of the sound that leaves a device. Null when it's off or draws none. */
  getSpectrum(insertId: string): Float32Array | null {
    const analyser = this.nodes.get(insertId)?.analyser;
    return analyser ? (analyser.getValue() as Float32Array) : null;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    clearTimeout(this.rewireTimer);
    for (const node of this.nodes.values()) node.dispose();
    this.nodes.clear();
    this.input.dispose();
    this.output.dispose();
  }

  private setCurves(curves: typeof this.curves): void {
    const previous = this.curves;
    this.curves = curves;
    for (const insert of this.inserts) {
      for (const control of this.nodes.get(nodeIdOf(insert))?.controls ?? []) {
        const scheduleOf = (from: typeof curves) =>
          from && buildControlSchedule(control, insert, from.automation, from.window);
        const schedule = scheduleOf(curves);
        if (curves && schedule) {
          scheduleParam(control.param, schedule, curves.window.audioStartTime);
        } else if (scheduleOf(previous)) {
          rampParam(control.param, control.value(insert));
        }
      }
    }
  }

  private connectSidechain(insert: OwnInsert): void {
    const { source = null, aheadSeconds = 0 } = this.sidechains.get(insert.id) ?? {};
    this.nodes.get(nodeIdOf(insert))?.listenTo?.(source, aheadSeconds);
  }

  private placeInCycle(insert: OwnInsert): void {
    const { movement, song } = this.nodes.get(nodeIdOf(insert)) ?? {};
    if (!this.curves || !(movement || song)) return;
    const { automation, window } = this.curves;
    const rest = windowFrom(window, Tone.now());
    const songSeconds = rest.windowStartBeat * rest.secondsPerBeat;
    const secondsLeft = (rest.windowEndBeat - rest.windowStartBeat) * rest.secondsPerBeat;
    song?.play(songSeconds, rest.audioStartTime, rest.audioStartTime + secondsLeft);
    movement?.moveTo(turnsBefore(movement.rate, insert, automation, rest), rest.audioStartTime);
  }

  /** A setting that follows a curve picks it up from the current moment. */
  private syncControls(node: InsertNode<OwnInsertType>, insert: OwnInsert): void {
    const window = this.curves && windowFrom(this.curves.window, Tone.now());
    for (const control of node.controls) {
      const schedule =
        this.curves &&
        window &&
        buildControlSchedule(control, insert, this.curves.automation, window);
      if (schedule) scheduleParam(control.param, schedule, window.audioStartTime);
      else rampParam(control.param, control.value(insert));
    }
  }

  /** Delays follow the tempo, so it counts as a change too. */
  private signatureOf(inserts: TrackInserts, secondsPerBeat: number): string {
    return `${secondsPerBeat}:${trackInsertsSignature(inserts)}`;
  }

  private wantedInserts(): OwnInsert[] {
    const active = this.inserts.filter(({ bypass }) => !bypass);
    for (const id of this.failed.keys()) {
      if (!active.some((insert) => insert.id === id)) this.failed.delete(id);
    }
    return active.filter((insert) => this.failed.get(insert.id) !== trackInsertsSignature([insert]));
  }

  private rewire(): void {
    const wanted = this.wantedInserts();
    this.input.disconnect();
    for (const [id, node] of this.nodes) {
      node.output.disconnect();
      if (wanted.some((insert) => nodeIdOf(insert) === id)) continue;
      node.dispose();
      this.nodes.delete(id);
    }

    const starting: Promise<void>[] = [];
    let last: Tone.ToneAudioNode = this.input;
    const wired: string[] = [];
    for (const insert of wanted) {
      const node = this.nodes.get(nodeIdOf(insert)) ?? this.start(insert, starting);
      if (!node) continue;
      last.connect(node.input);
      last = node.output;
      wired.push(nodeIdOf(insert));
    }
    last.connect(this.output);
    this.wired = wired;
    this.ready = Promise.all(starting).then(() => undefined);
  }

  private start(
    insert: OwnInsert,
    starting: Promise<void>[],
  ): InsertNode<OwnInsertType> | null {
    let node: InsertNode<OwnInsertType>;
    try {
      node = createInsertNode<OwnInsertType>(insert, this.secondsPerBeat);
    } catch {
      this.fail(insert);
      return null;
    }
    const nodeId = nodeIdOf(insert);
    this.nodes.set(nodeId, node);
    this.connectSidechain(insert);
    if (this.curves) {
      this.syncControls(node, insert);
      this.placeInCycle(insert);
    }
    starting.push(
      node.ready.then(
        () => {
          if (this.nodes.get(nodeId) !== node) return;
          this.failed.delete(insert.id);
          this.options.onInsertRecovered?.(insert.id);
        },
        () => {
          if (this.nodes.get(nodeId) !== node) return;
          this.fail(insert);
          this.rewire();
        },
      ),
    );
    return node;
  }

  private fail(insert: OwnInsert): void {
    this.failed.set(insert.id, trackInsertsSignature([insert]));
    this.options.onInsertWarning?.({
      insertId: insert.id,
      name: insertLabel(insert),
      message: `${insertLabel(insert)} could not start, so the sound skips it.`,
    });
  }
}
