/**
 * Invalidates scheduled audio callbacks from a prior transport segment after
 * cycle wrap or segment restart while playback generation stays the same.
 */
export class SegmentGenerationState {
  private generation = 0;

  invalidate(): number {
    this.generation += 1;
    return this.generation;
  }

  beginSegment(): number {
    return this.invalidate();
  }

  isCurrent(generation: number): boolean {
    return generation === this.generation;
  }

  current(): number {
    return this.generation;
  }
}
