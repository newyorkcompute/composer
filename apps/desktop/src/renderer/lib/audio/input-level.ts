import type { RawChannelLevels } from "@composer/ui/meter-levels";

/** The loudest the microphone has been, on each side, since the last time it was read. */
class InputLevel {
  private left = 0;
  private right = 0;

  add([left, right = left]: readonly Float32Array[]): void {
    if (!left || !right) return;
    this.left = Math.max(this.left, peakLevel(left));
    this.right = Math.max(this.right, peakLevel(right));
  }

  take(): readonly [RawChannelLevels, RawChannelLevels] {
    const { left, right } = this;
    this.left = 0;
    this.right = 0;
    return [
      { peak: left, rms: left },
      { peak: right, rms: right },
    ];
  }
}

export function peakLevel(channel: Float32Array): number {
  return channel.reduce((peak, sample) => Math.max(peak, Math.abs(sample)), 0);
}

/** Fed by whatever has the microphone open: a recording, or the level check in Settings. */
export const inputLevel = new InputLevel();
