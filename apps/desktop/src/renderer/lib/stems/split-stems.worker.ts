import { startWav } from "@/lib/audio/encode-wav";
import { MODEL_STEMS, splitStems, STEM_SAMPLE_RATE, type StereoAudio } from "./split-stems";
import { startStemModel } from "./stem-model";

export interface SplitStemsInput {
  modelFiles: Uint8Array[];
  mix: StereoAudio;
  /** Two stems, the vocals and the rest, instead of the model's four. */
  vocalsOnly: boolean;
}

export type SplitStemsOutput =
  | { kind: "progress"; fraction: number }
  | { kind: "done"; stems: { label: string; wav: Uint8Array<ArrayBuffer> }[] };

const VOCALS = MODEL_STEMS.indexOf("Vocals");

/** What is left of the mix without its vocals, to the sample. */
function withoutVocals(mix: StereoAudio, vocals: StereoAudio, start: number): StereoAudio {
  const [left, right] = vocals.map((channel, side) =>
    channel.map((sample, index) => mix[side]![start + index]! - sample),
  );
  return [left!, right!];
}

async function split({ modelFiles, mix, vocalsOnly }: SplitStemsInput): Promise<void> {
  const post = (output: SplitStemsOutput, transfer: Transferable[] = []) =>
    self.postMessage(output, { transfer });
  const runModel = await startStemModel(modelFiles);
  const sampleCount = mix[0].length;
  const labels = vocalsOnly ? ["Vocals", "Instrumental"] : MODEL_STEMS;
  const files = labels.map((label) => ({
    label,
    wav: startWav({ sampleRate: STEM_SAMPLE_RATE, numberOfChannels: 2, sampleCount }),
  }));

  await splitStems(mix, runModel, ({ start, stems }) => {
    const vocals = stems[VOCALS]!;
    const audio = vocalsOnly ? [vocals, withoutVocals(mix, vocals, start)] : stems;
    files.forEach(({ wav }, index) => wav.write(start, audio[index]!));
    post({ kind: "progress", fraction: (start + vocals[0].length) / sampleCount });
  });
  const stems = files.map(({ label, wav }) => ({ label, wav: wav.bytes }));
  post({ kind: "done", stems }, stems.map(({ wav }) => wav.buffer));
}

self.onmessage = (event: MessageEvent<SplitStemsInput>) => {
  // A rejected promise would not reach the page. An error thrown outside of one does.
  split(event.data).catch((error: unknown) =>
    setTimeout(() => {
      throw error;
    }),
  );
};
