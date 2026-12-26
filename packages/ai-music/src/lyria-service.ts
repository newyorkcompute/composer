import { generateLyriaMusic, type LyriaDeps, type LyriaGenerateInput } from "./lyria";
import {
  addLyriaPart,
  extendLyriaSong,
  followLyriaReference,
  replaceLyriaSection,
  type LyriaExtendInput,
  type LyriaPartInput,
  type LyriaPartResult,
  type LyriaReferenceInput,
  type LyriaReplaceInput,
} from "./lyria-song";
import type { MusicGenerationResult } from "./result";

export type LyriaPromptInput = Pick<
  LyriaGenerateInput,
  "requestId" | "prompt" | "musicLengthMs" | "forceInstrumental" | "lyrics"
>;

/** Everything Composer asks of Lyria, wherever the requests are sent from. */
export interface LyriaService {
  generate(input: LyriaPromptInput): Promise<MusicGenerationResult>;
  replaceSection(input: LyriaReplaceInput): Promise<MusicGenerationResult>;
  extend(input: LyriaExtendInput): Promise<MusicGenerationResult>;
  followReference(input: LyriaReferenceInput): Promise<MusicGenerationResult>;
  addPart(input: LyriaPartInput): Promise<LyriaPartResult>;
}

/** Sends the requests to Google, with the key in `deps`. */
export function directLyria(deps: LyriaDeps): LyriaService {
  return {
    generate: (input) => generateLyriaMusic({ ...input, generationMode: "prompt" }, deps),
    replaceSection: (input) => replaceLyriaSection(input, deps),
    extend: (input) => extendLyriaSong(input, deps),
    followReference: (input) => followLyriaReference(input, deps),
    addPart: (input) => addLyriaPart(input, deps),
  };
}
