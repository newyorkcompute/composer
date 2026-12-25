import * as Tone from "tone";
import { rampParam } from "./insert-nodes";

/** Long enough not to click. */
const CROSSFADE_SECONDS = 0.02;

type Line = { delay: Tone.Delay | null; level: Tone.Gain };

/**
 * Holds a channel back so that it stays in time with channels whose devices are late.
 * It is silent until its first wait is set. A later one fades in over the one before, because
 * moving a delay would bend the pitch.
 */
export class HoldBack {
  readonly input = new Tone.Gain(1);
  readonly output = new Tone.Gain(1);
  private seconds = 0;
  private line: Line | null = null;
  private readonly retired = new Map<Line, ReturnType<typeof setTimeout>>();

  set(seconds: number): void {
    if (this.line && seconds === this.seconds) return;
    this.seconds = seconds;
    const previous = this.line;
    if (!previous) {
      this.line = this.createLine(seconds, 1);
      return;
    }
    this.line = this.createLine(seconds, 0);
    // The new line is silent until its wait has passed, so the old one plays on until then.
    rampParam(this.line.level.gain, 1, CROSSFADE_SECONDS, seconds);
    rampParam(previous.level.gain, 0, CROSSFADE_SECONDS, seconds);
    this.retired.set(
      previous,
      setTimeout(() => this.disposeLine(previous), (seconds + 2 * CROSSFADE_SECONDS) * 1000),
    );
  }

  dispose(): void {
    for (const [line, timer] of this.retired) {
      clearTimeout(timer);
      this.disposeLine(line);
    }
    if (this.line) this.disposeLine(this.line);
    this.input.dispose();
    this.output.dispose();
  }

  private createLine(seconds: number, level: number): Line {
    const line: Line = {
      delay: seconds > 0 ? new Tone.Delay(seconds, seconds) : null,
      level: new Tone.Gain(level),
    };
    if (line.delay) {
      this.input.connect(line.delay);
      line.delay.connect(line.level);
    } else {
      this.input.connect(line.level);
    }
    line.level.connect(this.output);
    return line;
  }

  private disposeLine(line: Line): void {
    this.retired.delete(line);
    this.input.disconnect(line.delay ?? line.level);
    line.delay?.dispose();
    line.level.dispose();
  }
}
