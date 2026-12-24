import * as Tone from "tone";
import type { TrackGroup } from "@/lib/project";
import { TrackInsertChain, type TrackInsertChainOptions } from "./track-insert-chain";

type GroupSound = Pick<TrackGroup, "inserts" | "volume">;

/** Where the tracks of a group come together: the group's devices, then its fader. */
export class GroupBus {
  readonly insertChain: TrackInsertChain;
  readonly output: Tone.Gain;

  constructor(
    { inserts, volume }: GroupSound,
    secondsPerBeat: number,
    destination: Tone.ToneAudioNode,
    options: TrackInsertChainOptions = {},
  ) {
    this.insertChain = new TrackInsertChain(inserts, secondsPerBeat, options);
    this.output = new Tone.Gain(volume);
    this.insertChain.output.connect(this.output);
    this.output.connect(destination);
  }

  sync({ inserts, volume }: GroupSound, secondsPerBeat: number): void {
    this.insertChain.sync(inserts, secondsPerBeat);
    this.output.gain.value = volume;
  }

  dispose(): void {
    this.insertChain.dispose();
    this.output.dispose();
  }
}
