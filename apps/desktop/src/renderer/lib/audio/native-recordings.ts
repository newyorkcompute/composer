import type { InstrumentSample } from "./instrument-samples";

/** Hands the recordings of instruments to the native engine, one at a time, and keeps them there. */
export class NativeRecordings {
  /** What the engine calls each one. Null for one that can't be read. */
  private ids = new Map<string, number | null>();
  private wanted = new Map<string, InstrumentSample["load"]>();
  private isLoading = false;

  constructor(
    private readonly add: (sides: readonly Float32Array[]) => Promise<number>,
    /** One was loaded, or turned out not to be readable. */
    private readonly onSettled: () => void,
  ) {}

  /** Whether all that was asked for is there, or never will be. */
  get isSettled(): boolean {
    return this.wanted.size === 0;
  }

  /** The engine's name for a recording. Without one, it is loaded, and `onSettled` says when. */
  idOf({ recording, load }: InstrumentSample): number | null {
    const id = this.ids.get(recording);
    if (id !== undefined) return id;
    this.wanted.set(recording, load);
    if (!this.isLoading) void this.loadWanted();
    return null;
  }

  /** Have another go at the ones that could not be read. */
  retryFailed(): void {
    for (const [recording, id] of this.ids) {
      if (id === null) this.ids.delete(recording);
    }
  }

  private async loadWanted(): Promise<void> {
    this.isLoading = true;
    for (const [recording, load] of this.wanted) {
      // react-doctor-disable-next-line react-doctor/async-await-in-loop -- more would fill the memory
      const id = await load()
        .then((samples) => this.add([samples]))
        .catch(() => null);
      this.ids.set(recording, id);
      this.wanted.delete(recording);
      this.onSettled();
    }
    this.isLoading = false;
  }
}
