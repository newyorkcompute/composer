import type { Beat, MidiClip } from "@composer/song";
import type { SongPosition } from "@/lib/audio/audio-engine-types";
import type { MidiKeyboards, MidiKeyEvent } from "@/lib/midi/midi-keyboards";
import { STEP_BEATS, stepOfHit, type StepGrid } from "./drum-steps";

export type StepHit = { pitch: number; step: number; velocity: number };

/** So that the song has passed the step, and doesn't play a hit that was just heard. */
const AFTER_STEP_MS = 30;

/** Puts drums played by hand on the nearest steps of a clip, while the song plays. */
export class StepRecorder {
  /** Hits whose step is still to come, with what puts them there. */
  private readonly waiting = new Map<StepHit, number>();
  private unsubscribe: (() => void) | null = null;
  private count = 0;

  constructor(
    private readonly options: {
      /** The clip as it is now, or null once it is gone. */
      getClip: () => MidiClip | null;
      getGrid: (clip: MidiClip) => StepGrid;
      getTempo: () => number;
      getPosition: (atMs: number) => SongPosition | null;
      onHits: (hits: readonly StepHit[]) => void;
    },
  ) {}

  start(keyboards: Pick<MidiKeyboards, "subscribe">): void {
    this.unsubscribe ??= keyboards.subscribe((event) => this.handleKey(event));
  }

  /** Stop, placing the hits that still wait. Returns how many there were in all. */
  finish(): number {
    const hits = [...this.waiting.keys()];
    this.cancel();
    this.place(hits);
    return this.count;
  }

  /** Stop without the hits that still wait. */
  cancel(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    for (const timeout of this.waiting.values()) window.clearTimeout(timeout);
    this.waiting.clear();
  }

  /** Whether a hit at this place in the song goes on a step. */
  covers(songBeat: Beat): boolean {
    return this.find(songBeat) !== null;
  }

  private find(songBeat: Beat) {
    const clip = this.options.getClip();
    return clip && stepOfHit(songBeat, clip, this.options.getGrid(clip));
  }

  private handleKey({ type, pitch, velocity, atMs }: MidiKeyEvent): void {
    if (type !== "down") return;
    const position = this.options.getPosition(atMs);
    const found = position && this.find(position.beat);
    if (!position || !found) return;
    const beatMs = 60_000 / this.options.getTempo();
    // During the count-in the song waits at its start. A hit just before it is an early one.
    const earlyMs = position.heardAtMs - atMs;
    if (earlyMs > (STEP_BEATS / 2) * beatMs) return;
    const hit = { pitch, step: found.step, velocity };
    const waitMs = earlyMs + found.beatsUntil * beatMs;
    if (waitMs <= 0) {
      this.place([hit]);
      return;
    }
    const timeout = window.setTimeout(() => {
      this.waiting.delete(hit);
      this.place([hit]);
    }, waitMs + AFTER_STEP_MS);
    this.waiting.set(hit, timeout);
  }

  private place(hits: readonly StepHit[]): void {
    if (hits.length === 0) return;
    this.options.onHits(hits);
    this.count += hits.length;
  }
}
