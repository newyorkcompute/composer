/** Highest level the master can reach, -0.3 dBFS, so 16-bit export never hits full scale. */
export const LIMITER_CEILING = 10 ** (-0.3 / 20);
export const LOOKAHEAD_SECONDS = 0.005;
const RELEASE_SECONDS = 0.2;

/**
 * Turns loud peaks down before they arrive, so the output never passes the ceiling.
 * Audio below the ceiling comes out sample for sample the same, `latency` samples late.
 */
export class LookaheadLimiter {
  readonly latency: number;
  private readonly releaseStep: number;
  private readonly delays: Float32Array[];
  /** The gains averaged into the current one, which ramps it down ahead of a peak. */
  private readonly recentGains: Float64Array;
  private recentGainSum: number;
  private heldGain = 1;
  /** Lowest gain needed within the lookahead: a queue of rising gains, lowest first. */
  private readonly queuedGains: Float64Array;
  private readonly queuedFrames: Float64Array;
  private queueStart = 0;
  private queueEnd = 0;
  private frame = 0;

  constructor(sampleRate: number, numberOfChannels: number) {
    this.latency = Math.round(LOOKAHEAD_SECONDS * sampleRate);
    this.releaseStep = 1 - Math.exp(-1 / (RELEASE_SECONDS * sampleRate));
    this.delays = Array.from({ length: numberOfChannels }, () => new Float32Array(this.latency));
    this.recentGains = new Float64Array(this.latency + 1).fill(1);
    this.recentGainSum = this.recentGains.length;
    this.queuedGains = new Float64Array(this.latency + 2);
    this.queuedFrames = new Float64Array(this.latency + 2);
  }

  /** `inputs` and `outputs` hold one array per channel, and may be the same arrays. */
  process(inputs: readonly Float32Array[], outputs: readonly Float32Array[]): void {
    const { delays, latency } = this;
    const length = outputs[0]?.length ?? 0;
    for (let index = 0; index < length; index += 1) {
      let peak = 0;
      for (const input of inputs) {
        const level = Math.abs(input[index]!);
        if (level > peak) peak = level;
      }
      const gain = this.nextGain(peak > LIMITER_CEILING ? LIMITER_CEILING / peak : 1);
      const delayIndex = this.frame % latency;
      for (let channel = 0; channel < outputs.length; channel += 1) {
        const delay = delays[channel]!;
        const delayed = delay[delayIndex]!;
        delay[delayIndex] = inputs[channel]?.[index] ?? 0;
        outputs[channel]![index] = delayed * gain;
      }
      this.frame += 1;
    }
  }

  private nextGain(neededGain: number): number {
    const lowestGain = this.lowestGainAhead(neededGain);
    const released = this.heldGain + (1 - this.heldGain) * this.releaseStep;
    // Land on exactly 1, so audio after a loud part is untouched again.
    this.heldGain = Math.min(lowestGain, released > 0.99999 ? 1 : released);

    const { recentGains } = this;
    const slot = this.frame % recentGains.length;
    this.recentGainSum += this.heldGain - recentGains[slot]!;
    recentGains[slot] = this.heldGain;
    return this.recentGainSum / recentGains.length;
  }

  private lowestGainAhead(neededGain: number): number {
    const { queuedGains, queuedFrames, frame, latency } = this;
    const size = queuedGains.length;
    while (
      this.queueEnd > this.queueStart &&
      queuedGains[(this.queueEnd - 1) % size]! >= neededGain
    ) {
      this.queueEnd -= 1;
    }
    queuedGains[this.queueEnd % size] = neededGain;
    queuedFrames[this.queueEnd % size] = frame;
    this.queueEnd += 1;
    if (queuedFrames[this.queueStart % size]! < frame - latency) this.queueStart += 1;
    return queuedGains[this.queueStart % size]!;
  }
}

/** Limit a whole recording in place, with no added delay. */
export function limitChannels(channels: readonly Float32Array[], sampleRate: number): void {
  const limiter = new LookaheadLimiter(sampleRate, channels.length);
  const { latency } = limiter;
  limiter.process(channels, channels);
  const tail = channels.map(() => new Float32Array(latency));
  limiter.process([], tail);
  channels.forEach((channel, index) => {
    const kept = Math.max(0, channel.length - latency);
    channel.copyWithin(0, latency);
    channel.set(tail[index]!.subarray(latency - (channel.length - kept)), kept);
  });
}
