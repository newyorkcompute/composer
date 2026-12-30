import { takeChoice, type AudioClip, type MidiClip, type StoreAction } from "@composer/song";

/** Plays the take that is `step` further on, going round at the ends. */
export function switchTakeBy(clip: MidiClip | AudioClip, step: number): StoreAction {
  const { numbers, playing } = takeChoice(clip);
  const next = (numbers.indexOf(playing) + step + numbers.length) % numbers.length;
  return { type: "SELECT_CLIP_TAKE", clipId: clip.id, takeNumber: numbers[next]! };
}
