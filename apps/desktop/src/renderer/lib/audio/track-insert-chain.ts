import * as Tone from "tone";
import {
  activeInserts,
  trackInsertsSignature,
  TRACK_INSERT_LABELS,
  type TrackInsert,
  type TrackInserts,
  type TrackInsertType,
} from "@composer/desktop/shared/track-inserts";
import { createInsertNode, rampParam, type InsertNode } from "./insert-nodes";

export type TrackInsertWarning = {
  insertId: string;
  type: TrackInsertType;
  message: string;
};

export type TrackInsertChainOptions = {
  /** A device could not start. The sound skips it until its settings change. */
  onInsertWarning?: (warning: TrackInsertWarning) => void;
  onInsertRecovered?: (insertId: string) => void;
};

/** Seconds an effect keeps sounding after its input stops. In a row, tails add up. */
export function insertTailSeconds(inserts: TrackInserts): number {
  return activeInserts(inserts).reduce(
    (total, insert) =>
      insert.type === "reverb" && insert.wet > 0
        ? total + insert.preDelaySeconds + insert.decaySeconds
        : total,
    0,
  );
}

/** Rewiring clicks, so the chain dips to silence for this long on each side of it. */
const REWIRE_FADE_SECONDS = 0.008;
/** Room for the audio thread to finish the fade before the wiring changes. */
const REWIRE_DELAY_MS = 20;
/** A device that was just connected can start with a jump, so the sound returns after it. */
const REWIRE_SETTLE_SECONDS = 0.02;

/**
 * Runs a track's sound through its devices, in order. Devices that are off are left
 * out. A device keeps its node while others change, so its tail rings on.
 */
export class TrackInsertChain {
  readonly input = new Tone.Gain(1);
  readonly output = new Tone.Gain(1);
  /** Settles once every device sounds as set, or has been skipped. */
  ready: Promise<void> = Promise.resolve();

  private inserts: TrackInserts;
  private wired: readonly string[] = [];
  private readonly nodes = new Map<string, InsertNode<TrackInsertType>>();
  /** Settings a device failed with. It is tried again when they change. */
  private readonly failed = new Map<string, string>();
  private rewireTimer: ReturnType<typeof setTimeout> | undefined;
  private disposed = false;

  constructor(
    inserts: TrackInserts,
    private readonly options: TrackInsertChainOptions = {},
  ) {
    this.inserts = inserts;
    this.rewire();
  }

  sync(inserts: TrackInserts): void {
    if (this.disposed) return;
    this.inserts = inserts;
    const wanted = this.wantedInserts();
    for (const insert of wanted) this.nodes.get(insert.id)?.update(insert);
    if (this.rewireTimer !== undefined) return;
    if (wanted.map(({ id }) => id).join() === this.wired.join()) return;

    rampParam(this.output.gain, 0, REWIRE_FADE_SECONDS);
    this.rewireTimer = setTimeout(() => {
      this.rewireTimer = undefined;
      this.rewire();
      rampParam(this.output.gain, 1, REWIRE_FADE_SECONDS, REWIRE_SETTLE_SECONDS);
    }, REWIRE_DELAY_MS);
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

  private wantedInserts(): TrackInserts {
    const active = activeInserts(this.inserts);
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
      if (wanted.some((insert) => insert.id === id)) continue;
      node.dispose();
      this.nodes.delete(id);
    }

    const starting: Promise<void>[] = [];
    let last: Tone.ToneAudioNode = this.input;
    const wired: string[] = [];
    for (const insert of wanted) {
      const node = this.nodes.get(insert.id) ?? this.start(insert, starting);
      if (!node) continue;
      last.connect(node.input);
      last = node.output;
      wired.push(insert.id);
    }
    last.connect(this.output);
    this.wired = wired;
    this.ready = Promise.all(starting).then(() => undefined);
  }

  private start(
    insert: TrackInsert,
    starting: Promise<void>[],
  ): InsertNode<TrackInsertType> | null {
    let node: InsertNode<TrackInsertType>;
    try {
      node = createInsertNode<TrackInsertType>(insert);
    } catch {
      this.fail(insert);
      return null;
    }
    this.nodes.set(insert.id, node);
    starting.push(
      node.ready.then(
        () => {
          if (this.nodes.get(insert.id) !== node) return;
          this.failed.delete(insert.id);
          this.options.onInsertRecovered?.(insert.id);
        },
        () => {
          if (this.nodes.get(insert.id) !== node) return;
          this.fail(insert);
          this.rewire();
        },
      ),
    );
    return node;
  }

  private fail(insert: TrackInsert): void {
    this.failed.set(insert.id, trackInsertsSignature([insert]));
    this.options.onInsertWarning?.({
      insertId: insert.id,
      type: insert.type,
      message: `${TRACK_INSERT_LABELS[insert.type]} could not start, so the sound skips it.`,
    });
  }
}
