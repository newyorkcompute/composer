import * as Tone from "tone";
import { barBeats, type TimeSignature } from "@composer/song/time-signature";
import { liveAudioContext } from "./live-audio-context";
import { renderMetronomeClick } from "./metronome-click";
import { metronomeClicksInWindow } from "./metronome-schedule";

/** Time to hand the first click to the speakers. */
const LEAD_SECONDS = 0.1;

export interface CountIn {
  /** When beat 1 after the clicks is heard, on the `performance.now()` clock. */
  getEndMs(): number;
  cancel(): void;
}

/** One bar of clicks without the song, for singing that is recorded in time with it. */
export async function startCountIn({
  tempo,
  timeSignature,
}: {
  tempo: number;
  timeSignature: TimeSignature;
}): Promise<CountIn> {
  await Tone.start();
  const context = liveAudioContext();
  const sounds = await Promise.all(
    [true, false].map(async (accent) => {
      const click = await renderMetronomeClick(accent, context.sampleRate);
      const buffer = context.createBuffer(1, click.length, context.sampleRate);
      buffer.getChannelData(0).set(click);
      return buffer;
    }),
  );
  const startTime = context.currentTime + LEAD_SECONDS;
  const secondsPerBeat = 60 / tempo;
  const beats = barBeats(timeSignature);
  const clicks = metronomeClicksInWindow({
    transportOriginBeat: 0,
    fromBeat: 0,
    untilBeat: beats,
    timeSignature,
    secondsPerBeat,
  }).map(({ accent, transportTimeSeconds }) => {
    const click = context.createBufferSource();
    click.buffer = sounds[accent ? 0 : 1]!;
    click.connect(context.destination);
    click.start(startTime + transportTimeSeconds);
    return click;
  });
  const endTime = startTime + beats * secondsPerBeat;
  return {
    getEndMs: () => {
      // Both are zero until the speakers get their first sound, which is about to be.
      const { contextTime = 0, performanceTime } = context.getOutputTimestamp();
      return (performanceTime || performance.now()) + (endTime - contextTime) * 1000;
    },
    cancel: () => {
      for (const click of clicks) click.stop();
    },
  };
}
