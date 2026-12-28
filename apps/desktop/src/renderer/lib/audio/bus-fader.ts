import * as Tone from "tone";
import {
  buildTrackAutomationSchedule,
  type TrackAutomationLane,
} from "@composer/song/track-automation";
import type { AutomationWindow } from "./insert-automation";
import { rampParam } from "./insert-nodes";
import { scheduleParam } from "./track-automation-audio";

/** The fader of a group, a shared effect or the whole mix. A curve can move it. */
export class BusFader {
  readonly node: Tone.Gain;
  private followsCurve = false;

  constructor(private volume: number) {
    this.node = new Tone.Gain(volume);
  }

  /** While a curve moves the fader, this only counts once the curve is scheduled again. */
  setVolume(volume: number): void {
    this.volume = volume;
    if (!this.followsCurve && this.node.gain.value !== volume) rampParam(this.node.gain, volume);
  }

  /** Moves the fader along its curve, if it has one that is on. */
  automate(lane: TrackAutomationLane | undefined, window: AutomationWindow): void {
    if (!lane?.enabled || lane.points.length === 0) {
      this.stopAutomation();
      return;
    }
    this.followsCurve = true;
    const schedule = buildTrackAutomationSchedule({ lane, baseValue: this.volume, ...window });
    scheduleParam(this.node.gain, schedule, window.audioStartTime);
  }

  /** Puts the fader back where the user has it. */
  stopAutomation(): void {
    if (!this.followsCurve) return;
    this.followsCurve = false;
    rampParam(this.node.gain, this.volume);
  }

  dispose(): void {
    this.node.dispose();
  }
}
