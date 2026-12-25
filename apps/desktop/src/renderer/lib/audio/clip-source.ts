/** Plays part of a recording in an export, with the fades that `Tone.Player` gives it in live playback. */
export class ClipSource {
  fadeIn = 0;
  fadeOut = 0;
  readonly context: BaseAudioContext;

  constructor(
    readonly buffer: AudioBuffer,
    private readonly destination: AudioNode,
  ) {
    this.context = destination.context;
  }

  start(time: number, offset: number, duration: number): void {
    const source = this.context.createBufferSource();
    source.buffer = this.buffer;
    const fade = this.context.createGain();
    source.connect(fade).connect(this.destination);
    source.onended = () => fade.disconnect();

    const end = time + duration;
    const fadeOutStart = Math.max(time, end - this.fadeOut);
    const { gain } = fade;
    // A very short part starts to fade out before it has faded in.
    const level = this.fadeIn > 0 ? Math.min(1, (fadeOutStart - time) / this.fadeIn) : 1;
    gain.setValueAtTime(this.fadeIn > 0 ? 0 : 1, time);
    if (this.fadeIn > 0) {
      gain.linearRampToValueAtTime(level, Math.min(time + this.fadeIn, fadeOutStart));
    }
    gain.setValueAtTime(level, fadeOutStart);
    if (this.fadeOut > 0) gain.linearRampToValueAtTime(0, end);

    source.start(time, offset);
    source.stop(end);
  }
}
