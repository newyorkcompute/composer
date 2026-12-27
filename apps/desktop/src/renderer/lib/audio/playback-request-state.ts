/**
 * Tracks whether playback is desired independently of the engine's transient
 * stopped state, and invalidates async play continuations by generation.
 */
export class PlaybackRequestState {
  private generation = 0;
  private playbackRequested = false;

  /** Also true while playback starts up, or restarts after a seek. */
  isRequested(): boolean {
    return this.playbackRequested;
  }

  requestPlay(): number {
    this.playbackRequested = true;
    this.generation += 1;
    return this.generation;
  }

  supersede(): boolean {
    this.generation += 1;
    return this.playbackRequested;
  }

  cancel(): void {
    this.playbackRequested = false;
    this.generation += 1;
  }

  isCurrent(generation: number): boolean {
    return this.playbackRequested && generation === this.generation;
  }
}
