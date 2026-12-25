export type MeterFrameCallback = (deltaMs: number) => boolean;

export interface MeterAnimationRunnerDeps {
  requestAnimationFrame: (callback: (timestamp: number) => void) => number;
  cancelAnimationFrame: (id: number) => void;
  now: () => number;
}

export interface MeterAnimationRunnerOptions {
  idleFrames?: number;
  deps?: Partial<MeterAnimationRunnerDeps>;
}

const DEFAULT_IDLE_FRAMES = 45;

function defaultDeps(): MeterAnimationRunnerDeps {
  const raf = globalThis.requestAnimationFrame?.bind(globalThis);
  const cancel = globalThis.cancelAnimationFrame?.bind(globalThis);
  const now = globalThis.performance?.now?.bind(globalThis.performance) ?? (() => Date.now());

  if (!raf || !cancel) {
    return {
      requestAnimationFrame: (callback) => {
        const id = now();
        callback(id);
        return id;
      },
      cancelAnimationFrame: () => undefined,
      now,
    };
  }

  return {
    requestAnimationFrame: raf,
    cancelAnimationFrame: cancel,
    now,
  };
}

export class MeterAnimationRunner {
  private readonly deps: MeterAnimationRunnerDeps;
  private readonly idleFrames: number;
  private readonly tracks = new Map<string, MeterFrameCallback>();
  private rafId: number | null = null;
  private lastTimestamp: number | null = null;
  private silentFrameCount = 0;
  private delegated = false;

  constructor(options: MeterAnimationRunnerOptions = {}) {
    this.idleFrames = options.idleFrames ?? DEFAULT_IDLE_FRAMES;
    this.deps = { ...defaultDeps(), ...options.deps };
  }

  register(trackId: string, onFrame: MeterFrameCallback): void {
    this.tracks.set(trackId, onFrame);
    this.ensureRunning();
  }

  unregister(trackId: string): void {
    this.tracks.delete(trackId);
    if (this.tracks.size === 0) this.stop();
  }

  getRegisteredTrackIds(): readonly string[] {
    return [...this.tracks.keys()];
  }

  isRunning(): boolean {
    return this.rafId !== null;
  }

  isDelegated(): boolean {
    return this.delegated;
  }

  setDelegated(delegated: boolean): void {
    if (this.delegated === delegated) return;
    this.delegated = delegated;
    if (delegated) {
      this.stopRaf();
      return;
    }
    this.ensureRunning();
  }

  ensureRunning(): void {
    if (this.delegated || this.tracks.size === 0 || this.rafId !== null) return;
    this.silentFrameCount = 0;
    this.lastTimestamp = null;
    this.rafId = this.deps.requestAnimationFrame(this.tick);
  }

  /** Moves every meter by one frame. Returns whether another frame is needed. */
  tickFrame(timestamp: number): boolean {
    const deltaMs =
      this.lastTimestamp === null ? 16 : Math.max(0, timestamp - this.lastTimestamp);
    this.lastTimestamp = timestamp;

    let anyActive = false;
    for (const onFrame of this.tracks.values()) {
      if (onFrame(deltaMs)) anyActive = true;
    }

    if (anyActive) {
      this.silentFrameCount = 0;
    } else {
      this.silentFrameCount += 1;
    }

    return this.tracks.size > 0 && this.silentFrameCount < this.idleFrames;
  }

  private tick = (timestamp: number): void => {
    if (!this.tickFrame(timestamp)) {
      this.stop();
      return;
    }

    this.rafId = this.deps.requestAnimationFrame(this.tick);
  };

  private stopRaf(): void {
    if (this.rafId !== null) {
      this.deps.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private stop(): void {
    this.stopRaf();
    this.lastTimestamp = null;
    this.silentFrameCount = 0;
  }
}

export const meterAnimationRunner = new MeterAnimationRunner();
