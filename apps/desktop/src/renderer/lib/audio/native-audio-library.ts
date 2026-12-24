import type { EngineCommands } from "@composer/engine";
import {
  clipAudioKey,
  loadClipAudio,
  MAX_PRELOADED_BYTES,
  type ActiveAudioClipResource,
} from "./playback-resources";

/** Lets the window draw between two parts of a long recording. */
const nextTask = () => new Promise((resolve) => setTimeout(resolve));

/** Hands decoded clips to the native engine, and remembers which ones it has. */
export class NativeAudioLibrary {
  private nextId = 1;
  private loaded = new Map<string, { id: number; bytes: number }>();
  /** Files that could not be read. Those clips stay silent, as in the other engine. */
  private failed = new Set<string>();
  private needed: readonly ActiveAudioClipResource[] = [];
  private extra: readonly ActiveAudioClipResource[] = [];
  private isLoading = false;

  constructor(
    private readonly commands: EngineCommands,
    private readonly send: (message: Uint8Array) => void,
    /** Something was loaded, or turned out not to be readable. */
    private readonly onSettled: () => void,
  ) {}

  /** The engine's name for a clip's audio, once it is there. */
  idOf(resource: ActiveAudioClipResource): number | undefined {
    return this.loaded.get(clipAudioKey(resource))?.id;
  }

  /** Whether waiting any longer for this audio is of no use. */
  isSettled(resource: ActiveAudioClipResource): boolean {
    const key = clipAudioKey(resource);
    return this.loaded.has(key) || this.failed.has(key);
  }

  /** Have another go at files that could not be read. */
  retryFailed(): void {
    this.failed.clear();
  }

  /** Audio that is not a clip, such as a click. */
  async add(sides: readonly Float32Array[]): Promise<number> {
    const id = this.nextId++;
    for (const message of this.commands.addAudio(id, { sides })) {
      this.send(message);
      await nextTask();
    }
    return id;
  }

  /**
   * Load these, the first ones first, in place of any that are still waiting. The `extra` ones
   * come last, and only as many as fit in the memory set aside for them.
   */
  want(
    needed: readonly ActiveAudioClipResource[],
    extra: readonly ActiveAudioClipResource[],
  ): void {
    this.needed = needed;
    this.extra = extra;
    if (!this.isLoading) void this.loadWanted();
  }

  /** Drop what is neither wanted nor `inUse`. Send the score that no longer uses it first. */
  prune(inUse: ReadonlySet<number>): void {
    const wanted = new Set([...this.needed, ...this.extra].map(clipAudioKey));
    for (const [key, { id }] of this.loaded) {
      if (wanted.has(key) || inUse.has(id)) continue;
      this.loaded.delete(key);
      this.send(this.commands.removeAudio(id));
    }
  }

  private nextToLoad(): ActiveAudioClipResource | undefined {
    const isMissing = (resource: ActiveAudioClipResource) => !this.isSettled(resource);
    const extraBytes = [...new Set(this.extra.map(clipAudioKey))].reduce(
      (sum, key) => sum + (this.loaded.get(key)?.bytes ?? 0),
      0,
    );
    return (
      this.needed.find(isMissing) ??
      (extraBytes < MAX_PRELOADED_BYTES ? this.extra.find(isMissing) : undefined)
    );
  }

  private async loadWanted(): Promise<void> {
    this.isLoading = true;
    for (let next = this.nextToLoad(); next; next = this.nextToLoad()) {
      const key = clipAudioKey(next);
      try {
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- what comes next can change
        const buffer = await loadClipAudio(next);
        const sides = Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, side) =>
          buffer.getChannelData(side),
        );
        const bytes = sides.reduce((sum, { byteLength }) => sum + byteLength, 0);
        this.loaded.set(key, { id: await this.add(sides), bytes });
      } catch {
        this.failed.add(key);
      }
      this.onSettled();
    }
    this.isLoading = false;
  }
}
